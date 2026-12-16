"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";

export type ShipmentRow = {
  id: number; meter: number; number: string; name: string; location: string;
  reader: string | null; email: string | null; state: string;
  editable: boolean; prepared: boolean; listId: number | null;
};

export default function ShipmentSelection({ round, rows, revision, initialFilter, canManage, children }: {
  round: number; rows: ShipmentRow[]; revision: string; initialFilter?: string;
  canManage: boolean; children: ReactNode;
}) {
  const [filter, setFilter] = useState(initialFilter);
  const editable = rows.filter((row) => row.editable && !row.prepared);
  const [selected, setSelected] = useState<Set<number>>(() => new Set());
  const open = rows.filter((row) => row.state === "Offen");
  const checks = [
    { key: "open", label: "Offene Zähler", rows: open },
    { key: "unassigned", label: "Ohne Kontakt", rows: open.filter((row) => !row.reader) },
    { key: "missing-email", label: "Kontakt ohne E-Mail", rows: open.filter((row) => row.reader && !row.email) },
    { key: "pending", label: "Zugewiesen, ohne Ableseliste", rows: open.filter((row) => row.reader && !row.prepared) },
  ];
  const active = checks.find((check) => check.key === filter);
  const visible = active?.rows ?? rows;
  const dirty = selected.size > 0;
  const allSelected = editable.length > 0 && editable.every((row) => selected.has(row.id));

  function toggle(id: number, checked: boolean) {
    setSelected((previous) => {
      const next = new Set(previous);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  return <>
    <dl className="metric-grid">
      {checks.map((check) => <div className="metric" key={check.key}>
        <dt><button type="button" className="shipment-filters" aria-controls="empfaenger"
          aria-pressed={active === check} onClick={() => setFilter(active === check ? undefined : check.key)}>{check.label}</button></dt>
        <dd>{check.rows.length}</dd>
      </div>)}
    </dl>
    <section className="panel" id="empfaenger">
      <h2>{active?.label ?? "Zähler auswählen"}</h2>
      {active && <button type="button" className="shipment-filters" onClick={() => setFilter(undefined)}>Alle Zähler anzeigen</button>}
      {canManage && <p><Link href="/readers">Objekt-Standardkontakte verwalten</Link></p>}
      <form action="/api/delivery-prepare" method="post">
        <input type="hidden" name="round" value={round} />
        <input type="hidden" name="revision" value={revision} />
        {Array.from(selected, (id) => <input key={id} type="hidden" name="request" value={id} />)}
        {editable.length > 0 && <div className="bar shipment-controls">
          <label><input type="checkbox" checked={allSelected} ref={(input) => {
            if (input) input.indeterminate = selected.size > 0 && !allSelected;
          }} onChange={(event) =>
            setSelected(event.target.checked ? new Set(editable.map((row) => row.id)) : new Set())} /> Alle auswählen</label>
          <span className="meta" aria-live="polite">{selected.size} von {editable.length} ausgewählt</span>
          <button disabled={!dirty}>Weiter →</button>
        </div>}
        {!editable.length && <p className="meta">Keine freien Zähler für eine neue Ableseliste. Bereits erstellte Listen finden Sie unten.</p>}
        {!visible.length ? <p className="meta">Keine passenden Zähler.</p> :
          <div className="table"><table><thead><tr><th className="shipment-select">Auswahl</th><th>Zähler</th><th>Einheit / Standort</th><th>Ablesekontakt</th><th>Status</th></tr></thead>
            <tbody>{visible.map((row) => <tr key={row.id}>
              <td>{row.editable && !row.prepared ? <input type="checkbox" aria-label={`Zähler ${row.number} für den Versand auswählen`}
                checked={selected.has(row.id)} onChange={(event) => toggle(row.id, event.target.checked)} /> : row.prepared ? <a href="#emailversand" title="Bereits in einer Ableseliste">Liste {row.listId}</a> : "–"}</td>
              <td><Link href={`/meters/${row.meter}`}>{row.number}</Link> · {row.name}</td>
              <td>{row.location || "–"}</td>
              <td><span key={JSON.stringify([row.reader, row.email])}>{row.reader ? <><span translate="no">{row.reader}</span><small className="muted-block"><span translate="no">{row.email}</span>{!row.email && "E-Mail fehlt"}</small></> : "Nicht zugewiesen"}</span></td>
              <td><span className="status-pill" data-state={row.state}>{row.state}</span></td>
            </tr>)}</tbody>
          </table></div>}
      </form>
    </section>
    {children}
  </>;
}
