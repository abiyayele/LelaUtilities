"use client";

import { useState } from "react";

type Props = { properties: { number: string; name: string }[]; types: string[]; initialProperty?: string };

export default function MeterForm({ properties, types, initialProperty }: Props) {
  const [property, setProperty] = useState(properties.some((item) => item.number === initialProperty) ? initialProperty ?? "" : "");
  const [scope, setScope] = useState("property");
  const suggestions = [...new Set([...types, "Strom", "Gas", "Kaltwasser", "Warmwasser", "Fernwärme"])]
    .sort((a, b) => a.localeCompare(b, "de"));

  return <form action="/api/meter-create" method="post">
    {properties.length > 0 && <label>Objekt
      <select name="property" value={property} onChange={(event) => setProperty(event.target.value)} required>
        <option value="" disabled>Objekt auswählen</option>
        {properties.map((item) => <option key={item.number} value={item.number}>{item.name} · {item.number}</option>)}
        <option value="__new__">Neues Objekt anlegen</option>
      </select>
    </label>}
    {!properties.length && <input type="hidden" name="property" value="__new__" />}
    {(!properties.length || property === "__new__") && <div className="meter-form-grid">
      <label>Objektnummer<input name="propertyNumber" maxLength={120} required /></label>
      <label>Objektname<input name="propertyName" maxLength={255} required /></label>
    </div>}
    <label>Zuordnung
      <select name="scope" value={scope} onChange={(event) => setScope(event.target.value)}>
        <option value="property">Objektzähler</option>
        <option value="unit">Zähler einer Verwaltungseinheit</option>
      </select>
    </label>
    {scope === "unit" && <div className="meter-form-grid">
      <label>Gebäude (optional)<input name="building" maxLength={255} /></label>
      <label>Verwaltungseinheit Nr.<input name="unitNumber" maxLength={120} required /></label>
      <label>Verwaltungseinheit Bezeichnung (optional)<input name="unitName" maxLength={255} /></label>
    </div>}
    <div className="meter-form-grid">
      <label>Zählertyp<input name="type" list="meter-types" maxLength={120} required />
        <datalist id="meter-types">{suggestions.map((item) => <option key={item} value={item} />)}</datalist>
      </label>
      <label>Zählernummer<input name="number" maxLength={120} required /></label>
      <label>Zählername / Register<input name="name" maxLength={255} required /></label>
      <label>Standort (optional)<input name="location" maxLength={255} /></label>
    </div>
    <button>Zähler speichern</button>
  </form>;
}
