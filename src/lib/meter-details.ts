import { audit } from "./auth";
import { db, transaction } from "./database";

export type MeterDetails = {
  id: number; property_number: string; property_name: string; building: string;
  unit_number: string; unit_name: string; type: string; number: string;
  name: string; location: string; register: string;
};

export function meterKey(property: string, building: string, unit: string, type: string, number: string, register: string) {
  return JSON.stringify([property, building, unit, type, number, register]);
}

export function meterDetails(id: number) {
  return db().prepare("SELECT * FROM meters WHERE id=?").get(id) as MeterDetails | undefined;
}

export function editMeter(id: number, fields: Omit<MeterDetails, "id" | "property_number" | "property_name" | "register">, actor: number) {
  const { building, unit_number, unit_name, type, number, name, location } = fields;
  if (!type || !number || !name) throw new Error("Zählertyp, Nummer und Name sind erforderlich.");
  if ([type, number, unit_number].some((value) => value.length > 120) ||
      [building, unit_name, name, location].some((value) => value.length > 255)) {
    throw new Error("Eine Eingabe ist zu lang.");
  }
  return transaction((database) => {
    const current = meterDetails(id);
    if (!current) throw new Error("Zähler nicht gefunden.");
    const register = current.register ? name : "";
    if (register && (building || unit_number || unit_name)) throw new Error("Objektzähler haben keine Verwaltungseinheit.");
    if (!register && !unit_number && current.unit_number) throw new Error("Die Nummer der Verwaltungseinheit fehlt.");
    const property = current.property_number;
    const oldKey = meterKey(property, current.building, current.unit_number, current.type, current.number, current.register);
    const newKey = meterKey(property, building, unit_number, type, number, register);
    const reserved = database.prepare("SELECT meter_id FROM meter_import_keys WHERE source_key=?").get(newKey);
    const match = database.prepare(`
      SELECT id FROM meters WHERE property_number=? AND building=? AND unit_number=? AND type=? AND number=? AND register=?
    `).get(property, building, unit_number, type, number, register);
    if ((reserved && reserved.meter_id !== id) || (match && match.id !== id)) throw new Error("Diese Zählerkennung wird bereits verwendet.");
    database.prepare("INSERT OR IGNORE INTO meter_import_keys VALUES (?,?)").run(oldKey, id);
    database.prepare("INSERT OR IGNORE INTO meter_import_keys VALUES (?,?)").run(newKey, id);
    database.prepare(`
      UPDATE meters SET building=?,unit_number=?,unit_name=?,type=?,number=?,name=?,location=?,register=? WHERE id=?
    `).run(building, unit_number, unit_name, type, number, name, location, register, id);
    audit(database, actor, "Zähler bearbeitet", String(id));
  });
}
