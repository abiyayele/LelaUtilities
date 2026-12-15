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

function escapeHtml(value: string) {
  const entities: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
  return value.replace(/[&<>"']/g, (character) => entities[character]);
}

export function readingEmailMessage(
  name: string, round: { title: string; due: string; property_name: string }, url: string, includesQr = false,
) {
  const deadline = round.due.split("-").reverse().join(".");
  const property = round.property_name || round.title;
  const instructions = "Bitte melden Sie die noch offenen Zählerstände. Ihre Ableseliste öffnet sich ohne Anmeldung.";
  const attachmentText = "Der QR-Code zur Ableseliste ist als PNG beigefügt.";
  const propertyLabel = escapeHtml(property);
  const link = escapeHtml(url);
  return {
    subject: `Zählerablesung für ${property.replace(/\s+/g, " ").trim()} bis ${deadline}`,
    text: `Guten Tag ${name},\n\nObjekt: ${property}\nAbleserunde: ${round.title}\nAblesefrist: ${deadline}\n\n${instructions}\n\nAbleseliste öffnen: ${url}\n\n${includesQr ? attachmentText + "\n\n" : ""}Vielen Dank\nPetersen Immobilien Management`,
    html: `<!doctype html>
<html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head>
<body style="margin:0;background:#f6f5f2;color:#232323;font:16px/1.5 Arial,sans-serif">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f6f5f2">
  <tr><td align="center" style="padding:24px 12px">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background:#fff;border:1px solid #e4e1da">
      <tr><td style="padding:16px 24px;background:#232323;color:#fff;font-size:14px;font-weight:bold">Petersen Immobilien Management</td></tr>
      <tr><td style="padding:24px">
        <h1 style="margin:0 0 8px;font-size:26px;line-height:1.2">Zählerablesung</h1>
        <p style="margin:0 0 4px;font-size:18px"><strong>${propertyLabel}</strong></p>
        <p style="margin:0 0 18px;color:#595752">${escapeHtml(round.title)} · <strong>Ablesefrist ${escapeHtml(deadline)}</strong></p>
        <p style="margin:0 0 8px">Guten Tag ${escapeHtml(name)},</p>
        <p style="margin:0 0 18px">${instructions}</p>
        <p style="margin:0 0 12px"><a href="${link}" style="display:inline-block;padding:10px 18px;background:#644d83;color:#fff;text-decoration:none;font-weight:bold;border-radius:6px">Ableseliste öffnen</a></p>
        ${includesQr ? `<p style="margin:0 0 18px;font-size:14px;color:#595752">${attachmentText}</p>` : ""}
        <p style="margin:0">Vielen Dank<br>Petersen Immobilien Management</p>
      </td></tr>
    </table>
  </td></tr>
</table>
</body></html>`,
  };
}

function qrFilename(property: string) {
  const slug = property.normalize("NFKD").replace(/\p{M}/gu, "").replace(/[^a-z0-9]+/gi, "-")
    .slice(0, 60).replace(/^-|-$/g, "");
  return `PIMO-Ablesung${slug ? `-${slug}` : ""}-QR.png`;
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
              ...readingEmailMessage(list.name, currentRound, url, true),
              attachments: [{
                filename: qrFilename(currentRound.property_name), content: qr,
                contentType: "image/png", contentDisposition: "attachment",
              }],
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
