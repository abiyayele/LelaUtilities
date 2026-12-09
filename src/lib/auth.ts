import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import type { DatabaseSync } from "node:sqlite";
import { db, transaction } from "./database";

const cookieName = "pimo_staff_session";
const duration = 8 * 60 * 60;
const hash = (value: string) => createHash("sha256").update(value).digest("hex");
const scryptOptions = { N: 2 ** 15, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };

export type Role = "admin" | "employee";
export type Staff = {
  id: number; username: string; name: string; role: Role; active: number; must_change: number;
};
type Credential = Staff & { password_hash: string };

export const roleLabel = (role: Role) => role === "admin" ? "Administrator" : "Mitarbeitende";
export const canManageStaff = (staff: Staff | null) => staff?.role === "admin" && !staff.must_change;

function passwordKey(password: string, salt: string) {
  return new Promise<Buffer>((resolve, reject) => {
    scrypt(password, salt, 64, scryptOptions, (error, key) => {
      if (error) reject(error);
      else resolve(key);
    });
  });
}

async function makePasswordHash(password: string) {
  if (password.length < 14 || password.length > 200) throw new Error("Das Passwort muss 14 bis 200 Zeichen lang sein.");
  const salt = randomBytes(16).toString("hex");
  return salt + ":" + (await passwordKey(password, salt)).toString("hex");
}

async function checkPassword(password: string, stored?: string) {
  if (password.length > 200) return false;
  const [salt, expected] = (stored ?? "0".repeat(32) + ":" + "0".repeat(128)).split(":");
  const derived = await passwordKey(password, salt);
  const known = Buffer.from(expected, "hex");
  return known.length === derived.length && timingSafeEqual(derived, known) && Boolean(stored);
}

function usernameFor(value: string) {
  const name = value.trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9._@+-]{2,79}$/.test(name)) {
    throw new Error("Benutzername: 3 bis 80 Zeichen, ohne Leerzeichen oder Umlaute.");
  }
  return name;
}

export function origin() {
  return new URL(process.env.APP_ORIGIN ?? "http://localhost:3200").origin;
}

export function needsSetup(database = db()) {
  return !database.prepare("SELECT 1 FROM staff LIMIT 1").get();
}

export function bootstrapAllowed() {
  return needsSetup() && (process.env.STAFF_PASSWORD?.length ?? 0) >= 20;
}

export function setupKeyMatches(value: string) {
  const password = process.env.STAFF_PASSWORD;
  return Boolean(password && password.length >= 20 &&
    timingSafeEqual(Buffer.from(hash(value)), Buffer.from(hash(password))));
}

export function audit(database: DatabaseSync, actor: number, action: string, target: string) {
  database.prepare("INSERT INTO staff_audit(staff_id,action,target,created_at) VALUES (?,?,?,?)")
    .run(actor, action, target, new Date().toISOString());
}

type NewStaff = { username: string; name: string; password: string; role: Role; actor?: number };
export async function createStaff(input: NewStaff) {
  const username = usernameFor(input.username);
  if (!input.name || input.name.length > 100) throw new Error("Bitte einen Namen mit höchstens 100 Zeichen angeben.");
  const passwordHash = await makePasswordHash(input.password);
  return transaction((database) => {
    if (input.actor === undefined && !needsSetup(database)) throw new Error("Die Ersteinrichtung ist bereits abgeschlossen.");
    if (input.actor !== undefined && !database.prepare("SELECT 1 FROM staff WHERE id=? AND role='admin' AND active=1 AND must_change=0").get(input.actor)) {
      throw new Error("Diese Aktion erfordert ein Administratorkonto.");
    }
    if (database.prepare("SELECT 1 FROM staff WHERE username=?").get(username)) throw new Error("Dieser Benutzername ist bereits vergeben.");
    const staff = database.prepare(`
      INSERT INTO staff(username,name,password_hash,role,must_change) VALUES (?,?,?,?,?)
      RETURNING id,username,name,role,active,must_change
    `).get(username, input.name, passwordHash, input.role, Number(input.actor !== undefined)) as Staff;
    audit(database, input.actor ?? staff.id, "Konto erstellt", staff.username);
    return staff;
  });
}

