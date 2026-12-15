import nodemailer from "nodemailer";
import QRCode from "qrcode";
import { audit, readingOrigin } from "./auth";
import { db, transaction } from "./database";
import { deliveryRows } from "./readers";
import { activeRound, status, today } from "./rounds";

type EmailState = "queued" | "sending" | "sent" | "failed" | "uncertain";
const sendingRounds = new Set<number>();
const emailPattern = /^[^\s@,;:<>"]+@[^\s@,;:<>"]+\.[^\s@,;:<>"]+$/;

function settings() {
  const host = process.env.UTILITY_SMTP_HOST || "mail.your-server.de";
  const user = process.env.UTILITY_SMTP_USER ?? "";
  const pass = process.env.UTILITY_SMTP_PASSWORD ?? "";
  return emailPattern.test(user) && pass ? { host, user, pass } : null;
}

export function readingEmailAvailable() {
  const url = new URL(readingOrigin());
  return Boolean(settings()) && url.protocol === "https:" &&
    url.hostname.includes(".") && url.hostname !== "127.0.0.1";
}

export function readingEmailLists(round: number) {
  return db().prepare(`
    SELECT l.id,l.name,l.email,l.token,r.email AS current_email,e.state,
      (e.updated_at < strftime('%Y-%m-%dT%H:%M:%fZ','now','-2 minutes')) AS stalled
    FROM reading_lists l
    JOIN readers r ON r.id=l.reader_id
    LEFT JOIN reading_list_email e ON e.list_id=l.id
    WHERE l.round_id=? ORDER BY l.name,l.id
  `).all(round) as {
    id: number; name: string; email: string; token: string; current_email: string;
    state: EmailState | null; stalled: number | null;
  }[];
}

export function validReadingRecipient(email: string, currentEmail: string) {
  return emailPattern.test(email) && email.toLowerCase() === currentEmail.toLowerCase();
}

export function readingEmailMessage(name: string, title: string, due: string, url: string) {
  const deadline = due.split("-").reverse().join(".");
  return {
    subject: `PIMO · ${title}`,
    text: `Guten Tag ${name},\n\nbitte melden Sie die noch offenen Zählerstände bis zum ${deadline}. Ihre Ableseliste öffnet sich ohne Anmeldung:\n\n${url}\n\nVielen Dank\nPIMO`,
  };
}

function openTokens(round: number) {
  const day = today();
  return new Set(deliveryRows(round).filter((row) => status(row, day) === "Offen").map((row) => row.token));
}

export function queueReadingEmails(round: number) {
  if (!readingEmailAvailable()) throw new Error("SMTP oder die öffentliche HTTPS-Leseadresse fehlt.");
  if (!activeRound(round)) throw new Error("Ableserunde nicht gefunden.");

  return transaction((database) => {
    const open = openTokens(round);
    const lists = readingEmailLists(round).filter((list) =>
      open.has(list.token) && validReadingRecipient(list.email, list.current_email) &&
      (!list.state || list.state === "failed" || list.state === "queued"));
    const queue = database.prepare(`
      INSERT INTO reading_list_email(list_id,state,updated_at) VALUES (?,'queued',?)
      ON CONFLICT(list_id) DO UPDATE SET state='queued',updated_at=excluded.updated_at
      WHERE reading_list_email.state='failed'
    `);
    for (const list of lists) queue.run(list.id, new Date().toISOString());
    return lists.length;
  });
}

function finish(list: number, state: EmailState, actor: number) {
  transaction((database) => {
    const result = database.prepare("UPDATE reading_list_email SET state=?,updated_at=? WHERE list_id=? AND state='sending'")
      .run(state, new Date().toISOString(), list);
    if (result.changes && state === "sent") audit(database, actor, "Ableseeinladung per E-Mail versandt", String(list));
  });
}

export async function sendReadingEmails(round: number, actor: number) {
  const smtp = settings();
  if (!smtp || !readingEmailAvailable() || sendingRounds.has(round)) return;
  sendingRounds.add(round);
  const transport = nodemailer.createTransport({
    host: smtp.host, port: 587, secure: false, requireTLS: true,
    auth: { user: smtp.user, pass: smtp.pass },
    connectionTimeout: 15_000, greetingTimeout: 15_000, socketTimeout: 30_000,
  });
  try {
    const claim = db().prepare("UPDATE reading_list_email SET state='sending',updated_at=? WHERE list_id=? AND state='queued'");
    let queued = readingEmailLists(round).find((entry) => entry.state === "queued");
    while (queued) {
      const list = queued;
      const currentRound = activeRound(round);
      if (!currentRound) break;
      if (claim.run(new Date().toISOString(), list.id).changes) {
        let transmissionStarted = false;
        try {
          const url = new URL(`/reading-list/${list.token}`, readingOrigin()).href;
          const qr = await QRCode.toBuffer(url, { width: 360, margin: 4, errorCorrectionLevel: "M" });
          const current = readingEmailLists(round).find((entry) => entry.id === list.id && entry.token === list.token);
          if (current && activeRound(round) && openTokens(round).has(list.token) &&
              validReadingRecipient(current.email, current.current_email)) {
            transmissionStarted = true;
            const result = await transport.sendMail({
              from: { name: "PIMO Zählerablesung", address: smtp.user },
              to: { name: list.name, address: list.email },
              ...readingEmailMessage(list.name, currentRound.title, currentRound.due, url),
              attachments: [{ filename: "PIMO-Ableseliste-QR.png", content: qr, contentType: "image/png" }],
            });
            finish(list.id, result.accepted.length ? "sent" : "failed", actor);
          } else {
            finish(list.id, "failed", actor);
          }
        } catch (error) {
          const code = error instanceof Error && "responseCode" in error ? Number(error.responseCode) : 0;
          finish(list.id, !transmissionStarted || (code >= 400 && code < 600) ? "failed" : "uncertain", actor);
        }
      }
      queued = readingEmailLists(round).find((entry) => entry.state === "queued");
    }
  } finally {
    transport.close();
    sendingRounds.delete(round);
  }
}
