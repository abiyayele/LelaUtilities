import Brand from "@/app/brand";
import Image from "next/image";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import QRCode from "qrcode";
import { canManageStaff, readingOrigin, staffSession } from "@/lib/auth";
import { db } from "@/lib/database";
import { deliveryRows } from "@/lib/readers";
import { activeRound, status, today } from "@/lib/rounds";

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ saved?: string; error?: string; filter?: string }> };

export default async function DeliveryPage({ params, searchParams }: Props) {
  const staff = await staffSession();
  if (!staff) redirect("/login");
  if (staff.must_change) redirect("/account");
  const id = Number((await params).id);
  if (!Number.isSafeInteger(id) || id < 1) notFound();
  const round = activeRound(id);
  if (!round) notFound();
  const { saved, error, filter } = await searchParams;
  const day = today();
  const rows = deliveryRows(id).map((row) => ({ ...row, state: status(row, day) }));
  const groups = db().prepare("SELECT id,name,email,token FROM reading_lists WHERE round_id=? ORDER BY name,id")
    .all(id) as { id: number; name: string; email: string; token: string }[];
  const openRows = rows.filter((row) => row.state === "Offen");
  const checks = [
    { key: "open", label: "Offene Zähler", rows: openRows },
    { key: "unassigned", label: "Ohne Kontakt", rows: openRows.filter((row) => !row.reader_id) },
    { key: "missing-email", label: "Kontakt ohne E-Mail", rows: openRows.filter((row) => row.reader_id && !row.reader_email) },
    { key: "pending", label: "Zugewiesen, ohne Ableseliste", rows: openRows.filter((row) => row.reader_id && !row.token) },
  ];
  const selected = checks.find((check) => check.key === filter);
  const visibleRows = selected?.rows ?? rows;
  const canPrepare = openRows.some((row) => row.reader_id && !row.token);
  const base = readingOrigin();
  const host = new URL(base).hostname;
  const local = host === "localhost" || host === "127.0.0.1" || host === "[::1]";
  const expired = round.due < day;
  const deadline = round.due.split("-").reverse().join(".");
  const recipients = await Promise.all(groups.map(async (group) => {
    const assigned = rows.filter((row) => row.token === group.token);
    const open = assigned.filter((row) => row.state === "Offen").length;
    const url = new URL(`/reading-list/${group.token}`, base).href;
    const qr = open > 0 ? await QRCode.toDataURL(url, { width: 360, margin: 4, errorCorrectionLevel: "M" }) : null;
    return { ...group, total: assigned.length, open, url, qr };
  }));

  return <main className="staff-main account-admin">
    <Brand />
    <p><Link href={`/dashboard?round=${id}#rundendetails`}>← Ableserunde</Link></p>
    <h1>Versand vorbereiten</h1>
    <p>{round.title} · Frist {deadline}</p>
    {saved && <p className="notice" role="status">Ableselisten aktualisiert.</p>}
    {error && <p className="notice" role="alert">{error}</p>}
    {local && <p className="notice">Die Links verwenden die lokale Adresse. Vor dem externen Versand muss eine erreichbare Leseadresse eingerichtet sein.</p>}
    {expired && <p className="notice">Die Ablesefrist ist abgelaufen.</p>}
    <dl className="metric-grid">
      {checks.map((check) => <div className="metric" key={check.key}>
        <dt><Link href={`?filter=${check.key}#empfaenger`} aria-current={selected === check ? "true" : undefined}>{check.label}</Link></dt>
        <dd>{check.rows.length}</dd>
      </div>)}
    </dl>
    <section className="panel" id="empfaenger">
      <div className="bar">
        <h2>{selected?.label ?? "Empfängervorschau"}</h2>
        {canPrepare && <form action="/api/delivery-prepare" method="post">
          <input type="hidden" name="round" value={id} /><button>Ableselisten erstellen</button>
        </form>}
      </div>
      {selected && <p><Link href={`/rounds/${id}/delivery#empfaenger`}>Alle Zähler anzeigen</Link></p>}
      {canManageStaff(staff) && <p><Link href="/readers">Objekt-Standardkontakte verwalten</Link></p>}
      {!visibleRows.length ? <p className="meta">Keine passenden Zähler.</p> :
      <div className="table"><table><thead><tr><th>Zähler</th><th>Einheit / Standort</th><th>Ablesekontakt</th><th>Status</th></tr></thead>
        <tbody>{visibleRows.map((entry) => <tr key={entry.id}>
          <td><Link href={`/meters/${entry.meter_id}`}>{entry.number}</Link> · {entry.name}</td>
          <td>{[entry.unit_name || entry.unit_number, entry.location].filter(Boolean).join(" · ") || "–"}</td>
          <td>{entry.reader_name ?? "Nicht zugewiesen"}
            {entry.reader_id && <small className="muted-block">{entry.reader_email || "E-Mail fehlt"}</small>}
          </td>
          <td><span className="status-pill" data-state={entry.state}>{entry.state}</span></td>
        </tr>)}</tbody>
      </table></div>}
    </section>
    <section className="panel">
      <h2>Ableselisten und E-Mail-Entwürfe</h2>
      {!groups.length && <p className="meta">Noch keine Ableselisten erstellt.</p>}
      {recipients.some((group) => group.qr) && !local && <p className="meta">Der E-Mail-Entwurf enthält den Ableselink. Laden Sie den QR-Code herunter und hängen Sie ihn bei Bedarf an.</p>}
      {recipients.map((group) => {
        const subject = `PIMO · ${round.title}`;
        const body = `Guten Tag ${group.name},\n\nbitte melden Sie die noch offenen Zählerstände bis zum ${deadline}. Ihre Ableseliste öffnet sich ohne Anmeldung:\n\n${group.url}\n\nVielen Dank\nPIMO`;
        const mail = `mailto:${encodeURIComponent(group.email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
        return <details key={group.id}>
          <summary>{group.name} · {group.open} von {group.total} offen {group.email && `· ${group.email}`}</summary>
          <label>Ableselink<input readOnly value={group.url} /></label>
          <p><a href={group.url}>Ableseliste ansehen</a>{group.email && group.qr && !local && <> · <a href={mail}>E-Mail-Entwurf öffnen</a></>}</p>
          {group.qr && !group.email && <p className="meta">Für diesen Kontakt fehlt die E-Mail-Adresse. Der Ableselink und der QR-Code sind verfügbar.</p>}
          {group.qr ? <div>
            <Image src={group.qr} alt={`QR-Code zur Ableseliste für ${group.name}`} width={160} height={160} unoptimized />
            <p><a href={group.qr} download={`PIMO-Ableseliste-${id}-${group.id}.png`}>QR-Code herunterladen</a></p>
          </div> : !expired && <p className="meta">Für diese Ableseliste sind keine Zählerstände offen.</p>}
          {canManageStaff(staff) && <form className="account-operation" action="/api/delivery-revoke" method="post">
            <input type="hidden" name="id" value={group.id} /><input type="hidden" name="round" value={id} />
            <label><span><input name="confirm" type="checkbox" required /> Listenlink und bisherige QR-Links dieser Liste sperren</span></label>
            <button className="secondary">Ableseliste sperren</button>
          </form>}
        </details>;
      })}
    </section>
  </main>;
}
