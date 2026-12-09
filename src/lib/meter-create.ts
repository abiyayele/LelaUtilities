import { audit } from "./auth";
import { transaction } from "./database";
import { meterKey } from "./meter-details";

type MeterInput = {
  property: string; propertyNumber: string; propertyName: string; scope: string;
  building: string; unitNumber: string; unitName: string;
  type: string; number: string; name: string; location: string;
};

export function createMeter(input: MeterInput, staffId: number) {
  const isNew = input.property === "__new__";
  const property = isNew ? input.propertyNumber : input.property;
  if (!property || !input.type || !input.number || !input.name || property === "__new__") {
    throw new Error("Objekt, Zählertyp, Zählernummer und Zählername sind erforderlich.");
  }
  if (input.scope !== "property" && input.scope !== "unit") throw new Error("Ungültige Zählerzuordnung.");
  const isUnit = input.scope === "unit";
  if (isUnit && !input.unitNumber) throw new Error("Die Nummer der Verwaltungseinheit fehlt.");
  const limits = [
    [property, 120], [input.type, 120], [input.number, 120], [input.name, 255], [input.location, 255],
    [input.propertyName, 255], [input.building, 255], [input.unitNumber, 120], [input.unitName, 255],
  ] as const;
  if (limits.some(([value, max]) => value.length > max)) throw new Error("Eine Eingabe ist zu lang.");

  return transaction((database) => {
    const current = database.prepare("SELECT MAX(property_name) AS name FROM meters WHERE property_number=?")
      .get(property) as { name: string | null };
    if (isNew && current.name !== null) throw new Error("Diese Objektnummer existiert bereits. Wählen Sie das Objekt aus der Liste.");
    if (!isNew && current.name === null) throw new Error("Das ausgewählte Objekt wurde nicht gefunden.");
    const propertyName = isNew ? input.propertyName : current.name;
    if (!propertyName) throw new Error("Der Objektname fehlt.");
    const register = isUnit ? "" : input.name;
    const key = meterKey(property, isUnit ? input.building : "", isUnit ? input.unitNumber : "", input.type, input.number, register);
    if (database.prepare("SELECT 1 FROM meter_import_keys WHERE source_key=?").get(key)) {
      throw new Error("Diese Zählerkennung wird bereits verwendet.");
    }
    const created = database.prepare(`
      INSERT INTO meters(property_number, property_name, building, unit_number, unit_name, type, number, name, location, register)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(property_number, building, unit_number, type, number, register) DO NOTHING
      RETURNING id
    `).get(property, propertyName, isUnit ? input.building : "", isUnit ? input.unitNumber : "",
      isUnit ? input.unitName : "", input.type, input.number, input.name, input.location, register) as { id: number } | undefined;
    if (!created) throw new Error("Dieser Zähler ist bereits im Bestand.");
    audit(database, staffId, "Zähler hinzugefügt", String(created.id));
    return { property, number: input.number };
  });
}
