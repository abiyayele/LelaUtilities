import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";

const meterSchema = (table: string) => `
    CREATE TABLE ${table} (
      id INTEGER PRIMARY KEY, property_number TEXT NOT NULL, property_name TEXT NOT NULL,
      building TEXT NOT NULL, unit_number TEXT NOT NULL, unit_name TEXT NOT NULL,
      type TEXT NOT NULL, number TEXT NOT NULL, name TEXT NOT NULL, location TEXT NOT NULL,
      register TEXT NOT NULL DEFAULT '',
      UNIQUE(property_number, building, unit_number, type, number, register)
    );
`;

const readingListSchema = (table: string) => `
    CREATE TABLE ${table} (
      id INTEGER PRIMARY KEY, round_id INTEGER NOT NULL REFERENCES rounds(id) ON DELETE CASCADE,
      reader_id INTEGER NOT NULL REFERENCES readers(id), token TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL, email TEXT NOT NULL
    );
`;

function hasOneListPerReader(database: DatabaseSync) {
  return database.prepare(`
    SELECT 1 FROM pragma_index_list('reading_lists') AS i
    WHERE i.origin='u' AND (SELECT COUNT(*) FROM pragma_index_info(i.name))=2
  `).get();
}

function migrateReadingLists(database: DatabaseSync) {
  database.exec("PRAGMA foreign_keys = OFF; BEGIN IMMEDIATE;");
  try {
    if (hasOneListPerReader(database)) {
      database.exec(`
        ${readingListSchema("reading_lists_by_shipment")}
        INSERT INTO reading_lists_by_shipment(id,round_id,reader_id,token,name,email)
          SELECT id,round_id,reader_id,token,name,email FROM reading_lists;
        DROP TABLE reading_lists;
        ALTER TABLE reading_lists_by_shipment RENAME TO reading_lists;
      `);
      if (database.prepare("PRAGMA foreign_key_check").get()) throw new Error("Reading list migration found a foreign key violation");
    }
    database.exec("COMMIT");
  } catch (error) {
    database.exec("ROLLBACK");
    throw error;
  } finally {
    database.exec("PRAGMA foreign_keys = ON");
  }
}

function migrateMeterRegisters(database: DatabaseSync) {
  database.exec("PRAGMA foreign_keys = OFF; BEGIN IMMEDIATE;");
  try {
    const hasRegister = database.prepare("SELECT 1 FROM pragma_table_info('meters') WHERE name='register'").get();
    if (!hasRegister) {
      database.exec(`
        ${meterSchema("meters_with_registers")}
        INSERT INTO meters_with_registers(id, property_number, property_name, building, unit_number, unit_name, type, number, name, location)
          SELECT id, property_number, property_name, building, unit_number, unit_name, type, number, name, location FROM meters;
        DROP TABLE meters;
        ALTER TABLE meters_with_registers RENAME TO meters;
      `);
      if (database.prepare("PRAGMA foreign_key_check").get()) throw new Error("Meter migration found a foreign key violation");
    }
    database.exec("COMMIT");
  } catch (error) {
    database.exec("ROLLBACK");
    throw error;
  } finally {
    database.exec("PRAGMA foreign_keys = ON");
  }
}