export async function authenticate(username: string, password: string) {
  const credential = db().prepare("SELECT * FROM staff WHERE username=? AND active=1")
    .get(username.trim().toLowerCase()) as Credential | undefined;
  if (!await checkPassword(password, credential?.password_hash) || !credential) return null;
  return credential;
}

export async function staffSession() {
  const value = (await cookies()).get(cookieName)?.value;
  if (!value) return null;
  return (db().prepare(`
    SELECT a.id,a.username,a.name,a.role,a.active,a.must_change
    FROM staff_sessions s JOIN staff a ON a.id=s.staff_id
    WHERE s.digest=? AND s.expires>? AND a.active=1
  `).get(hash(value), Date.now()) as Staff | undefined) ?? null;
}

export async function logIn(staffId: number, verifiedHash?: string) {
  const token = randomBytes(32).toString("base64url");
  const expires = Date.now() + duration * 1000;
  const change = transaction((database) => {
    database.prepare("DELETE FROM staff_sessions WHERE expires<=?").run(Date.now());
    return database.prepare(`
      INSERT INTO staff_sessions SELECT ?,id,? FROM staff
      WHERE id=? AND active=1 AND (? IS NULL OR password_hash=?)
    `).run(hash(token), expires, staffId, verifiedHash ?? null, verifiedHash ?? null);
  });
  if (!change.changes) return false;
  (await cookies()).set(cookieName, token, {
    httpOnly: true, sameSite: "strict", secure: origin().startsWith("https:"), path: "/", maxAge: duration,
  });
  return true;
}

export async function logOut() {
  const jar = await cookies();
  const token = jar.get(cookieName)?.value;
  if (token) db().prepare("DELETE FROM staff_sessions WHERE digest=?").run(hash(token));
  jar.delete(cookieName);
}

export async function changeOwnPassword(staff: Staff, current: string, next: string) {
  if (current === next) throw new Error("Bitte wählen Sie ein anderes Passwort.");
  const credential = await authenticate(staff.username, current);
  if (!credential) throw new Error("Das aktuelle Passwort ist falsch.");
  const passwordHash = await makePasswordHash(next);
  transaction((database) => {
    const changed = database.prepare("UPDATE staff SET password_hash=?,must_change=0 WHERE id=? AND active=1 AND password_hash=?")
      .run(passwordHash, staff.id, credential.password_hash);
    if (!changed.changes) throw new Error("Das Konto wurde geändert. Bitte erneut anmelden.");
    database.prepare("DELETE FROM staff_sessions WHERE staff_id=?").run(staff.id);
    audit(database, staff.id, "Passwort geändert", staff.username);
  });
  await logOut();
}

export async function manageStaff(actor: Staff, id: number, operation: string, role: Role, password: string) {
  if (!Number.isSafeInteger(id) || id < 1 || actor.id === id) throw new Error("Ungültiges Zielkonto.");
  const passwordHash = operation === "reset" ? await makePasswordHash(password) : null;
  transaction((database) => {
    const current = database.prepare("SELECT role,active,must_change FROM staff WHERE id=?").get(actor.id);
    if (!current || current.role !== "admin" || current.active !== 1 || current.must_change !== 0) {
      throw new Error("Diese Aktion erfordert ein Administratorkonto.");
    }
    const target = database.prepare("SELECT username,role,active FROM staff WHERE id=?").get(id);
    if (!target) throw new Error("Konto nicht gefunden.");
    if (operation === "role") {
      database.prepare("UPDATE staff SET role=? WHERE id=?").run(role, id);
    } else if (operation === "enable" || operation === "disable") {
      database.prepare("UPDATE staff SET active=? WHERE id=?").run(Number(operation === "enable"), id);
    } else if (operation === "reset" && passwordHash) {
      database.prepare("UPDATE staff SET password_hash=?,must_change=1 WHERE id=?").run(passwordHash, id);
    } else {
      throw new Error("Ungültige Kontoaktion.");
    }
    database.prepare("DELETE FROM staff_sessions WHERE staff_id=?").run(id);
    const actions: Record<string, string> = {
      role: "Rolle geändert", enable: "Konto aktiviert", disable: "Konto deaktiviert", reset: "Passwort zurückgesetzt",
    };
    audit(database, actor.id, actions[operation], String(target.username));
  });
}

export function readingOrigin() {
  const configured = process.env.READING_ORIGIN;
  return configured ? new URL(configured).origin : origin();
}
