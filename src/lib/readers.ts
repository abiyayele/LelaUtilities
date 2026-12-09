import { randomBytes } from "node:crypto";
import { audit } from "./auth";
import { db, transaction } from "./database";
import { today } from "./rounds";

export type Reader = { id: number; name: string; email: string };
export function readers() {
  return db().prepare("SELECT id,name,email FROM readers ORDER BY name,id").all() as Reader[];
}

export function saveReader(id: number, name: string, email: string, actor: number) {
  if (!name || name.length > 160 || email.length > 254 || (email && !/^[^\s@,;:?&#%]+@[^\s@,;:?&#%]+\.[^\s@,;:?&#%]+$/.test(email))) {
    throw new Error("Bitte einen Namen und eine gültige E-Mail-Adresse eingeben.");
  }
  transaction((database) => {
    const result = id
      ? database.prepare("UPDATE readers SET name=?,email=? WHERE id=? RETURNING id").get(name, email, id)
      : database.prepare("INSERT INTO readers(name,email) VALUES (?,?) RETURNING id").get(name, email);
    if (!result) throw new Error("Kontakt nicht gefunden.");
    audit(database, actor, id ? "Ablesekontakt bearbeitet" : "Ablesekontakt angelegt", String(result.id));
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
  id: number; number: string; name: string; location: string; unit_name: string; unit_number: string;
  reader_id: number | null; reader_name: string | null; token: string | null;
};

export function deliveryRows(round: number) {
  return db().prepare(`
    SELECT q.id,m.number,m.name,m.location,m.unit_name,m.unit_number,
           COALESCE(l.reader_id,d.id) AS reader_id, COALESCE(l.name,d.name) AS reader_name, l.token
    FROM requests q
    JOIN meters m ON m.id=q.meter_id
    LEFT JOIN meter_readers mr ON mr.meter_id=m.id
    LEFT JOIN property_readers pr ON pr.property_number=m.property_number
    LEFT JOIN readers d ON d.id=COALESCE(mr.reader_id,pr.reader_id)
    LEFT JOIN reading_list_requests j ON j.request_id=q.id
    LEFT JOIN reading_lists l ON l.id=j.list_id
    WHERE q.round_id=? ORDER BY reader_name,m.number,m.name
  `).all(round) as DeliveryRow[];
}

export function prepareLists(round: number, actor: number) {
  transaction((database) => {
    const record = database.prepare("SELECT due FROM rounds WHERE id=?").get(round);
    if (!record) throw new Error("Ableserunde nicht gefunden.");
    if (String(record.due) < today()) throw new Error("Die Ablesefrist ist abgelaufen.");
    const ensure = database.prepare(`
      INSERT INTO reading_lists(round_id,reader_id,token,name,email)
      SELECT ?,id,?,name,email FROM readers WHERE id=?
      ON CONFLICT(round_id,reader_id) DO NOTHING
    `);
    const add = database.prepare(`
      INSERT INTO reading_list_requests(request_id,list_id)
      SELECT ?,id FROM reading_lists WHERE round_id=? AND reader_id=?
    `);
    const rows = deliveryRows(round).filter((row) => row.reader_id && !row.token);
    for (const row of rows) {
      ensure.run(round, randomBytes(32).toString("base64url"), row.reader_id);
      add.run(row.id, round, row.reader_id);
    }
    if (rows.length) audit(database, actor, "Ableselisten vorbereitet", String(round));
  });
}

export function revokeList(round: number, list: number, actor: number) {
  transaction((database) => {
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