let connection: DatabaseSync | undefined;
export function db() {
  if (connection) return connection;
  const path = process.env.DATABASE_PATH ?? "./data/utility.sqlite";
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const database = new DatabaseSync(path);
  database.exec(`
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 5000;
    PRAGMA journal_mode = WAL;
    ${meterSchema("IF NOT EXISTS meters")}
    CREATE TABLE IF NOT EXISTS history (
      meter_id INTEGER NOT NULL REFERENCES meters(id), date TEXT NOT NULL,
      value TEXT NOT NULL, estimated INTEGER NOT NULL, PRIMARY KEY(meter_id, date)
    );
    CREATE TABLE IF NOT EXISTS rounds (
      id INTEGER PRIMARY KEY, title TEXT NOT NULL, due TEXT NOT NULL,
      property_number TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS requests (
      id INTEGER PRIMARY KEY, round_id INTEGER NOT NULL REFERENCES rounds(id),
      meter_id INTEGER NOT NULL REFERENCES meters(id), token TEXT UNIQUE NOT NULL,
      submitted_at TEXT, value TEXT, problem TEXT, revoked INTEGER NOT NULL DEFAULT 0, reading_date TEXT,
      UNIQUE(round_id, meter_id)
    );
    CREATE TABLE IF NOT EXISTS corrections (
      id INTEGER PRIMARY KEY, request_id INTEGER NOT NULL REFERENCES requests(id),
      old_value TEXT, new_value TEXT NOT NULL, reason TEXT NOT NULL, changed_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS staff (
      id INTEGER PRIMARY KEY,
      username TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('admin', 'employee')),
      active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0, 1)),
      must_change INTEGER NOT NULL DEFAULT 0 CHECK(must_change IN (0, 1))
    );
    CREATE TABLE IF NOT EXISTS staff_sessions (
      digest TEXT PRIMARY KEY,
      staff_id INTEGER NOT NULL REFERENCES staff(id),
      expires INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS staff_sessions_staff_id ON staff_sessions(staff_id);
    CREATE TABLE IF NOT EXISTS readers (
      id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL DEFAULT ''
    );
    CREATE TABLE IF NOT EXISTS property_readers (
      property_number TEXT PRIMARY KEY, reader_id INTEGER NOT NULL REFERENCES readers(id)
    );
    CREATE TABLE IF NOT EXISTS meter_readers (
      meter_id INTEGER PRIMARY KEY REFERENCES meters(id) ON DELETE CASCADE,
      reader_id INTEGER NOT NULL REFERENCES readers(id)
    );
    CREATE TABLE IF NOT EXISTS round_readers (
      round_id INTEGER PRIMARY KEY REFERENCES rounds(id) ON DELETE CASCADE,
      reader_id INTEGER NOT NULL REFERENCES readers(id) ON DELETE CASCADE
    );
    ${readingListSchema("IF NOT EXISTS reading_lists")}
    CREATE TABLE IF NOT EXISTS reading_list_requests (
      request_id INTEGER PRIMARY KEY REFERENCES requests(id) ON DELETE CASCADE,
      list_id INTEGER NOT NULL REFERENCES reading_lists(id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS reading_list_email (
      list_id INTEGER PRIMARY KEY REFERENCES reading_lists(id) ON DELETE CASCADE,
      state TEXT NOT NULL CHECK(state IN ('queued','sending','sent','failed','uncertain')),
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS meter_import_keys (
      source_key TEXT PRIMARY KEY, meter_id INTEGER NOT NULL REFERENCES meters(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS meter_import_keys_meter ON meter_import_keys(meter_id);
    CREATE TABLE IF NOT EXISTS submission_changes (
      id INTEGER PRIMARY KEY, request_id INTEGER NOT NULL REFERENCES requests(id) ON DELETE CASCADE,
      staff_id INTEGER NOT NULL REFERENCES staff(id), old_value TEXT, old_problem TEXT,
      new_value TEXT, reason TEXT NOT NULL, changed_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS removed_rounds (
      round_id INTEGER PRIMARY KEY REFERENCES rounds(id) ON DELETE CASCADE,
      staff_id INTEGER NOT NULL REFERENCES staff(id),
      removed_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS staff_audit (
      id INTEGER PRIMARY KEY,
      staff_id INTEGER NOT NULL REFERENCES staff(id),
      action TEXT NOT NULL,
      target TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
  `);
  if (!database.prepare("SELECT 1 FROM pragma_table_info('meters') WHERE name='register'").get()) {
    migrateMeterRegisters(database);
  }
  if (hasOneListPerReader(database)) migrateReadingLists(database);
  database.exec("CREATE INDEX IF NOT EXISTS reading_lists_round_reader ON reading_lists(round_id,reader_id)");
  database.exec(`
    CREATE TABLE IF NOT EXISTS reading_list_email_drafts (
      list_id INTEGER PRIMARY KEY REFERENCES reading_lists(id) ON DELETE CASCADE,
      content TEXT NOT NULL, revision TEXT NOT NULL
    )
  `);
  database.exec("BEGIN IMMEDIATE");
  try {
    if (!database.prepare("SELECT 1 FROM pragma_table_info('requests') WHERE name='reading_date'").get()) {
      database.exec("ALTER TABLE requests ADD COLUMN reading_date TEXT");
    }
    if (!database.prepare("SELECT 1 FROM pragma_table_info('reading_lists') WHERE name='shared_at'").get()) {
      database.exec(`
        ALTER TABLE reading_lists ADD COLUMN shared_at TEXT;
        UPDATE reading_lists SET shared_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')
        WHERE id IN (
          SELECT j.list_id FROM reading_list_requests j JOIN requests q ON q.id=j.request_id
          WHERE q.submitted_at IS NOT NULL OR EXISTS (SELECT 1 FROM submission_changes c WHERE c.request_id=q.id)
        )
      `);
    }
    database.exec("COMMIT");
  } catch (error) {
    database.exec("ROLLBACK");
    database.close();
    throw error;
  }
  connection = database;
  return database;
}

export function transaction<T>(work: (database: DatabaseSync) => T): T {
  const database = db();
  database.exec("BEGIN IMMEDIATE");
  try {
    const result = work(database);
    database.exec("COMMIT");
    return result;
  } catch (error) {
    database.exec("ROLLBACK");
    throw error;
  }
}
