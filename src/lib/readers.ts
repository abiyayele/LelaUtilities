import { parse } from "csv-parse/sync";
import { createHash, randomBytes } from "node:crypto";
import { audit } from "./auth";
import { db, transaction } from "./database";
import { activeRound, status, today } from "./rounds";

export type Reader = { id: number; name: string; email: string };
export function readers() {
  return db().prepare("SELECT id,name,email FROM readers ORDER BY name,id").all() as Reader[];
}

function validateReader(name: string, email: string) {
  if (!name || name.length > 160 || email.length > 254 || (email && !/^[^\s@,;:?&#%]+@[^\s@,;:?&#%]+\.[^\s@,;:?&#%]+$/.test(email))) {
    throw new Error("Bitte einen Namen und eine gültige E-Mail-Adresse eingeben.");
  }
}

export function saveReader(id: number, name: string, email: string, actor: number) {
  validateReader(name, email);
  transaction((database) => {
    const result = id
      ? database.prepare("UPDATE readers SET name=?,email=? WHERE id=? RETURNING id").get(name, email, id)
      : database.prepare("INSERT INTO readers(name,email) VALUES (?,?) RETURNING id").get(name, email);
    if (!result) throw new Error("Kontakt nicht gefunden.");
    audit(database, actor, id ? "Ablesekontakt bearbeitet" : "Ablesekontakt angelegt", String(result.id));
  });
}

export function importReaders(csv: string, actor: number) {
  const header = csv.trimStart().split(/\r?\n/, 1)[0];
  const delimiter = header.includes(";") ? ";" : ",";
  let rows: { name: string; email?: string }[];
  try {
    rows = parse(csv, {
      bom: true, delimiter, trim: true, skip_empty_lines: true,
      columns(headers: string[]) {
        const fields = headers.map((field) => field.toLowerCase() === "e-mail" ? "email" : field.toLowerCase());
        if (!fields.includes("name") || new Set(fields).size !== fields.length ||
            fields.some((field) => field !== "name" && field !== "email")) {
          throw new Error("Die CSV benötigt die Spalte Name und optional E-Mail.");
        }
        return fields;
      },
    });
  } catch (error) {
    if (error instanceof Error && !("code" in error)) throw error;
    throw new Error("Die CSV-Struktur ist ungültig. Bitte verwenden Sie die Vorlage.");
  }
  if (!rows.length) throw new Error("Die Datei enthält keine Kontakte.");
  for (const [index, row] of rows.entries()) {
    try {
      validateReader(row.name, row.email ?? "");
    } catch (error) {
      throw new Error(`Datensatz ${index + 1}: ${error instanceof Error ? error.message : "Ungültiger Kontakt"}`);
    }
  }

  return transaction((database) => {
    const existing = readers();
    const names = new Set(existing.map((reader) => reader.name.trim().toLowerCase()));
    const withoutEmail = new Set(existing.filter((reader) => !reader.email.trim()).map((reader) => reader.name.trim().toLowerCase()));
    const emails = new Set(existing.map((reader) => reader.email.trim().toLowerCase()).filter(Boolean));
    const insert = database.prepare("INSERT INTO readers(name,email) VALUES (?,?)");
    let added = 0;
    for (const row of rows) {
      const email = row.email ?? "";
      const nameKey = row.name.toLowerCase();
      const emailKey = email.toLowerCase();
      if (email ? emails.has(emailKey) || withoutEmail.has(nameKey) : names.has(nameKey)) continue;
      insert.run(row.name, email);
      names.add(nameKey);
      if (email) emails.add(emailKey);
      else withoutEmail.add(nameKey);
      added++;
    }
    const skipped = rows.length - added;
    if (added) audit(database, actor, "Ablesekontakte importiert", String(added));
    return { added, skipped };
  });
}

export function assignReader(property: string, meter: number, reader: number, actor: number) {
  if (!Number.isSafeInteger(reader) || reader < 0) throw new Error("Ungültiger Ablesekontakt.");
  transaction((database) => {
    const target = meter
      ? database.prepare("SELECT 1 FROM meters WHERE id=?").get(meter)
      : database.prepare("SELECT 1 FROM meters WHERE property_number=?").get(property);
    if (!target || (reader && !database.prepare("SELECT 1 FROM readers WHERE id=?").get(reader))) {
      throw new Error("Objekt, Zähler oder Kontakt nicht gefunden.");
    }
    if (meter) {
      if (reader) database.prepare("INSERT INTO meter_readers VALUES (?,?) ON CONFLICT(meter_id) DO UPDATE SET reader_id=excluded.reader_id").run(meter, reader);
      else database.prepare("DELETE FROM meter_readers WHERE meter_id=?").run(meter);
    } else {
      if (reader) database.prepare("INSERT INTO property_readers VALUES (?,?) ON CONFLICT(property_number) DO UPDATE SET reader_id=excluded.reader_id").run(property, reader);
      else database.prepare("DELETE FROM property_readers WHERE property_number=?").run(property);
    }
    audit(database, actor, "Ablesekontakt zugewiesen", meter ? `Zähler ${meter}` : `Objekt ${property}`);
  });
}

export type DeliveryRow = {
  id: number; meter_id: number; number: string; type: string; name: string; location: string; unit_name: string; unit_number: string;
  reader_id: number | null; reader_name: string | null; reader_email: string | null; token: string | null;
  list_id: number | null; email_state: string | null; shared_at: string | null;
  due: string; problem: string | null; submitted_at: string | null; revoked: number;
};

export function deliveryRows(round: number) {
  return db().prepare(`
    SELECT q.id,q.meter_id,q.problem,q.submitted_at,q.revoked,r.due,
           m.number,m.type,m.name,m.location,m.unit_name,m.unit_number,
           COALESCE(l.reader_id,d.id) AS reader_id, COALESCE(l.name,d.name) AS reader_name,
           COALESCE(l.email,d.email) AS reader_email, l.token,l.id AS list_id,e.state AS email_state,l.shared_at
    FROM requests q
    JOIN rounds r ON r.id=q.round_id
    JOIN meters m ON m.id=q.meter_id
    LEFT JOIN meter_readers mr ON mr.meter_id=m.id
    LEFT JOIN property_readers pr ON pr.property_number=m.property_number
    LEFT JOIN round_readers rr ON rr.round_id=r.id
    LEFT JOIN readers d ON d.id=COALESCE(rr.reader_id,mr.reader_id,pr.reader_id)
    LEFT JOIN reading_list_requests j ON j.request_id=q.id
    LEFT JOIN reading_lists l ON l.id=j.list_id
    LEFT JOIN reading_list_email e ON e.list_id=l.id
    WHERE q.round_id=? ORDER BY reader_name,m.number,m.name
  `).all(round) as DeliveryRow[];
}

export function editableShipmentRow(row: DeliveryRow, day: string): row is DeliveryRow & { reader_id: number } {
  return row.reader_id !== null && row.shared_at === null && status(row, day) === "Offen" &&
    (row.email_state === null || row.email_state === "failed");
}

export function shipmentRevision(rows: DeliveryRow[]) {
  const membership = rows.slice().sort((a, b) => a.id - b.id)
    .map((row) => [row.id, row.reader_id, row.reader_email, row.list_id]);
  return createHash("sha256").update(JSON.stringify(membership)).digest("hex");
}

export function prepareLists(round: number, actor: number, requestIds: number[], revision: string) {
  return transaction((database) => {
    const record = activeRound(round);
    if (!record) throw new Error("Ableserunde nicht gefunden.");
    const day = today();
    if (record.due < day) throw new Error("Die Ablesefrist ist abgelaufen.");
    const rows = deliveryRows(round).filter((row) => editableShipmentRow(row, day));
    const available = rows.filter((row) => row.list_id === null);
    const availableIds = new Set(available.map((row) => row.id));
    if (revision !== shipmentRevision(rows) || requestIds.some((id) => !availableIds.has(id))) {
      throw new Error("Die Auswahl wurde zwischenzeitlich geändert. Bitte prüfen Sie die freien Zähler erneut.");
    }
    const selected = new Set(requestIds);
    if (!selected.size) throw new Error("Bitte mindestens einen Zähler auswählen.");
    const createDraft = database.prepare(`
      INSERT INTO reading_lists(round_id,reader_id,token,name,email)
      SELECT ?,id,?,name,email FROM readers WHERE id=? RETURNING id
    `);
    const add = database.prepare("INSERT INTO reading_list_requests(request_id,list_id) VALUES (?,?)");
    const created = new Map<number, number>();
    for (const row of available) {
      if (!selected.has(row.id)) continue;
      let listId = created.get(row.reader_id);
      if (listId === undefined) {
        const draft = createDraft.get(round, randomBytes(32).toString("base64url"), row.reader_id);
        if (!draft) throw new Error("Ablesekontakt nicht gefunden.");
        listId = Number(draft.id);
        created.set(row.reader_id, listId);
      }
      add.run(row.id, listId);
    }
    const ids = Array.from(created.values());
    audit(database, actor, "Neue Ableselisten erstellt", ids.join(", "));
    return ids;
  });
}

// Explicitly release an unpublished draft's meters for a new selection.
export function discardReadingDraft(round: number, list: number, actor: number, revision: string) {
  transaction((database) => {
    if (!activeRound(round)) throw new Error("Ableserunde nicht gefunden.");
    const day = today();
    const rows = deliveryRows(round);
    if (revision !== shipmentRevision(rows.filter((row) => editableShipmentRow(row, day)))) {
      throw new Error("Die Ableseliste wurde geändert. Bitte laden Sie die Seite neu.");
    }
    const draft = database.prepare(`
      SELECT l.id FROM reading_lists l
      LEFT JOIN reading_list_email e ON e.list_id=l.id
      WHERE l.id=? AND l.round_id=? AND l.shared_at IS NULL AND e.state IS NULL
    `).get(list, round);
    if (!draft || !rows.some((row) => row.list_id === list) ||
        rows.some((row) => row.list_id === list && (row.submitted_at !== null || !editableShipmentRow(row, day)))) {
      throw new Error("Nur offene, noch nicht freigegebene Entwürfe können aufgelöst werden.");
    }
    database.prepare("DELETE FROM reading_lists WHERE id=? AND round_id=?").run(list, round);
    audit(database, actor, "Ableselistenentwurf aufgelöst", String(list));
  });
}

export function shareReadingList(round: number, list: number, actor: number, revision: string) {
  transaction((database) => {
    if (!activeRound(round)) throw new Error("Ableserunde nicht gefunden.");
    const day = today();
    const rows = deliveryRows(round);
    if (revision !== shipmentRevision(rows.filter((row) => editableShipmentRow(row, day)))) {
      throw new Error("Der Versand wurde zwischenzeitlich geändert. Bitte prüfen Sie die Auswahl erneut.");
    }
    if (!rows.some((row) => row.list_id === list && status(row, day) === "Offen")) {
      throw new Error("Für diese Ableseliste sind keine Zählerstände offen.");
    }
    const changed = database.prepare("UPDATE reading_lists SET shared_at=? WHERE id=? AND round_id=? AND shared_at IS NULL")
      .run(new Date().toISOString(), list, round);
    if (changed.changes) audit(database, actor, "Ableselink zum Teilen freigegeben", String(list));
  });
}

export function revokeList(round: number, list: number, actor: number) {
  transaction((database) => {
    if (!activeRound(round)) throw new Error("Ableserunde nicht gefunden.");
    const current = database.prepare("SELECT 1 FROM reading_lists WHERE id=? AND round_id=?").get(list, round);
    if (!current) throw new Error("Ableseliste nicht gefunden.");
    const rotate = database.prepare("UPDATE requests SET token=? WHERE id=?");
    for (const row of database.prepare("SELECT request_id FROM reading_list_requests WHERE list_id=?").all(list)) {
      rotate.run(randomBytes(32).toString("base64url"), row.request_id);
    }
    database.prepare("DELETE FROM reading_lists WHERE id=?").run(list);
    audit(database, actor, "Ableseliste gesperrt", String(list));
  });
}
