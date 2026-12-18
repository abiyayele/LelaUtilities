import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import nodemailer from "nodemailer";
import QRCode from "qrcode";
import { audit, readingOrigin } from "./auth";
import { db, transaction } from "./database";
import { deliveryRows, editableShipmentRow, shipmentRevision } from "./readers";
import { activeRound, status, today } from "./rounds";
import { defaultReadingEmailDraft, readingEmailLimits, readingEmailMessage, refreshStandardReadingEmailDraft, type ReadingEmailDraft } from "./reading-email-template";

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
    SELECT l.id,l.reader_id,l.name,l.email,l.token,l.shared_at,r.email AS current_email,e.state,
      d.content AS draft_json,d.revision AS draft_revision,
      (e.updated_at < strftime('%Y-%m-%dT%H:%M:%fZ','now','-2 minutes')) AS stalled
    FROM reading_lists l
    JOIN readers r ON r.id=l.reader_id
    LEFT JOIN reading_list_email e ON e.list_id=l.id
    LEFT JOIN reading_list_email_drafts d ON d.list_id=l.id
    WHERE l.round_id=? ORDER BY l.id DESC
  `).all(round).map(({ draft_json, ...list }) => {
    const draft = draft_json ? JSON.parse(String(draft_json)) as ReadingEmailDraft : null;
    return { ...list, draft: draft && (!list.state || list.state === "failed") ? refreshStandardReadingEmailDraft(draft) : draft };
  }) as {
    id: number; reader_id: number; name: string; email: string; token: string; current_email: string; shared_at: string | null;
    state: EmailState | null; stalled: number | null;
    draft: ReadingEmailDraft | null; draft_revision: string | null;
  }[];
}

export function validReadingRecipient(email: string, currentEmail: string) {
  return emailPattern.test(email) && email.toLowerCase() === currentEmail.toLowerCase();
}

function openTokens(round: number) {
  const day = today();
  return new Set(deliveryRows(round).filter((row) => status(row, day) === "Offen").map((row) => row.token));
}

type DraftTarget = { id: number; token: string; draftRevision: string };

export function updateReadingRecipient(round: number, target: DraftTarget, readerId: number, actor: number) {
  if (!Number.isSafeInteger(readerId) || readerId < 1) throw new Error("Ungültiger Empfänger.");
  return transaction((database) => {
    const list = readingEmailLists(round).find((item) => item.id === target.id && item.token === target.token);
    if (!activeRound(round) || !list || !openTokens(round).has(target.token) || list.shared_at || list.state) {
      throw new Error("Der Empfänger kann nicht mehr geändert werden.");
    }
    if ((list.draft_revision ?? "") !== target.draftRevision) {
      throw new Error("Die Ableseliste wurde geändert. Bitte laden Sie die Seite neu.");
    }
    const contact = database.prepare("SELECT id,name,email FROM readers WHERE id=?").get(readerId) as { id: number; name: string; email: string } | undefined;
    if (!contact || !validReadingRecipient(contact.email, contact.email)) throw new Error("Der Kontakt benötigt eine gültige E-Mail-Adresse.");
    const draft = list.draft ?? defaultReadingEmailDraft(list.name);
    draft.greeting = defaultReadingEmailDraft(contact.name).greeting;
    const revision = randomUUID();
    database.prepare("UPDATE reading_lists SET reader_id=?,name=?,email=? WHERE id=?").run(contact.id, contact.name, contact.email, list.id);
    database.prepare(`
      INSERT INTO reading_list_email_drafts(list_id,content,revision) VALUES (?,?,?)
      ON CONFLICT(list_id) DO UPDATE SET content=excluded.content,revision=excluded.revision
    `).run(list.id, JSON.stringify(draft), revision);
    audit(database, actor, "Empfänger der Ableseliste geändert", String(list.id));
    return { name: contact.name, email: contact.email, id: contact.id, greeting: draft.greeting, draftRevision: revision };
  });
}

export function saveReadingEmailDraft(round: number, target: DraftTarget, form: FormData, actor: number) {
  const draft = {} as ReadingEmailDraft;
  for (const key of Object.keys(readingEmailLimits) as (keyof ReadingEmailDraft)[]) {
    const raw = form.get(key);
    if (typeof raw !== "string" || raw.length > readingEmailLimits[key] || (key !== "note" && !raw.trim()) ||
        (key === "subject" && /[\r\n]/.test(raw))) {
      throw new Error("Bitte prüfen Sie die Pflichtfelder und die Länge des E-Mail-Entwurfs.");
    }
    draft[key] = raw.trim().replace(/\r\n?/g, "\n");
  }
  transaction((database) => {
    const list = readingEmailLists(round).find((item) => item.id === target.id && item.token === target.token);
    if (!activeRound(round) || !list || !openTokens(round).has(target.token) || (list.state && list.state !== "failed")) {
      throw new Error("Diese Ableseliste kann nicht mehr bearbeitet werden.");
    }
    if ((list.draft_revision ?? "") !== target.draftRevision) {
      throw new Error("Der E-Mail-Entwurf wurde geändert. Bitte laden Sie die Seite neu.");
    }
    database.prepare(`
      INSERT INTO reading_list_email_drafts(list_id,content,revision) VALUES (?,?,?)
      ON CONFLICT(list_id) DO UPDATE SET content=excluded.content,revision=excluded.revision
    `).run(list.id, JSON.stringify(draft), randomUUID());
    audit(database, actor, "E-Mail-Entwurf gespeichert", String(list.id));
  });
}

export function queueReadingEmails(round: number, revision: string, target?: DraftTarget) {
  if (!readingEmailAvailable()) throw new Error("SMTP oder die öffentliche HTTPS-Leseadresse fehlt.");
  if (!activeRound(round)) throw new Error("Ableserunde nicht gefunden.");

  return transaction((database) => {
    const day = today();
    const rows = deliveryRows(round);
    if (revision !== shipmentRevision(rows.filter((row) => editableShipmentRow(row, day)))) {
      throw new Error("Der Versand wurde zwischenzeitlich geändert. Bitte prüfen Sie die Auswahl erneut.");
    }
    const open = new Set(rows.filter((row) => status(row, day) === "Offen").map((row) => row.token));
    const roundLists = readingEmailLists(round);
    if (target) {
      const current = roundLists.find((list) => list.id === target.id && list.token === target.token);
      if (!current || (current.draft_revision ?? "") !== target.draftRevision) {
        throw new Error("Der E-Mail-Entwurf wurde geändert. Bitte prüfen Sie ihn vor dem Versand erneut.");
      }
    }
    const lists = roundLists.filter((list) =>
      (target ? list.id === target.id && list.token === target.token : !list.shared_at || list.state === "queued") &&
      open.has(list.token) && validReadingRecipient(list.email, list.current_email) &&
      (!list.state || list.state === "failed" || list.state === "queued"));
    const queue = database.prepare(`
      INSERT INTO reading_list_email(list_id,state,updated_at) VALUES (?,'queued',?)
      ON CONFLICT(list_id) DO UPDATE SET state='queued',updated_at=excluded.updated_at
      WHERE reading_list_email.state='failed'
    `);
    const updateDraft = database.prepare("UPDATE reading_list_email_drafts SET content=? WHERE list_id=?");
    for (const list of lists) {
      if (list.draft && (!list.state || list.state === "failed")) updateDraft.run(JSON.stringify(list.draft), list.id);
      queue.run(list.id, new Date().toISOString());
    }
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
            const meters = deliveryRows(round).filter((row) => row.list_id === current.id && row.token === current.token)
              .map(({ number, type }) => ({ number, type }));
            if (!meters.length) throw new Error("Ableseliste ohne Zähler.");
            transmissionStarted = true;
            const result = await transport.sendMail({
              from: { name: "PIMO Zählerablesung", address: smtp.user },
              to: { name: list.name, address: list.email },
              ...readingEmailMessage(current.draft ?? defaultReadingEmailDraft(current.name), currentRound, url, list.id, {
                logo: `cid:${images.logo}`, qr: `cid:${images.qr}`,
              }, meters),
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
