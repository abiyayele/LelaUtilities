import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import nodemailer from "nodemailer";
import QRCode from "qrcode";
import { audit, readingOrigin } from "./auth";
import { db, transaction } from "./database";
import { deliveryRows, editableShipmentRow, shipmentRevision } from "./readers";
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
    SELECT l.id,l.name,l.email,l.token,l.shared_at,r.email AS current_email,e.state,
      (e.updated_at < strftime('%Y-%m-%dT%H:%M:%fZ','now','-2 minutes')) AS stalled
    FROM reading_lists l
    JOIN readers r ON r.id=l.reader_id
    LEFT JOIN reading_list_email e ON e.list_id=l.id
    WHERE l.round_id=? ORDER BY l.id DESC
  `).all(round) as {
    id: number; name: string; email: string; token: string; current_email: string; shared_at: string | null;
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
  name: string, round: { title: string; due: string; property_name: string }, url: string, listId: number,
  images?: { logo: string; qr: string },
) {
  const deadline = round.due.split("-").reverse().join(".");
  const property = round.property_name || round.title;
  const instructions = "bitte melden Sie die offenen Zählerstände über Ihre Ableseliste. Eine Anmeldung ist nicht erforderlich.";
  const greeting = `Guten Tag ${name},`;
  const link = escapeHtml(url);
  return {
    subject: `Zählerablesung für ${property.replace(/\s+/g, " ").trim()} bis ${deadline} · Liste ${listId}`,
    text: `Zählerablesung\n${property}\nAblesefrist ${deadline}\n\n${greeting}\n\n${instructions}\n\nAbleseliste öffnen: ${url}\n\nVielen Dank\nPetersen Immobilien Management`,
    html: `<!doctype html>
<html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head>
<body style="margin:0;background:#f6f5f2;color:#232323">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f6f5f2">
  <tr><td align="center" style="padding:24px 12px">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px;background:#fff;border:1px solid #e6e0e9;border-radius:15px;font-family:Arial,sans-serif">
      <tr><td style="padding:20px 30px 18px;border-bottom:1px solid #ebe6ee">
        ${images ? `<img src="cid:${images.logo}" width="178" alt="Petersen Immobilien Management" style="display:block;max-width:100%;height:auto;border:0">` : "<strong>Petersen Immobilien Management</strong>"}
      </td></tr>
      <tr><td style="padding:23px 30px 25px;color:#232323;font-size:15px;line-height:1.5">
        <h1 style="margin:0 0 4px;font-size:34px;line-height:1.16;letter-spacing:-.7px">Zählerablesung</h1>
        <p style="margin:0 0 14px;color:#535057;font-size:18px">${escapeHtml(property)}</p>
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f2edf7;border:1px solid #e9e0f0;border-radius:8px;color:#513969;font-size:14px;font-weight:bold">
          <tr><td style="padding:9px 13px">Ablesefrist</td><td align="right" style="padding:9px 13px;font-size:16px;white-space:nowrap">${escapeHtml(deadline)}</td></tr>
        </table>
        <p style="margin:16px 0 4px">${escapeHtml(greeting)}</p>
        <p style="margin:0 0 13px;color:#413c46">${instructions}</p>
        <p style="margin:0 0 16px"><a href="${link}" style="display:inline-block;padding:9px 19px;background:#5b4574;color:#fff;text-decoration:none;font-weight:bold;border-radius:7px">Ableseliste öffnen</a></p>
        ${images ? `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#faf9fb;border:1px solid #ebe5ef;border-radius:9px">
          <tr>
            <td width="100" style="padding:8px"><img src="cid:${images.qr}" width="100" height="100" alt="QR-Code zur Ableseliste" style="display:block;border:0"></td>
            <td style="padding:8px 12px 8px 6px"><p style="margin:0 0 4px;font-size:15px"><strong>Mit einem anderen Gerät öffnen</strong></p><p style="margin:0;font-size:13px;color:#57515e">Scannen Sie den QR-Code mit Ihrer Kamera, um dieselbe Ableseliste zu öffnen.</p></td>
          </tr>
        </table>` : ""}
        <p style="margin:16px 0 0;font-size:14px;color:#413c46">Vielen Dank<br><strong>Petersen Immobilien Management</strong></p>
      </td></tr>
    </table>
  </td></tr>
</table>
</body></html>`,
  };
}

function openTokens(round: number) {
  const day = today();
  return new Set(deliveryRows(round).filter((row) => status(row, day) === "Offen").map((row) => row.token));
}

export function queueReadingEmails(round: number, revision: string, target?: { id: number; token: string }) {
  if (!readingEmailAvailable()) throw new Error("SMTP oder die öffentliche HTTPS-Leseadresse fehlt.");
  if (!activeRound(round)) throw new Error("Ableserunde nicht gefunden.");

  return transaction((database) => {
    const day = today();
    const rows = deliveryRows(round);
    if (revision !== shipmentRevision(rows.filter((row) => editableShipmentRow(row, day)))) {
      throw new Error("Der Versand wurde zwischenzeitlich geändert. Bitte prüfen Sie die Auswahl erneut.");
    }
    const open = new Set(rows.filter((row) => status(row, day) === "Offen").map((row) => row.token));
    const lists = readingEmailLists(round).filter((list) =>
      (target ? list.id === target.id && list.token === target.token : !list.shared_at || list.state === "queued") &&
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
          const [logo, qr] = await Promise.all([
            readFile(join(process.cwd(), "public", "petersen-logo.png")),
            QRCode.toBuffer(url, { width: 360, margin: 4, errorCorrectionLevel: "M" }),
          ]);
          const current = readingEmailLists(round).find((entry) => entry.id === list.id && entry.token === list.token);
          if (current && activeRound(round) && openTokens(round).has(list.token) &&
              validReadingRecipient(current.email, current.current_email)) {
            const imageId = randomUUID();
            const images = { logo: `logo.${imageId}@pimo-gmbh.io`, qr: `qr.${imageId}@pimo-gmbh.io` };
            transmissionStarted = true;
            const result = await transport.sendMail({
              from: { name: "PIMO Zählerablesung", address: smtp.user },
              to: { name: list.name, address: list.email },
              ...readingEmailMessage(list.name, currentRound, url, list.id, images),
              attachments: [
                { filename: false, cid: images.logo, content: logo, contentType: "image/png", contentDisposition: "inline" },
                { filename: false, cid: images.qr, content: qr, contentType: "image/png", contentDisposition: "inline" },
              ],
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
