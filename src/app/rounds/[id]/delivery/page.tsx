import Image from "next/image";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import QRCode from "qrcode";
import { canManageStaff, readingOrigin, staffSession } from "@/lib/auth";
import { db } from "@/lib/database";
import { deliveryRows } from "@/lib/readers";
import { activeRound, requests, status, today } from "@/lib/rounds";

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ saved?: string; error?: string }> };

export default async function DeliveryPage({ params, searchParams }: Props) {
  const staff = await staffSession();
  if (!staff) redirect("/login");
  if (staff.must_change) redirect("/account");
  const id = Number((await params).id);
  if (!Number.isSafeInteger(id) || id < 1) notFound();
  const round = activeRound(id);
  if (!round) notFound();
  const { saved, error } = await searchParams;
  const rows = deliveryRows(id);
  const groups = db().prepare("SELECT id,name,email,token FROM reading_lists WHERE round_id=? ORDER BY name,id")
    .all(id) as { id: number; name: string; email: string; token: string }[];
  const pending = rows.filter((row) => row.reader_id && !row.token).length;
  const unassigned = rows.filter((row) => !row.reader_id).length;
  const base = readingOrigin();
  const host = new URL(base).hostname;
  const local = host === "localhost" || host === "127.0.0.1" || host === "[::1]";
  const expired = round.due < today();
  const deadline = round.due.split("-").reverse().join(".");
  const openIds = new Set(requests(id).filter((row) => status(row) === "Offen").map((row) => row.id));
  const recipients = await Promise.all(groups.map(async (group) => {
    const assigned = rows.filter((row) => row.token === group.token);
    const open = assigned.filter((row) => openIds.has(row.id)).length;
    const url = new URL(`/reading-list/${group.token}`, base).href;
    const qr = open > 0 ? await QRCode.toDataURL(url, { width: 360, margin: 4, errorCorrectionLevel: "M" }) : null;
    return { ...group, total: assigned.length, open, url, qr };
  }));

  return <main className="staff-main account-admin">
    <p><Link href={`/dashboard?round=${id}#rundendetails`}>← Ableserunde</Link></p>
    <h1>Versand vorbereiten</h1>
    <p>{round.title} · Frist {deadline}</p>
    {saved && <p className="notice" role="status">Ableselisten aktualisiert.</p>}
    {error && <p className="notice" role="alert">{error}</p>}
    {local && <p className="notice">Die Links verwenden die lokale Adresse. Vor dem externen Versand muss eine erreichbare Leseadresse eingerichtet sein.</p>}
    {expired && <p className="notice">Die Ablesefrist ist abgelaufen.</p>}
    <section className="panel">
      <div className="bar">
        <h2>Empfängervorschau</h2>
        {!expired && pending > 0 && <form action="/api/delivery-prepare" method="post">
          <input type="hidden" name="round" value={id} /><button>Ableselisten erstellen</button>
        </form>}
      </div>
      <p className="meta">{unassigned} ohne Kontakt · {pending} zugewiesen, noch ohne Ableseliste</p>
      {canManageStaff(staff) && <p><Link href="/readers">Objekt-Standardkontakte verwalten</Link></p>}
      <div className="table"><table><thead><tr><th>Zähler</th><th>Einheit / Standort</th><th>Ablesekontakt</th></tr></thead>
        <tbody>{rows.map((entry) => <tr key={entry.id}>
          <td>{entry.number} · {entry.name}</td><td>{[entry.unit_name || entry.unit_number, entry.location].filter(Boolean).join(" · ") || "–"}</td>
          <td>{entry.reader_name ?? "Nicht zugewiesen"}</td>
        </tr>)}</tbody>
      </table></div>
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
