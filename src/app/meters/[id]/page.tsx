import Brand from "@/app/brand";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { canManageStaff, staffSession } from "@/lib/auth";
import { db } from "@/lib/database";
import { meterDetails } from "@/lib/meter-details";
import { readers } from "@/lib/readers";

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ saved?: string; error?: string }> };
const timestamp = (value: string) => new Date(value).toLocaleString("de-DE", { timeZone: "Europe/Berlin" });
const formatted = (value: string | null) => value?.replace(".", ",") ?? "–";

export default async function MeterPage({ params, searchParams }: Props) {
  const staff = await staffSession();
  if (!staff) redirect("/login");
  if (staff.must_change) redirect("/account");
  const admin = canManageStaff(staff);
  const id = Number((await params).id);
  if (!Number.isSafeInteger(id) || id < 1) notFound();
  const meter = meterDetails(id);
  if (!meter) notFound();
  const { saved, error } = await searchParams;
  const database = db();
  const imported = database.prepare("SELECT date,value,estimated FROM history WHERE meter_id=? ORDER BY date DESC")
    .all(id) as { date: string; value: string; estimated: number }[];
  const submissions = database.prepare(`
    SELECT q.id,q.submitted_at,q.value,q.problem,q.round_id,r.title
    FROM requests q JOIN rounds r ON q.round_id=r.id
    WHERE q.meter_id=? AND q.submitted_at IS NOT NULL AND q.round_id NOT IN (SELECT round_id FROM removed_rounds) ORDER BY q.submitted_at DESC
  `).all(id) as { id: number; submitted_at: string; value: string | null; problem: string | null; round_id: number; title: string }[];
  const changes = database.prepare(`
    SELECT c.changed_at,c.old_value,c.old_problem,c.new_value,c.reason,s.name AS actor
    FROM submission_changes c JOIN requests q ON q.id=c.request_id JOIN staff s ON s.id=c.staff_id WHERE q.meter_id=? AND q.round_id NOT IN (SELECT round_id FROM removed_rounds)
    UNION ALL
    SELECT c.changed_at,c.old_value,NULL,c.new_value,c.reason,NULL
    FROM corrections c JOIN requests q ON q.id=c.request_id WHERE q.meter_id=? AND q.round_id NOT IN (SELECT round_id FROM removed_rounds)
      AND NOT EXISTS (SELECT 1 FROM submission_changes e WHERE e.request_id=c.request_id AND e.changed_at=c.changed_at)
    ORDER BY changed_at DESC
  `).all(id,id) as { changed_at: string; old_value: string | null; old_problem: string | null; new_value: string | null; reason: string; actor: string | null }[];
  const assignment = database.prepare("SELECT reader_id FROM meter_readers WHERE meter_id=?").get(id);
  const fallback = database.prepare("SELECT r.name FROM property_readers p JOIN readers r ON r.id=p.reader_id WHERE p.property_number=?").get(meter.property_number);

  return <main className="staff-main account-admin">
    <Brand />
    <p><Link href="/dashboard#zaehlerbestand">← Zählerbestand</Link></p>
    <h1>{meter.number} · {meter.name}</h1>
    <p className="meta">{meter.property_name} · {meter.type} · {meter.unit_name || meter.unit_number || "Objektzähler"}</p>
    {saved && <p className="notice" role="status">Gespeichert.</p>}
    {error && <p className="notice" role="alert">{error}</p>}
    {admin && <>
      <section className="panel">
        <div className="bar"><h2>Zähler bearbeiten</h2><Link href={`/data?scope=meter&key=${id}`}>Zähler löschen</Link></div>
        <form action="/api/meter-edit" method="post">
          <input type="hidden" name="id" value={id} />
          <div className="meter-form-grid">
            <label>Zählernummer<input name="number" defaultValue={meter.number} maxLength={120} required /></label>
            <label>Zählertyp<input name="type" defaultValue={meter.type} maxLength={120} required /></label>
            <label>Name / Register<input name="name" defaultValue={meter.name} maxLength={255} required /></label>
            <label>Standort<input name="location" defaultValue={meter.location} maxLength={255} /></label>
            {!meter.register && <>
              <label>Gebäude<input name="building" defaultValue={meter.building} maxLength={255} /></label>
              <label>Verwaltungseinheit Nr.<input name="unitNumber" defaultValue={meter.unit_number} maxLength={120} required={Boolean(meter.unit_number)} /></label>
              <label>Verwaltungseinheit Bezeichnung<input name="unitName" defaultValue={meter.unit_name} maxLength={255} /></label>
            </>}
          </div>
          <button>Änderungen speichern</button>
        </form>
      </section>
      <section className="panel">
        <h2>Verantwortlich für die Ablesung</h2>
        <form className="bar" action="/api/reader-assign" method="post">
          <input type="hidden" name="id" value={id} />
          <label>Ablesekontakt<select name="reader" defaultValue={Number(assignment?.reader_id ?? 0)}>
            <option value="0">Objektstandard{fallback?.name ? ` · ${fallback.name}` : " · nicht zugewiesen"}</option>
            {readers().map((reader) => <option key={reader.id} value={reader.id}>{reader.name}</option>)}
          </select></label>
          <button>Zuordnung speichern</button>
        </form>
      </section>
    </>}
    <section className="panel">
      <h2>Importierte Ablesungen ({imported.length})</h2>
      {imported.length ? <div className="table"><table><thead><tr><th>Datum</th><th>Stand</th><th>Art</th></tr></thead>
        <tbody>{imported.map((entry) => <tr key={entry.date}><td>{entry.date.split("-").reverse().join(".")}</td><td>{formatted(entry.value)}</td><td>{entry.estimated ? "Geschätzt" : "Abgelesen"}</td></tr>)}</tbody>
      </table></div> : <p className="meta">Keine importierten Ablesungen.</p>}
    </section>
    <section className="panel">
      <h2>Meldungen aus Ableserunden</h2>
      {submissions.length ? <div className="table"><table><thead><tr><th>Eingang</th><th>Runde</th><th>Stand / Meldung</th></tr></thead>
        <tbody>{submissions.map((entry) => <tr key={entry.id}><td>{timestamp(entry.submitted_at)}</td>
          <td><Link href={`/dashboard?round=${entry.round_id}#rundendetails`}>{entry.title}</Link></td>
          <td>{entry.problem || formatted(entry.value)}</td></tr>)}</tbody>
      </table></div> : <p className="meta">Keine aktuellen Meldungen.</p>}
    </section>
    {changes.length > 0 && <section className="panel">
      <h2>Korrekturen und erneute Freigaben</h2>
      <div className="table"><table><thead><tr><th>Zeitpunkt</th><th>Vorher</th><th>Nachher</th><th>Bearbeitet von</th><th>Grund</th></tr></thead>
        <tbody>{changes.map((entry, index) => <tr key={index}><td>{timestamp(entry.changed_at)}</td><td>{entry.old_problem || formatted(entry.old_value)}</td>
          <td>{entry.new_value === null ? "Erneut geöffnet" : formatted(entry.new_value)}</td><td>{entry.actor ?? "–"}</td><td>{entry.reason}</td></tr>)}</tbody>
      </table></div>
    </section>}
  </main>;
}
