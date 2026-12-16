import Brand from "@/app/brand";
import { cookies } from "next/headers";
import { readingDate, readingLabel, uiLanguage, uiLanguageCookie, uiText } from "@/lib/ui-language";
import Link from "next/link";
import { redirect } from "next/navigation";
import QRCode from "qrcode";
import { canManageStaff, readingOrigin, roleLabel, staffSession } from "@/lib/auth";
import { db } from "@/lib/database";
import { deliveryRows, readers } from "@/lib/readers";
import { requests, status, today } from "@/lib/rounds";
import RoundForm from "./round-form";
import RemovedRounds from "./removed-rounds";
import Sidebar from "./sidebar";

type Round = { id: number; title: string; due: string; property_number: string };
type Property = { property_number: string; name: string; total: number; reader_id: number | null };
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

export default async function Dashboard({ searchParams }: {
  searchParams: Promise<{ round?: string; qr?: string; imported?: string; history?: string; property?: string; search?: string; state?: string; page?: string; pageSize?: string; meterAdded?: string; roundChange?: string; roundDeleteError?: string }>;
}) {
  const staff = await staffSession();
  if (!staff) redirect("/login");
  if (staff.must_change) redirect("/account");
  const isAdmin = canManageStaff(staff);
  const preferences = await cookies();
  const language = uiLanguage(preferences.get(uiLanguageCookie)?.value);
  const t = uiText(language);
  const locale = t("de-DE", "en-GB");
  const formatCount = new Intl.NumberFormat(locale);
  const formatTime = new Intl.DateTimeFormat(locale, { timeZone: "Europe/Berlin", dateStyle: "short", timeStyle: "short" });
  const dateLabel = (date: string) => readingDate(date, language);
  const query = await searchParams;
  const database = db();
  const properties = database.prepare(`
    SELECT m.property_number, MAX(m.property_name) AS name, COUNT(*) AS total, p.reader_id
    FROM meters m LEFT JOIN property_readers p ON p.property_number=m.property_number
    GROUP BY m.property_number,p.reader_id ORDER BY name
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
    const url = new URL(`/read/${row.token}${language === "en" ? "?lang=en" : ""}`, readingOrigin()).href;
    return { row, url, svg: await QRCode.toString(url, { type: "svg", margin: 4, errorCorrectionLevel: "M" }) };
  })) : null;

  if (round && cards) return <main className="staff-main account-admin qr-sheet" lang={language}>
    <Brand />
    <h1>{round.title}</h1>
    <p>{t("Ablesefrist", "Deadline")} {dateLabel(round.due)}</p>
    <p className="no-print"><Link href={`/dashboard?round=${round.id}`}>{t("Zurück zur Ableserunde", "Back to reading round")}</Link> · {t("Über das Browser-Menü drucken oder als PDF speichern.", "Print or save as PDF from your browser.")}</p>
    {!cards.length && <p>{round.due < day
      ? t("Die Ablesefrist ist abgelaufen. Die Ableselinks sind geschlossen.", "The deadline has passed. Reading links are closed.")
      : t("Für diese Runde sind keine Zähler mit offenem Ableselink vorhanden. Prüfen Sie den Status in der Ableserunde.", "This round has no meters with an open reading link. Check the meter statuses in the reading round.")}</p>}
    <p className="no-print"><Link href={`/rounds/${round.id}/delivery`}>{t("Ableselisten und QR-Codes für Kontakte", "Reading lists and QR codes for contacts")}</Link></p>
    <div className="qr-grid">
      {cards.map(({ row, url, svg }) => <article className="qr-card" key={row.id}>
        <strong>{row.type} · {row.number}</strong>
        {row.register && <div>{row.register}</div>}
        <p>{row.property_name}<br />{[row.building, row.unit_name || row.unit_number, row.location].filter(Boolean).join(" · ")}</p>
        <div role="img" aria-label={t("QR-Code zur Zählerablesung", "Meter reading QR code")} dangerouslySetInnerHTML={{ __html: svg }} />
        <a href={url}>{t("Zählerstand melden", "Submit reading")}</a>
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
  const pageSize = query.pageSize === "25" ? 25 : 10;
  const lastPage = Math.max(1, Math.ceil(matches / pageSize));
  const requestedPage = Number(query.page);
  const page = Number.isSafeInteger(requestedPage) ? Math.min(lastPage, Math.max(1, requestedPage)) : 1;
  const pageHref = (target: number) => `/dashboard?${new URLSearchParams({
    property: property?.property_number ?? "", search, page: String(target), pageSize: String(pageSize),
  })}#zaehlerbestand`;
  const meters = database.prepare(`
    SELECT id, number, type, property_name, unit_name, location, register ${meterFilter}
    ORDER BY property_name, building, unit_number, number, id LIMIT ? OFFSET ?
  `).all(...meterParams, pageSize, (page - 1) * pageSize) as Meter[];
  const totalMeters = properties.reduce((sum, item) => sum + item.total, 0);
  const open = rounds.reduce((sum, item) => sum + item.open, 0);
  const overdue = rounds.reduce((sum, item) => sum + item.overdue, 0);
  const issues = rounds.reduce((sum, item) => sum + item.issues, 0);
  const activeRounds = rounds.filter((entry) => entry.open > 0 || entry.overdue > 0)
    .sort((a, b) => Number(b.overdue > 0) - Number(a.overdue > 0) || a.due.localeCompare(b.due) || b.id - a.id);
  const recent = database.prepare(`
    SELECT q.id, q.round_id, q.submitted_at, q.value, q.problem, m.number, m.type, m.property_name
    FROM requests q JOIN meters m ON q.meter_id=m.id
    WHERE q.submitted_at IS NOT NULL AND q.round_id NOT IN (SELECT round_id FROM removed_rounds) ORDER BY q.submitted_at DESC, q.id DESC LIMIT 5
  `).all() as RecentReading[];
  const flagged = rounds.filter((entry) => entry.overdue || entry.issues || entry.revoked)
    .sort((a, b) => b.overdue - a.overdue || b.issues - a.issues);
  const completed = rounds.reduce((sum, item) => sum + item.completed, 0);
  const visibleRows = query.state ? rows.filter((row) => status(row) === query.state) : rows;
  const roundReaders = new Map((round ? deliveryRows(round.id) : []).map((row) => [row.id, row]));

  const selectedSection = round ? "rounds" : query.property || query.search || query.page || query.pageSize ? "meters" : "overview";

  return <div className="staff-shell" lang={language}>
    <Sidebar
      language={language} isAdmin={isAdmin} name={staff.name} selectedSection={selectedSection}
      role={language === "en" ? (isAdmin ? "Administrator" : "Employee") : roleLabel(staff.role)}
      initiallyCollapsed={preferences.get("pimo_sidebar")?.value !== "expanded"}
    />
    <main className="staff-main">
      <header className="staff-header">
        <Link href="/dashboard" className="staff-brand" aria-label={t("Petersen Immobilien Management – Zählerübersicht", "Petersen Immobilien Management – Meter overview")}>
          <Brand decorative />
        </Link>
        <div className="bar staff-heading-actions">
          <form action="/api/ui-language" method="post">
            <input type="hidden" name="language" value={t("en", "de")} />
            {round && <input type="hidden" name="round" value={round.id} />}
            <button className="secondary" lang={t("en", "de")}>{t("English", "Deutsch")}</button>
          </form>
          {(properties.length > 0 || isAdmin) && <a className="button" href={properties.length ? "#neue-runde" : "#import"}>
            {properties.length ? t("+ Ableserunde erstellen", "+ Create reading round") : t("Zähler importieren", "Import meters")}
          </a>}
        </div>
      </header>
      <h1 className="staff-heading">{t("Zählerübersicht", "Meter overview")}</h1>
      {query.imported && <p className="notice" role="status">{Number(query.imported)} {t("Zähler verarbeitet", "meters processed")} · {Number(query.history)} {t("historische Ablesungen ergänzt", "historical readings added")}</p>}
      <dl className="metric-grid">
        {[
          [t("Objekte", "Properties"), properties.length],
          [t("Zähler im Bestand", "Meter registers"), totalMeters],
          [t("Offene Ablesungen", "Open readings"), open],
          [t("Abgelesen", "Submitted readings"), completed],
        ].map(([label, count]) => <div key={label} className="metric">
          <dt>{label}</dt><dd>{formatCount.format(Number(count))}</dd>
        </div>)}
      </dl>
      <div className="overview-grid">
        <section className="round-spotlight" aria-labelledby="spotlight-title">
          <div className="spotlight-header">
            <h2 id="spotlight-title">{t("Laufende Ableserunden", "Active reading rounds")}</h2>
            {rounds.length > 0 && <a className="spotlight-secondary" href="#ableserunden">{t("Alle Runden", "View all rounds")}</a>}
          </div>
          {activeRounds.length > 0 ? <ul className="spotlight-rounds" tabIndex={activeRounds.length > 3 ? 0 : undefined} aria-labelledby="spotlight-title">
            {activeRounds.map((entry) => <li key={entry.id}>
              <div className="spotlight-round-heading">
                <div>
                  <Link href={`/dashboard?round=${entry.id}#rundendetails`} aria-current={round?.id === entry.id ? "true" : undefined} title={entry.property_name}>{entry.property_name}</Link>
                  <p className="spotlight-subtitle" title={entry.title}><span>{entry.title}</span><time dateTime={entry.due}>{t("Frist", "Due")} {dateLabel(entry.due)}</time></p>
                </div>
                <span className="spotlight-status" data-overdue={entry.overdue > 0}>
                  {formatCount.format(entry.overdue || entry.open)} {entry.overdue ? t("überfällig", "overdue") : t("offen", "open")}
                </span>
              </div>
              <div className="spotlight-progress">
                <progress value={entry.completed} max={entry.total || 1} aria-label={`${entry.title} · ${t("Abgelesene Zähler", "Meters read")}`} />
                <span>{formatCount.format(entry.completed)} {t("von", "of")} {formatCount.format(entry.total)} {t("abgelesen", "read")}</span>
              </div>
            </li>)}
          </ul> : <p className="spotlight-subtitle">{t("Keine Runden mit offenen oder überfälligen Ablesungen.", "No rounds with open or overdue readings.")}</p>}
        </section>
        <section className="panel attention-panel">
          <h2>{t("Handlungsbedarf", "Needs attention")}</h2>
          <div className="attention-metrics">
            <div data-active={overdue > 0}><strong>{formatCount.format(overdue)}</strong><span>{t("Überfällig", "Overdue")}</span></div>
            <div data-active={issues > 0}><strong>{formatCount.format(issues)}</strong><span>{t("Nicht ablesbar", "Unreadable")}</span></div>
          </div>
          {flagged.length ? <ul className="activity-list attention-list" tabIndex={0} aria-label={t("Ableserunden mit Handlungsbedarf", "Reading rounds that need attention")}>
            {flagged.map((entry) => <li key={entry.id}>
              <Link href={`/dashboard?round=${entry.id}#rundendetails`}>{entry.title}</Link>
              <small>{[entry.overdue && `${entry.overdue} ${t("überfällig", "overdue")}`, entry.issues && `${entry.issues} ${t("nicht ablesbar", "unreadable")}`, entry.revoked && `${entry.revoked} ${t("gesperrt", "links disabled")}`].filter(Boolean).join(" · ")}</small>
            </li>)}
          </ul> : <p className="attention-clear">{t("Keine überfälligen oder nicht ablesbaren Zähler.", "No overdue or unreadable meters.")}</p>}
        </section>
      </div>
      <section className="panel recent-panel">
        <h2>{t("Letzte Meldungen", "Recent submissions")}</h2>
        {recent.length ? <ul className="activity-list">
          {recent.map((item) => <li key={item.id}>
            <div className="activity-row">
              <Link href={`/dashboard?round=${item.round_id}#rundendetails`}>{item.type} · {item.number}</Link>
              <span className="status-pill" data-state={item.problem ? "Nicht ablesbar" : "Erledigt"}>
                {item.problem ? t("Nicht ablesbar", "Could not read") : (language === "de" ? item.value?.replace(".", ",") : item.value) ?? t("Erledigt", "Submitted")}
              </span>
            </div>
            <small>{item.property_name} · {formatTime.format(new Date(item.submitted_at))}</small>
          </li>)}
        </ul> : <p className="meta">{t("Noch keine Meldungen.", "No submissions yet.")}</p>}
      </section>
      <section id="ableserunden" className="panel">
        <h2>{t("Ableserunden", "Reading rounds")}</h2>
        {(query.roundChange === "removed" || query.roundChange === "restored") && <p className="notice" role="status">
          {query.roundChange === "removed" ? t("Ableserunde entfernt.", "Reading round removed.") : t("Ableserunde wiederhergestellt.", "Reading round restored.")}
        </p>}
        {isAdmin && query.roundChange === "deleted" && <p className="notice" role="status">
          {t("Ausgewählte Ableserunden endgültig gelöscht.", "Selected reading rounds permanently deleted.")}
        </p>}
        {isAdmin && query.roundDeleteError && <p className="notice" role="alert">
          {query.roundDeleteError === "confirmation" ? t("Bitte geben Sie LÖSCHEN zur Bestätigung ein.", "Type DELETE to confirm.") :
            query.roundDeleteError === "selection" ? t("Die Auswahl ist leer oder hat sich geändert. Bitte wählen Sie die Runden erneut aus.", "The selection is empty or has changed. Select the rounds again.") :
              t("Löschen oder Sicherung fehlgeschlagen.", "Deletion or backup failed.")}
        </p>}
        {rounds.length ? <div className="table"><table>
          <thead><tr><th>{t("Runde / Objekt", "Round / Property")}</th><th>{t("Frist", "Deadline")}</th><th>{t("Fortschritt", "Progress")}</th><th>{t("Offen", "Open")}</th><th>{t("Überfällig", "Overdue")}</th>{isAdmin && <th>{t("Aktionen", "Actions")}</th>}</tr></thead>
          <tbody>{rounds.map((entry) => <tr key={entry.id}>
            <td><Link href={`/dashboard?round=${entry.id}#rundendetails`} aria-current={round?.id === entry.id ? "true" : undefined}>{entry.title}</Link><br /><small>{entry.property_name}</small></td>
            <td>{dateLabel(entry.due)}</td>
            <td><div className="progress-cell"><progress value={entry.completed} max={entry.total || 1} aria-label={t("Abgelesene Zähler", "Meters read")} />
              <span>{entry.completed} / {entry.total}</span></div>
              {entry.issues > 0 && <small>{entry.issues} {t("nicht ablesbar", "unreadable")}</small>}
              {entry.revoked > 0 && <small className="muted-block">{entry.revoked} {t("gesperrt", "links disabled")}</small>}
            </td>
            <td>{entry.open}</td><td>{entry.overdue}</td>
            {isAdmin && <td><details>
              <summary>{t("Entfernen", "Remove")}</summary>
              <form className="account-operation" action="/api/round-remove" method="post">
                <input type="hidden" name="round" value={entry.id} />
                <label><span><input type="checkbox" name="confirm" required /> {t("Runde und Ableselinks ausblenden", "Hide the round and disable its reading links")}</span></label>
                <button className="secondary">{t("Runde entfernen", "Remove round")}</button>
              </form>
            </details></td>}
          </tr>)}</tbody>
        </table></div> : <p className="meta">{t("Noch keine Ableserunden.", "No reading rounds yet.")}</p>}
        {isAdmin && removedRounds.length > 0 && <details open={query.roundChange === "deleted" || Boolean(query.roundDeleteError) || undefined}>
          <summary>{t("Entfernte Runden", "Removed rounds")} ({removedRounds.length})</summary>
          <RemovedRounds language={language} rounds={removedRounds.map((entry) => ({
            id: entry.id, title: entry.title, property: entry.property_number,
            removedAt: formatTime.format(new Date(entry.removed_at)), selection: `${entry.id}:${entry.removed_at}`,
          }))} />
          <p className="meta">{t("Beim Wiederherstellen gelten die ursprünglichen Ablesefristen und Links.", "Restored rounds use their original deadlines and links.")}</p>
        </details>}
      </section>
    {round && <section id="rundendetails" className="panel">
      <div className="bar">
        <h2>{round.title}</h2>
        <div className="bar">
          <Link className="button" href={`/rounds/${round.id}/delivery`}>{t("Versand vorbereiten", "Prepare delivery")}</Link>
          <Link className="button" href={`/dashboard?round=${round.id}&qr=1`}>{t("QR-Codes drucken", "Print QR codes")}</Link>
          <a className="button" href={`/api/export?round=${round.id}`}>{t("CSV herunterladen", "Download CSV")}</a>
        </div>
      </div>
      <p className="meta">{round.property_name} · {t("Frist", "Due")} {dateLabel(round.due)} · {round.completed} {t("von", "of")} {round.total} {t("abgelesen", "readings received")}</p>
      <form className="filter-bar" action="/dashboard#rundendetails" method="get">
        <input type="hidden" name="round" value={round.id} />
        <label>{t("Status", "Status")}<select name="state" defaultValue={query.state ?? ""}>
          <option value="">{t("Alle", "All")}</option>
          {["Offen", "Erledigt", "Überfällig", "Nicht ablesbar", "Gesperrt"].map((item) => <option key={item} value={item}>{readingLabel(item, language)}</option>)}
        </select></label>
        <button className="secondary">{t("Filtern", "Filter")}</button>
      </form>
      <div className="table"><table>
        <thead><tr><th>{t("Zähler", "Meter")}</th><th>{t("Einheit", "Unit")}</th><th>{t("Ablesekontakt", "Reader")}</th><th>Status</th><th>{t("Stand", "Reading")}</th><th>{t("Aktionen", "Actions")}</th></tr></thead>
        <tbody>{visibleRows.map((row) => {
          const state = status(row);
          const reader = roundReaders.get(row.id);
          return <tr key={row.id}>
            <td>{row.type}<br /><Link href={`/meters/${row.meter_id}`}>{row.number}</Link>{row.register && <small className="muted-block">{row.register}</small>}</td>
            <td>{row.unit_name || row.unit_number || (row.register ? t("Objektzähler", "Property meter") : "–")}</td>
            <td>{reader?.reader_name ?? t("Nicht zugewiesen", "Unassigned")}{reader?.reader_email && <small className="muted-block">{reader.reader_email}</small>}</td>
            <td><span className="status-pill" data-state={state}>{readingLabel(state, language)}</span>{row.problem && <small className="muted-block">{readingLabel(row.problem, language)}</small>}</td>
            <td>{row.value ?? "–"}{row.reading_date && <small className="muted-block">{dateLabel(row.reading_date)}</small>}{row.previous !== null && <small className="muted-block">{t("Historisch", "Previous")} {row.previous}{row.value !== null && Number(row.value) < Number(row.previous) ? t(" · Stand gesunken", " · Reading decreased") : ""}</small>}</td>
            <td>
              {state === "Offen" && <a href={`/read/${row.token}?lang=${language}`}>{t("Ableselink", "Reading link")}</a>}
              {!row.submitted_at && row.due >= today() && <details>
                <summary>{t("Link verwalten", "Manage link")}</summary>
                <form action={row.revoked ? "/api/reissue" : "/api/revoke"} method="post">
                  <input type="hidden" name="id" value={row.id} /><input type="hidden" name="round" value={round.id} />
                  <button>{row.revoked ? t("Neuen Link erstellen", "Create new link") : t("Link sperren", "Disable link")}</button>
                </form>
              </details>}
              {isAdmin && row.submitted_at && <details>
                <summary>{t("Stand korrigieren", "Correct reading")}</summary>
                <form action="/api/correct" method="post">
                  <input type="hidden" name="id" value={row.id} /><input type="hidden" name="round" value={round.id} />
                  <label>{t("Neuer Stand", "New reading")}<input name="value" defaultValue={row.value ?? ""} inputMode="decimal" required /></label>
                  <label>{t("Grund", "Reason")}<input name="reason" maxLength={300} required /></label>
                  <button>{t("Korrektur speichern", "Save correction")}</button>
                </form>
                {!row.revoked && row.due >= day && <form className="account-operation" action="/api/reopen" method="post">
                  <input type="hidden" name="id" value={row.id} /><input type="hidden" name="round" value={round.id} />
                  <label>{t("Grund für erneute Ablesung", "Reason for reopening")}<input name="reason" maxLength={300} required /></label>
                  <button className="secondary">{t("Meldung zurücksetzen", "Reopen request")}</button>
                </form>}
              </details>}
            </td>
          </tr>;
        })}</tbody>
      </table></div>
      {!visibleRows.length && <p className="meta">{t("Keine Ablesungen mit diesem Status.", "No readings match this status.")}</p>}
    </section>}
    <section id="zaehlerbestand" className="panel">
      <div className="bar meter-inventory-heading">
        <h2>{t("Zählerbestand", "Meter inventory")}</h2>
        {isAdmin && <Link className="button" href={property ? `/meters/new?${new URLSearchParams({ property: property.property_number })}` : "/meters/new"}>
          {t("+ Zähler hinzufügen", "+ Add meter")}
        </Link>}
        {isAdmin && property && <Link href={`/data?${new URLSearchParams({ scope: "property", key: property.property_number })}`}>{t("Objektbestand löschen", "Clear property inventory")}</Link>}
      </div>
      {query.meterAdded === "1" && <p className="notice" role="status">{t("Zähler gespeichert.", "Meter saved.")}</p>}
      <form className="filter-bar" action="/dashboard#zaehlerbestand" method="get">
        <label>{t("Objekt", "Property")}<select name="property" defaultValue={property?.property_number ?? ""}>
          <option value="">{t("Alle Objekte", "All properties")}</option>
          {properties.map((item) => <option key={item.property_number} value={item.property_number}>{item.name}</option>)}
        </select></label>
        <label>{t("Zähler suchen", "Search meters")}<input name="search" defaultValue={search} maxLength={100} placeholder={t("Nummer, Art oder Einheit", "Number, type or unit")} /></label>
        <label>{t("Zeilen pro Seite", "Rows per page")}<select name="pageSize" defaultValue={pageSize}>
          <option value="10">10</option><option value="25">25</option>
        </select></label>
        <button className="secondary">{t("Anzeigen", "Show results")}</button>
      </form>
      {meters.length > 0 ? <>
        <div className="table"><table>
          <thead><tr><th>{t("Zählernummer", "Meter number")}</th><th>{t("Art", "Type")}</th><th>{t("Objekt", "Property")}</th><th>{t("Einheit / Ort", "Unit / Location")}</th></tr></thead>
          <tbody>{meters.map((meter) => <tr key={meter.id}><td><Link href={`/meters/${meter.id}`}>{meter.number}</Link>{meter.register && <small className="muted-block">{meter.register}</small>}</td><td>{meter.type}</td>
            <td>{meter.property_name}</td><td>{[meter.unit_name || (meter.register ? t("Objektzähler", "Property meter") : ""), meter.location].filter(Boolean).join(" · ") || "–"}</td></tr>)}</tbody>
        </table></div>
        <div className="inventory-pages">
          <span>{formatCount.format((page - 1) * pageSize + 1)}–{formatCount.format(Math.min(page * pageSize, matches))} {t("von", "of")} {formatCount.format(matches)} {t("Zählern", "meters")}</span>
          {lastPage > 1 && <nav aria-label={t("Seiten im Zählerbestand", "Meter inventory pages")}>
            {page > 1 && <Link href={pageHref(page - 1)}>{t("Zurück", "Previous")}</Link>}
            <span>{t("Seite", "Page")} {page} {t("von", "of")} {lastPage}</span>
            {page < lastPage && <Link href={pageHref(page + 1)}>{t("Weiter", "Next")}</Link>}
          </nav>}
        </div>
      </> : <p className="meta">{t("Keine Zähler gefunden.", "No meters found.")}</p>}
    </section>
    <div className="setup-grid">
      {properties.length > 0 && <section id="neue-runde" className="panel">
        <h2>{t("Ableserunde erstellen", "Create reading round")}</h2>
        <RoundForm
          key={property?.property_number ?? properties[0].property_number}
          properties={properties.map((item) => ({ ...item }))}
          contacts={readers().map((contact) => ({ ...contact }))}
          initialProperty={property?.property_number ?? properties[0].property_number}
          day={day}
          language={language}
        />
      </section>}
      {isAdmin && <section id="import" className="panel">
        <h2>{t("Zähler importieren", "Import meters")}</h2>
        <p className="meta">{t("VE-Zähler- oder Objektzähler-Export (CSV), bis 10 MB.", "Unit or property meter export (CSV), up to 10 MB.")}</p>
        <form action="/api/import" method="post" encType="multipart/form-data">
          <label>{t("CSV-Datei", "CSV file")}<input type="file" name="file" accept=".csv,text/csv" required /></label>
          <button>{t("Importieren", "Import")}</button>
        </form>
      </section>}
    </div>
    </main>
  </div>;
}
