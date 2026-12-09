import { parse } from "csv-parse/sync";
import type { DatabaseSync } from "node:sqlite";
import { transaction } from "./database";
import { meterKey } from "./meter-details";

const meterColumns = [
  "Objektnummer", "Objektbezeichnung", "Zähler Typ",
  "Zähler Nummer", "Zähler Name", "Zähler Ort",
  "Ablesung Datum", "Ablesung Wert", "Ablesung ist geschätzt",
];
const unitColumns = ["Gebäude Bezeichnung", "Verwaltungseinheit Nr.", "Verwaltungseinheit Bezeichnung"];

export function dateIso(value: string) {
  const german = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(value);
  const iso = german ? `${german[3]}-${german[2]}-${german[1]}` : value;
  const date = new Date(iso);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso) || !Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== iso) {
    throw new Error("Ungültiges Datum");
  }
  return iso;
}

export function decimal(value: string, imported = false) {
  const normalized = value.includes(",") && imported ? value.replaceAll(".", "") : value;
  const match = /^(\d{1,15})(?:[,.](\d{1,6}))?$/.exec(normalized);
  if (!match) throw new Error("Ungültiger Zählerstand");
  const whole = match[1].replace(/^0+(?=\d)/, "");
  const fraction = match[2]?.replace(/0+$/, "");
  return fraction ? `${whole}.${fraction}` : whole;
}

export function importMeters(csv: string, onImport?: (database: DatabaseSync, meters: number) => void) {
  let unitExport = false;
  const rows = parse(csv, {
    bom: true, delimiter: ";", skip_empty_lines: true, trim: true,
    columns(headers: string[]) {
      const hasUnitColumns = unitColumns.some((column) => headers.includes(column));
      if (new Set(headers).size !== headers.length || meterColumns.some((column) => !headers.includes(column)) ||
          (hasUnitColumns && !unitColumns.every((column) => headers.includes(column)))) {
        throw new Error("Die Datei entspricht keinem vollständigen VE-Zähler- oder Objektzähler-Export.");
      }
      unitExport = hasUnitColumns;
      return headers;
    },
  }) as Record<string, string>[];
  if (!rows.length) throw new Error("Die Datei enthält keine Zähler.");

  return transaction((database) => {
    const upsert = database.prepare(`
      INSERT INTO meters(property_number, property_name, building, unit_number, unit_name, type, number, name, location, register)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(property_number, building, unit_number, type, number, register) DO UPDATE SET
        property_name=excluded.property_name, unit_name=excluded.unit_name, name=excluded.name,
        location=COALESCE(NULLIF(excluded.location,''),meters.location)
      RETURNING id
    `);
    const lookupKey = database.prepare("SELECT meter_id AS id FROM meter_import_keys WHERE source_key=?");
    const getHistory = database.prepare("SELECT value, estimated FROM history WHERE meter_id=? AND date=?");
    const addHistory = database.prepare("INSERT INTO history VALUES (?, ?, ?, ?)");
    const meters = new Set<number>();
    let added = 0;
    rows.forEach((row, index) => {
      try {
        const [property, propertyName, type, number, name, location, date, value, estimate] =
          meterColumns.map((column) => row[column]);
        const [building, unit, unitName] = unitColumns.map((column) => row[column] ?? "");
        const register = unitExport ? "" : name;
        if (!unitExport && !register) throw new Error("Zählername für Objektzähler fehlt");
        if (!property || !propertyName || !type || !number) throw new Error("Objekt, Zählertyp oder Zählernummer fehlt");
        if (Boolean(date) !== Boolean(value)) throw new Error("Ablesedatum und Wert müssen zusammen angegeben werden");
        const key = meterKey(property, building, unit, type, number, register);
        const { id } = (lookupKey.get(key) ??
          upsert.get(property, propertyName, building, unit, unitName, type, number, name, location, register)) as { id: number };
        meters.add(id);
        if (!date) return;
        const day = dateIso(date);
        const reading = decimal(value, true);
        const estimated = estimate.toLowerCase() === "ja" ? 1 : 0;
        const existing = getHistory.get(id, day);
        if (existing && (existing.value !== reading || existing.estimated !== estimated)) throw new Error("Widersprüchliche historische Ablesung");
        if (!existing) {
          addHistory.run(id, day, reading, estimated);
          added++;
        }
      } catch (error) {
        throw new Error(`Datensatz ${index + 1}: ${error instanceof Error ? error.message : "Import fehlgeschlagen"}`);
      }
    });
    onImport?.(database, meters.size);
    return { meters: meters.size, added };
  });
}
