import { randomBytes } from "node:crypto";
import { chmodSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { audit } from "./auth";
import { db, transaction } from "./database";

const scopes = ["meter", "property", "inventory", "history", "reader", "contacts", "round"] as const;
type Scope = typeof scopes[number];

export function removalScope(value: string) {
  return scopes.find((scope) => scope === value);
}

function selectedMeters(scope: Scope, key: string) {
  if (scope === "meter") return { sql: "SELECT id FROM meters WHERE id=?", args: [key] };
  if (scope === "property") return { sql: "SELECT id FROM meters WHERE property_number=?", args: [key] };
  return { sql: "SELECT id FROM meters", args: [] };
}

function selectedRequests(scope: Scope, key: string) {
  if (scope === "round") return { sql: "SELECT id FROM requests WHERE round_id=?", args: [key] };
  const meters = selectedMeters(scope, key);
  return { sql: `SELECT id FROM requests WHERE meter_id IN (${meters.sql})`, args: meters.args };
}

function count(database: DatabaseSync, sql: string, args: string[] = []) {
  return Number(database.prepare(sql).get(...args)?.total ?? 0);
}

export function previewRemoval(scope: Scope, key: string, database = db()) {
  if (["round", "reader", "meter"].includes(scope) && !/^[1-9]\d{0,14}$/.test(key)) return null;
  if (scope === "property" && (!key || key.length > 120)) return null;
  if (scope === "contacts" || scope === "reader") {
    const where = scope === "reader" ? "WHERE id=?" : "";
    const args = scope === "reader" ? [key] : [];
    const reader = scope === "reader" ? database.prepare("SELECT name FROM readers WHERE id=?").get(key) : null;
    const contacts = count(database, `SELECT COUNT(*) AS total FROM readers ${where}`, args);
    if (!contacts) return null;
    const lists = count(database, `SELECT COUNT(*) AS total FROM reading_lists WHERE reader_id IN (SELECT id FROM readers ${where})`, args);
    return { title: reader ? String(reader.name) : "Alle Ablesekontakte", contacts, lists };
  }
  if (scope === "round") {
    const round = database.prepare("SELECT r.title FROM rounds r JOIN removed_rounds x ON x.round_id=r.id WHERE r.id=?").get(key);
    if (!round) return null;
    const requests = count(database, "SELECT COUNT(*) AS total FROM requests WHERE round_id=?", [key]);
    return { title: String(round.title), rounds: 1, requests };
  }

  const meters = selectedMeters(scope, key);
  const title = scope === "meter"
    ? database.prepare("SELECT number || ' · ' || name AS label FROM meters WHERE id=?").get(key)?.label
    : scope === "property" ? database.prepare("SELECT MAX(property_name) AS label FROM meters WHERE property_number=?").get(key)?.label
      : scope === "history" ? "Alle importierten Ablesungen" : "Gesamter Zählerbestand";
  if (!title) return null;
  const history = count(database, `SELECT COUNT(*) AS total FROM history WHERE meter_id IN (${meters.sql})`, meters.args);
  if (scope === "history") return history ? { title: String(title), history } : null;
  const meterCount = count(database, `SELECT COUNT(*) AS total FROM (${meters.sql})`, meters.args);
  const requests = selectedRequests(scope, key);
  const requestCount = count(database, `SELECT COUNT(*) AS total FROM (${requests.sql})`, requests.args);
  const rounds = count(database, scope === "inventory" ? "SELECT COUNT(*) AS total FROM rounds"
    : `SELECT COUNT(DISTINCT round_id) AS total FROM requests WHERE id IN (${requests.sql})`, requests.args);
  if (!meterCount && !rounds) return null;
  return { title: String(title), meters: meterCount, history, requests: requestCount, rounds };
}

function snapshot() {
  const path = resolve(/*turbopackIgnore: true*/ process.cwd(), process.env.DATABASE_PATH ?? "data/utility.sqlite");
  const parent = dirname(path);
  const backups = join(parent, "backups");
  mkdirSync(backups, { recursive: true, mode: 0o700 });
  const dir = mkdtempSync(join(backups, "before-removal-"));
  const file = join(dir, "database.sqlite");
  try {
    // The writer holds BEGIN IMMEDIATE. This connection reads the pre-change snapshot.
    const source = new DatabaseSync(path, { readOnly: true });
    try {
      source.prepare("VACUUM INTO ?").run(file);
    } finally {
      source.close();
    }
    chmodSync(file, 0o600);
    const copy = new DatabaseSync(file, { readOnly: true });
    try {
      if (copy.prepare("PRAGMA quick_check").get()?.quick_check !== "ok") {
        throw new Error("Die Sicherung konnte nicht überprüft werden.");
      }
    } finally {
      copy.close();
    }
    return relative(parent, file);
  } catch (error) {
    rmSync(dir, { recursive: true, force: true });
    throw error;
  }
}

function deleteRequests(database: DatabaseSync, scope: Scope, key: string) {
  const requests = selectedRequests(scope, key);
  database.prepare(`DELETE FROM corrections WHERE request_id IN (${requests.sql})`).run(...requests.args);
  database.prepare(`DELETE FROM requests WHERE id IN (${requests.sql})`).run(...requests.args);
}

function deleteRound(database: DatabaseSync, key: string) {
  deleteRequests(database, "round", key);
  database.prepare("DELETE FROM rounds WHERE id=?").run(key);
}

export function deleteRemovedRounds(selection: FormDataEntryValue[], actor: number) {
  return transaction((database) => {
    const archived = new Map(database.prepare("SELECT round_id,removed_at FROM removed_rounds").all()
      .map(({ round_id, removed_at }) => [`${round_id}:${removed_at}`, String(round_id)]));
    const ids = [...new Set(selection)].map((key) => typeof key === "string" ? archived.get(key) ?? "" : "");
    if (!ids.length || ids.includes("")) return false;

    const backup = snapshot();
    for (const id of ids) {
      deleteRound(database, id);
      audit(database, actor, "Daten gelöscht", `round ${id} · ${backup}`);
    }
    return true;
  });
}

export function removeData(scope: Scope, key: string, expected: string, actor: number) {
  return transaction((database) => {
    const current = previewRemoval(scope, key, database);
    if (!current || JSON.stringify(current) !== expected) {
      throw new Error("Die Daten haben sich geändert. Bitte prüfen Sie die Vorschau erneut.");
    }
    const backup = snapshot();
    if (scope === "contacts" || scope === "reader") {
      const where = scope === "reader" ? "WHERE id=?" : "";
      const args = scope === "reader" ? [key] : [];
      const readers = `SELECT id FROM readers ${where}`;
      const rotate = database.prepare("UPDATE requests SET token=? WHERE id=?");
      const links = database.prepare(`
        SELECT j.request_id FROM reading_list_requests j JOIN reading_lists l ON l.id=j.list_id WHERE l.reader_id IN (${readers})
      `).all(...args);
      for (const link of links) rotate.run(randomBytes(32).toString("base64url"), link.request_id);
      database.prepare(`DELETE FROM reading_lists WHERE reader_id IN (${readers})`).run(...args);
      database.prepare(`DELETE FROM property_readers WHERE reader_id IN (${readers})`).run(...args);
      database.prepare(`DELETE FROM meter_readers WHERE reader_id IN (${readers})`).run(...args);
      database.prepare(`DELETE FROM readers ${where}`).run(...args);
    } else if (scope === "round") {
      deleteRound(database, key);
    } else {
      const meters = selectedMeters(scope, key);
      database.prepare(`DELETE FROM history WHERE meter_id IN (${meters.sql})`).run(...meters.args);
      if (scope !== "history") {
        const rounds = scope === "inventory" ? database.prepare("SELECT id FROM rounds").all() : database.prepare(`
          SELECT DISTINCT round_id AS id FROM requests WHERE meter_id IN (${meters.sql})
        `).all(...meters.args);
        deleteRequests(database, scope, key);
        database.prepare(`DELETE FROM meters WHERE id IN (${meters.sql})`).run(...meters.args);
        const emptyLists = database.prepare(`
          DELETE FROM reading_lists WHERE round_id=? AND id NOT IN (SELECT list_id FROM reading_list_requests)
        `);
        const emptyRound = database.prepare("DELETE FROM rounds WHERE id=? AND id NOT IN (SELECT round_id FROM requests)");
        for (const round of rounds) {
          emptyLists.run(round.id);
          emptyRound.run(round.id);
        }
        database.exec("DELETE FROM property_readers WHERE property_number NOT IN (SELECT property_number FROM meters)");
      }
    }
    audit(database, actor, "Daten gelöscht", `${scope} ${key} · ${backup}`);
    return backup;
  });
}
