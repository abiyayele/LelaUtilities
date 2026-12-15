import { audit } from "./auth";
import { db, transaction } from "./database";

export const readingProblems = [
  { code: "inaccessible", label: "Zähler nicht zugänglich" },
  { code: "not_found", label: "Zähler nicht auffindbar" },
  { code: "unreadable_display", label: "Anzeige nicht lesbar" },
] as const;

export function readingProblemLabel(value: string) {
  return readingProblems.find(({ code, label }) => value === code || value === label)?.label;
}

export const tokenPattern = /^[A-Za-z0-9_-]{43}$/;
export const readingProblemMaxLength = 300;

export const today = () => new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit",
}).format(new Date());

const details = `
  SELECT q.*, m.property_name, m.property_number, m.building, m.unit_number, m.unit_name,
         m.type, m.number, m.name, m.location, m.register, r.due,
         (SELECT h.value FROM history h WHERE h.meter_id=m.id ORDER BY h.date DESC LIMIT 1) AS previous
  FROM requests q JOIN meters m ON q.meter_id=m.id JOIN rounds r ON q.round_id=r.id
    AND NOT EXISTS (SELECT 1 FROM removed_rounds x WHERE x.round_id=r.id)
`;

export type ReadingRequest = {
  id: number; meter_id: number; token: string; due: string; revoked: number; submitted_at: string | null;
  value: string | null; problem: string | null; previous: string | null; reading_date: string | null;
  property_name: string; property_number: string; building: string; unit_number: string; unit_name: string;
  type: string; number: string; name: string; location: string; register: string;
};

export function requests(round: number) {
  return db().prepare(details + " WHERE q.round_id=? ORDER BY m.building,m.unit_number,m.type,m.number")
    .all(round) as ReadingRequest[];
}

export function requestForToken(token: string) {
  if (!tokenPattern.test(token)) return undefined;
  return db().prepare(details + " WHERE q.token=?").get(token) as ReadingRequest | undefined;
}

export function status(row: Pick<ReadingRequest, "problem" | "submitted_at" | "revoked" | "due">, day?: string) {
  if (row.problem) return "Nicht ablesbar";
  if (row.submitted_at) return "Erledigt";
  if (row.revoked) return "Gesperrt";
  return row.due < (day ?? today()) ? "Überfällig" : "Offen";
}

export function activeRound(id: number) {
  return db().prepare(`
    SELECT r.id,r.title,r.due,
      COALESCE((SELECT MAX(property_name) FROM meters WHERE property_number=r.property_number),r.property_number) AS property_name
    FROM rounds r WHERE r.id=? AND r.id NOT IN (SELECT round_id FROM removed_rounds)
  `).get(id) as { id: number; title: string; due: string; property_name: string } | undefined;
}

export function setRoundRemoved(id: number, actor: number, remove: boolean) {
  if (!Number.isSafeInteger(id) || id < 1) throw new Error("Ungültige Ableserunde.");
  transaction((database) => {
    if (!database.prepare("SELECT 1 FROM rounds WHERE id=?").get(id)) throw new Error("Ableserunde nicht gefunden.");
    const result = remove
      ? database.prepare("INSERT OR IGNORE INTO removed_rounds VALUES (?,?,?)").run(id, actor, new Date().toISOString())
      : database.prepare("DELETE FROM removed_rounds WHERE round_id=?").run(id);
    if (result.changes) audit(database, actor, remove ? "Ableserunde entfernt" : "Ableserunde wiederhergestellt", String(id));
  });
}
