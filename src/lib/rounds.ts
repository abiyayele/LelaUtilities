import { db } from "./database";

export const tokenPattern = /^[A-Za-z0-9_-]{43}$/;

export const today = () => new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit",
}).format(new Date());

const details = `
  SELECT q.*, m.property_name, m.property_number, m.building, m.unit_number, m.unit_name,
         m.type, m.number, m.name, m.location, m.register, r.due,
         (SELECT h.value FROM history h WHERE h.meter_id=m.id ORDER BY h.date DESC LIMIT 1) AS previous
  FROM requests q JOIN meters m ON q.meter_id=m.id JOIN rounds r ON q.round_id=r.id
`;

export type ReadingRequest = {
  id: number; meter_id: number; token: string; due: string; revoked: number; submitted_at: string | null;
  value: string | null; problem: string | null; previous: string | null;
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

export function status(row: ReadingRequest) {
  if (row.problem) return "Nicht ablesbar";
  if (row.submitted_at) return "Erledigt";
  if (row.revoked) return "Gesperrt";
  return row.due < today() ? "Überfällig" : "Offen";
}
