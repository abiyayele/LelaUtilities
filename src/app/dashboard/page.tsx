import Link from "next/link";
import { redirect } from "next/navigation";
import QRCode from "qrcode";
import { canManageStaff, readingOrigin, roleLabel, staffSession } from "@/lib/auth";
import { db } from "@/lib/database";
import { requests, status, today } from "@/lib/rounds";

type Round = { id: number; title: string; due: string; property_number: string };
type Property = { property_number: string; name: string; total: number };
type RoundSummary = Round & {
  property_name: string; total: number; completed: number; issues: number; open: number; overdue: number; revoked: number;
};
type RecentReading = {
  id: number; round_id: number; number: string; type: string; property_name: string;
  submitted_at: string; value: string | null; problem: string | null;
};
type Meter = {
  id: number; number: string; type: string; property_name: string; unit_name: string; location: string; register: string;
};
const formatCount = new Intl.NumberFormat("de-DE");
const formatTime = new Intl.DateTimeFormat("de-DE", {
  timeZone: "Europe/Berlin", dateStyle: "short", timeStyle: "short",
});
const dateLabel = (date: string) => date.split("-").reverse().join(".");

export default async function Dashboard({ searchParams }: {
  searchParams: Promise<{ round?: string; qr?: string; imported?: string; history?: string; property?: string; search?: string; state?: string; page?: string; meterAdded?: string; roundChange?: string }>;
}) {
  const staff = await staffSession();
  if (!staff) redirect("/login");
  if (staff.must_change) redirect("/account");
  const isAdmin = canManageStaff(staff);
  const query = await searchParams;
  const database = db();
  const properties = database.prepare(`
    SELECT property_number, MAX(property_name) AS name, COUNT(*) AS total
    FROM meters GROUP BY property_number ORDER BY name
  `).all() as Property[];
  const day = today();
  const rounds = database.prepare(`
    SELECT r.id,r.title,r.due,r.property_number,
           COALESCE((SELECT MAX(property_name) FROM meters WHERE property_number=r.property_number),r.property_number) AS property_name,
           COUNT(q.id) AS total,
           COUNT(CASE WHEN q.submitted_at IS NOT NULL AND q.problem IS NULL THEN 1 END) AS completed,
           COUNT(CASE WHEN q.problem IS NOT NULL THEN 1 END) AS issues,
           COUNT(CASE WHEN q.id IS NOT NULL AND q.submitted_at IS NULL AND q.revoked=0 AND r.due>=? THEN 1 END) AS open,
           COUNT(CASE WHEN q.id IS NOT NULL AND q.submitted_at IS NULL AND q.revoked=0 AND r.due<? THEN 1 END) AS overdue,
           COUNT(CASE WHEN q.submitted_at IS NULL AND q.revoked=1 THEN 1 END) AS revoked
    FROM rounds r LEFT JOIN requests q ON q.round_id=r.id
    WHERE r.id NOT IN (SELECT round_id FROM removed_rounds)
    GROUP BY r.id ORDER BY r.id DESC
  `).all(day, day) as RoundSummary[];
  const removedRounds = isAdmin ? database.prepare(`
    SELECT r.id,r.title,r.due,r.property_number,x.removed_at
    FROM removed_rounds x JOIN rounds r ON r.id=x.round_id ORDER BY x.removed_at DESC,r.id DESC
  `).all() as (Round & { removed_at: string })[] : [];
  const round = rounds.find((entry) => entry.id === Number(query.round));
  const rows = round ? requests(round.id) : [];
  const cards = query.qr && round ? await Promise.all(rows.filter((row) => status(row) === "Offen").map(async (row) => {
    const url = new URL(`/read/${row.token}`, readingOrigin()).href;
    return { row, url, svg: await QRCode.toString(url, { type: "svg", margin: 4, errorCorrectionLevel: "M" }) };
  })) : null;

  if (round && cards) return <main>
    <p className="brand">PIMO</p>
    <h1>{round.title}</h1>
    <p>Ablesefrist {round.due}</p>
    <p className="no-print"><Link href={`/dashboard?round=${round.id}`}>Zurück zur Ableserunde</Link> · Über das Browser-Menü drucken oder als PDF speichern.</p>
    {!cards.length && <p>Keine offenen Ableselinks vorhanden.</p>}
    <div className="qr-grid">
      {cards.map(({ row, url, svg }) => <article className="qr-card" key={row.id}>
        <strong>{row.type} · {row.number}</strong>
        {row.register && <div>{row.register}</div>}
        <p>{row.property_name}<br />{[row.building, row.unit_name || row.unit_number, row.location].filter(Boolean).join(" · ")}</p>
        <div role="img" aria-label="QR-Code zur Zählerablesung" dangerouslySetInnerHTML={{ __html: svg }} />
        <a href={url}>Zählerstand melden</a>
      </article>)}
    </div>
  </main>;

  const property = properties.find((item) => item.property_number === query.property);
  const search = (query.search ?? "").trim().slice(0, 100);
  const match = `%${search.replace(/[!%_]/g, "!$&")}%`;
  const meterFilter = `
    FROM meters WHERE (? = '' OR property_number = ?)
    AND (number LIKE ? ESCAPE '!' OR name LIKE ? ESCAPE '!' OR type LIKE ? ESCAPE '!'
         OR property_name LIKE ? ESCAPE '!' OR unit_name LIKE ? ESCAPE '!')
  `;
  const meterParams = [property?.property_number ?? "", property?.property_number ?? "", match, match, match, match, match];
  const { count: matches } = database.prepare(`SELECT COUNT(*) AS count ${meterFilter}`).get(...meterParams) as { count: number };
  const pageSize = 50;
  const lastPage = Math.max(1, Math.ceil(matches / pageSize));
  const requestedPage = Number(query.page);
  const page = Number.isSafeInteger(requestedPage) ? Math.min(lastPage, Math.max(1, requestedPage)) : 1;
  const pageHref = (target: number) => `/dashboard?${new URLSearchParams({
    property: property?.property_number ?? "", search, page: String(target),
  })}#zaehlerbestand`;
  const meters = database.prepare(`
    SELECT id, number, type, property_name, unit_name, location, register ${meterFilter}
    ORDER BY property_name, building, unit_number, number, id LIMIT ? OFFSET ?
  `).all(...meterParams, pageSize, (page - 1) * pageSize) as Meter[];
  const totalMeters = properties.reduce((sum, item) => sum + item.total, 0);
  const open = rounds.reduce((sum, item) => sum + item.open, 0);
  const overdue = rounds.reduce((sum, item) => sum + item.overdue, 0);
  const issues = rounds.reduce((sum, item) => sum + item.issues, 0);
  const latest = round ?? rounds.find((entry) => entry.due >= day && entry.open > 0) ?? rounds[0];
  const percent = latest?.total ? Math.round((100 * latest.completed) / latest.total) : 0;
  const recent = database.prepare(`
    SELECT q.id, q.round_id, q.submitted_at, q.value, q.problem, m.number, m.type, m.property_name
    FROM requests q JOIN meters m ON q.meter_id=m.id
    WHERE q.submitted_at IS NOT NULL AND q.round_id NOT IN (SELECT round_id FROM removed_rounds) ORDER BY q.submitted_at DESC, q.id DESC LIMIT 5
  `).all() as RecentReading[];
  const flagged = rounds.filter((entry) => entry.overdue || entry.issues || entry.revoked)
    .sort((a, b) => b.overdue - a.overdue || b.issues - a.issues).slice(0, 4);
  const completed = rounds.reduce((sum, item) => sum + item.completed, 0);
  const visibleRows = query.state ? rows.filter((row) => status(row) === query.state) : rows;

  return <div className="staff-shell">
    <aside className="sidebar">
      <Link href="/dashboard" className="staff-brand"><span>PIMO</span><small>Zählerablesung</small></Link>
      <nav aria-label="Hauptnavigation">
        <a href="/dashboard">Übersicht</a>
        <a href="#ableserunden">Ableserunden</a>
        <a href="#zaehlerbestand">Zählerbestand</a>
        {isAdmin && <><a href="#import">CSV-Import</a><Link href="/readers">Ablesekontakte</Link><Link href="/staff">Teamkonten</Link><Link href="/data">Datenverwaltung</Link></>}
        <Link href="/account">Mein Konto</Link>
      </nav>
      <div className="staff-identity">
        <strong>{staff.name}</strong><small>{roleLabel(staff.role)}</small>
        <form method="post" action="/api/logout"><button className="side-logout">Abmelden</button></form>
      </div>
    </aside>
    <main className="staff-main">
      <header className="staff-heading">
        <div><h1>Zählerübersicht</h1><p className="meta">Ablesefortschritt und Handlungsbedarf im gesamten Bestand</p></div>
        {(properties.length > 0 || isAdmin) && <a className="button" href={properties.length ? "#neue-runde" : "#import"}>
          {properties.length ? "+ Ableserunde erstellen" : "Zähler importieren"}
        </a>}
      </header>
      {query.imported && <p className="notice" role="status">{Number(query.imported)} Zähler verarbeitet · {Number(query.history)} historische Ablesungen ergänzt</p>}
      <dl className="metric-grid">
        {[
          { label: "Objekte", count: properties.length, hint: "Im Zählerbestand", tone: "blue" },
          { label: "Zähler im Bestand", count: totalMeters, hint: "Über alle Objekte", tone: "cyan" },
          { label: "Offene Ablesungen", count: open, hint: "Innerhalb der Frist", tone: "amber" },
          { label: "Abgelesen", count: completed, hint: "Über alle Runden", tone: "green" },
        ].map(({ label, count, hint, tone }) => <div key={label} className={`metric metric-${tone}`}>
          <dt>{label}</dt><dd>{formatCount.format(count)}</dd><small>{hint}</small>
        </div>)}
      </dl>
      <div className="overview-grid">
        <section className="round-spotlight" aria-labelledby="spotlight-title">
          <div className="spotlight-head">
            <div>
              <p className="spotlight-label">{round ? "Ausgewählte Runde" : "Ableserunde im Fokus"}</p>
              <h2 id="spotlight-title">{latest?.title ?? "Erste Ableserunde"}</h2>
              {latest ? <p>{latest.property_name} · Frist {dateLabel(latest.due)}</p> :
                <p>{properties.length ? "Wählen Sie ein Objekt und legen Sie die Ablesefrist fest." : isAdmin ? "Importieren Sie die Zählerliste, um eine Runde zu starten." : "Ein Administrator muss zunächst Zähler importieren."}</p>}
            </div>
            {latest && <div className="round-dial" style={{ backgroundImage: `conic-gradient(#67e6bb ${percent}%, #2b4770 0)` }}>
              <span>{percent}%</span>
            </div>}
          </div>
          {latest ? <>
            <div className="spotlight-stats">
              <div><strong>{latest.completed} / {latest.total}</strong><span>Abgelesen</span></div>
              <div><strong>{latest.open}</strong><span>Offen</span></div>
              <div><strong>{latest.overdue}</strong><span>Überfällig</span></div>
            </div>
            <Link className="spotlight-link" href={`/dashboard?round=${latest.id}#rundendetails`}>Ableserunde öffnen <span aria-hidden="true">→</span></Link>
          </> : (properties.length > 0 || isAdmin) && <a className="spotlight-link" href={properties.length ? "#neue-runde" : "#import"}>
            {properties.length ? "Runde erstellen" : "Zum CSV-Import"} <span aria-hidden="true">→</span>
          </a>}
        </section>
        <section className="panel attention-panel">
          <h2>Handlungsbedarf</h2>
          <div className="attention-metrics">
            <div><strong>{overdue}</strong><span>Überfällig</span></div>
            <div><strong>{issues}</strong><span>Nicht ablesbar</span></div>
          </div>
          {flagged.length ? <ul className="activity-list">
            {flagged.map((entry) => <li key={entry.id}>
              <Link href={`/dashboard?round=${entry.id}#rundendetails`}>{entry.title}</Link>
              <small>{[entry.overdue && `${entry.overdue} überfällig`, entry.issues && `${entry.issues} nicht ablesbar`, entry.revoked && `${entry.revoked} gesperrt`].filter(Boolean).join(" · ")}</small>
            </li>)}
          </ul> : <p className="meta">Keine offenen Hinweise.</p>}
        </section>
      </div>
      <div className="overview-grid activity-grid">
        <section className="panel activity-panel">
          <h2>Letzte Meldungen</h2>
          {recent.length ? <ul className="activity-list">
            {recent.map((item) => <li key={item.id}>
              <div className="activity-row">
                <Link href={`/dashboard?round=${item.round_id}#rundendetails`}>{item.type} · {item.number}</Link>
                <span className="status-pill" data-state={item.problem ? "Nicht ablesbar" : "Erledigt"}>
                  {item.problem ? "Nicht ablesbar" : item.value?.replace(".", ",") ?? "Erledigt"}
                </span>
              </div>
              <small>{item.property_name} · {formatTime.format(new Date(item.submitted_at))}</small>
            </li>)}
          </ul> : <p className="meta">Hier erscheinen eingegangene Zählerstände und Meldungen.</p>}
        </section>
        <section className="panel activity-panel">
          <h2>Schnellzugriff</h2>
          <div className="quick-links">
            <a href="#zaehlerbestand">Zähler suchen <span aria-hidden="true">→</span></a>
            {isAdmin && <a href="#import">CSV importieren <span aria-hidden="true">→</span></a>}
            {latest && <>
              <Link href={`/dashboard?round=${latest.id}&qr=1`}>QR-Bogen öffnen <span aria-hidden="true">→</span></Link>
              <a href={`/api/export?round=${latest.id}`}>Rundenergebnisse exportieren <span aria-hidden="true">↓</span></a>
            </>}
          </div>
        </section>
      </div>
      <section id="ableserunden" className="panel">
        <h2>Ableserunden</h2>
        {(query.roundChange === "removed" || query.roundChange === "restored") && <p className="notice" role="status">
          {query.roundChange === "removed" ? "Ableserunde entfernt." : "Ableserunde wiederhergestellt."}
        </p>}
        {rounds.length ? <div className="table"><table>
          <thead><tr><th>Runde / Objekt</th><th>Frist</th><th>Fortschritt</th><th>Offen</th><th>Überfällig</th>{isAdmin && <th>Aktionen</th>}</tr></thead>
          <tbody>{rounds.map((entry) => <tr key={entry.id}>
            <td><Link href={`/dashboard?round=${entry.id}#rundendetails`} aria-current={round?.id === entry.id ? "true" : undefined}>{entry.title}</Link><br /><small>{entry.property_name}</small></td>
            <td>{dateLabel(entry.due)}</td>
            <td><div className="progress-cell"><progress value={entry.completed} max={entry.total || 1} aria-label="Abgelesene Zähler" />
              <span>{entry.completed} / {entry.total}</span></div>
              {entry.issues > 0 && <small>{entry.issues} nicht ablesbar</small>}
              {entry.revoked > 0 && <small className="muted-block">{entry.revoked} gesperrt</small>}
            </td>
            <td>{entry.open}</td><td>{entry.overdue}</td>
            {isAdmin && <td><details>
              <summary>Entfernen</summary>
              <form className="account-operation" action="/api/round-remove" method="post">
                <input type="hidden" name="round" value={entry.id} />
                <label><span><input type="checkbox" name="confirm" required /> Runde und Ableselinks ausblenden</span></label>
                <button className="secondary">Runde entfernen</button>
              </form>
            </details></td>}
          </tr>)}</tbody>
        </table></div> : <p className="meta">Noch keine Ableserunden.</p>}
        {isAdmin && removedRounds.length > 0 && <details>
          <summary>Entfernte Runden ({removedRounds.length})</summary>
          {removedRounds.map((entry) => <form key={entry.id} className="bar account-operation" action="/api/round-restore" method="post">
            <input type="hidden" name="round" value={entry.id} />
            <span>{entry.title} · {entry.property_number} · entfernt am {formatTime.format(new Date(entry.removed_at))}</span>
            <button className="secondary">Wiederherstellen</button>
            <Link href={`/data?scope=round&key=${entry.id}`}>Endgültig löschen</Link>
          </form>)}
          <p className="meta">Beim Wiederherstellen gelten die ursprünglichen Ablesefristen und Links.</p>
        </details>}
      </section>
    {round && <section id="rundendetails" className="panel">
      <div className="bar">
        <h2>{round.title}</h2>
        <div className="bar">
          <Link className="button" href={`/rounds/${round.id}/delivery`}>Versand vorbereiten</Link>
          <Link className="button" href={`/dashboard?round=${round.id}&qr=1`}>QR-Codes drucken</Link>
          <a className="button" href={`/api/export?round=${round.id}`}>CSV herunterladen</a>
        </div>
      </div>
      <p className="meta">{round.property_name} · Frist {dateLabel(round.due)} · {round.completed} von {round.total} abgelesen</p>
      <form className="filter-bar" action="/dashboard#rundendetails" method="get">
        <input type="hidden" name="round" value={round.id} />
        <label>Status<select name="state" defaultValue={query.state ?? ""}>
          <option value="">Alle</option>
          {["Offen", "Erledigt", "Überfällig", "Nicht ablesbar", "Gesperrt"].map((item) => <option key={item}>{item}</option>)}
        </select></label>
        <button className="secondary">Filtern</button>
      </form>
      <div className="table"><table>
        <thead><tr><th>Zähler</th><th>Einheit</th><th>Status</th><th>Stand</th><th>Aktionen</th></tr></thead>
        <tbody>{visibleRows.map((row) => {
          const state = status(row);
          return <tr key={row.id}>
            <td>{row.type}<br /><Link href={`/meters/${row.meter_id}`}>{row.number}</Link>{row.register && <small className="muted-block">{row.register}</small>}</td>
            <td>{row.unit_name || row.unit_number || (row.register ? "Objektzähler" : "–")}</td>
            <td><span className="status-pill" data-state={state}>{state}</span>{row.problem && <small className="muted-block">{row.problem}</small>}</td>
            <td>{row.value ?? "–"}{row.previous !== null && <><br /><small>Historisch {row.previous}{row.value !== null && Number(row.value) < Number(row.previous) ? " · Stand gesunken" : ""}</small></>}</td>
            <td>
              {state === "Offen" && <a href={`/read/${row.token}`}>Ableselink</a>}
              {!row.submitted_at && row.due >= today() && <details>
                <summary>Link verwalten</summary>
                <form action={row.revoked ? "/api/reissue" : "/api/revoke"} method="post">
                  <input type="hidden" name="id" value={row.id} /><input type="hidden" name="round" value={round.id} />
                  <button>{row.revoked ? "Neuen Link erstellen" : "Link sperren"}</button>
                </form>
              </details>}
              {isAdmin && row.submitted_at && <details>
                <summary>Stand korrigieren</summary>
                <form action="/api/correct" method="post">
                  <input type="hidden" name="id" value={row.id} /><input type="hidden" name="round" value={round.id} />
                  <label>Neuer Stand<input name="value" defaultValue={row.value ?? ""} inputMode="decimal" required /></label>
                  <label>Grund<input name="reason" maxLength={300} required /></label>
                  <button>Korrektur speichern</button>
                </form>
                {!row.revoked && row.due >= day && <form className="account-operation" action="/api/reopen" method="post">
                  <input type="hidden" name="id" value={row.id} /><input type="hidden" name="round" value={round.id} />
                  <label>Grund für erneute Ablesung<input name="reason" maxLength={300} required /></label>
                  <button className="secondary">Meldung zurücksetzen</button>
                </form>}
              </details>}
            </td>
          </tr>;
        })}</tbody>
      </table></div>
      {!visibleRows.length && <p className="meta">Keine Ablesungen mit diesem Status.</p>}
    </section>}
    <section id="zaehlerbestand" className="panel">
      <div className="bar meter-inventory-heading">
        <h2>Zählerbestand</h2>
        {isAdmin && <Link className="button" href={property ? `/meters/new?${new URLSearchParams({ property: property.property_number })}` : "/meters/new"}>
          + Zähler hinzufügen
        </Link>}
        {isAdmin && property && <Link href={`/data?${new URLSearchParams({ scope: "property", key: property.property_number })}`}>Objektbestand löschen</Link>}
      </div>
      {query.meterAdded === "1" && <p className="notice" role="status">Zähler gespeichert.</p>}
      <form className="filter-bar" action="/dashboard#zaehlerbestand" method="get">
        <label>Objekt<select name="property" defaultValue={property?.property_number ?? ""}>
          <option value="">Alle Objekte</option>
          {properties.map((item) => <option key={item.property_number} value={item.property_number}>{item.name}</option>)}
        </select></label>
        <label>Zähler suchen<input name="search" defaultValue={search} maxLength={100} placeholder="Nummer, Art oder Einheit" /></label>
        <button className="secondary">Anzeigen</button>
      </form>
      {meters.length > 0 ? <>
        <p className="meta">{(page - 1) * pageSize + 1}–{Math.min(page * pageSize, matches)} von {matches} Zählern</p>
        <div className="table"><table>
          <thead><tr><th>Zählernummer</th><th>Art</th><th>Objekt</th><th>Einheit / Ort</th></tr></thead>
          <tbody>{meters.map((meter) => <tr key={meter.id}><td><Link href={`/meters/${meter.id}`}>{meter.number}</Link>{meter.register && <small className="muted-block">{meter.register}</small>}</td><td>{meter.type}</td>
            <td>{meter.property_name}</td><td>{[meter.unit_name || (meter.register ? "Objektzähler" : ""), meter.location].filter(Boolean).join(" · ") || "–"}</td></tr>)}</tbody>
        </table></div>
        {lastPage > 1 && <nav aria-label="Seiten im Zählerbestand" className="inventory-pages">
          {page > 1 && <Link href={pageHref(page - 1)}>Zurück</Link>}
          <span>Seite {page} von {lastPage}</span>
          {page < lastPage && <Link href={pageHref(page + 1)}>Weiter</Link>}
        </nav>}
      </> : <p className="meta">Keine Zähler gefunden.</p>}
    </section>
    <div className="setup-grid">
      {properties.length > 0 && <section id="neue-runde" className="panel">
        <h2>Ableserunde erstellen</h2>
        <form action="/api/round" method="post">
          <label>Objekt<select name="property">
            {properties.map((item) => <option key={item.property_number} value={item.property_number}>{item.name} · {item.total} Zähler</option>)}
          </select></label>
          <label>Titel<input name="title" placeholder="Jahresablesung" maxLength={120} required /></label>
          <label>Ablesefrist<input type="date" name="due" min={day} required /></label>
          <button>Runde erstellen</button>
        </form>
      </section>}
      {isAdmin && <section id="import" className="panel">
        <h2>Zähler importieren</h2>
        <p className="meta">VE-Zähler- oder Objektzähler-Export (CSV), bis 10 MB.</p>
        <form action="/api/import" method="post" encType="multipart/form-data">
          <label>CSV-Datei<input type="file" name="file" accept=".csv,text/csv" required /></label>
          <button>Importieren</button>
        </form>
      </section>}
    </div>
    </main>
  </div>;
}
