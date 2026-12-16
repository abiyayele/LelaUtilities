import Brand from "@/app/brand";
import Image from "next/image";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import QRCode from "qrcode";
import { canManageStaff, readingOrigin, staffSession } from "@/lib/auth";
import { deliveryRows, editableShipmentRow, shipmentRevision } from "@/lib/readers";
import {
  readingEmailAvailable, readingEmailLists, readingEmailMessage, validReadingRecipient,
} from "@/lib/reading-email";
import { activeRound, status, today } from "@/lib/rounds";
import ShipmentSelection from "./shipment-selection";

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ saved?: string; error?: string; filter?: string; queue?: string; shared?: string }> };

export default async function DeliveryPage({ params, searchParams }: Props) {
  const staff = await staffSession();
  if (!staff) redirect("/login");
  if (staff.must_change) redirect("/account");
  const id = Number((await params).id);
  if (!Number.isSafeInteger(id) || id < 1) notFound();
  const round = activeRound(id);
  if (!round) notFound();
  const { saved, error, filter, queue, shared } = await searchParams;
  const day = today();
  const rows = deliveryRows(id).map((row) => ({ ...row, state: status(row, day) }));
  const groups = readingEmailLists(id);
  const revision = shipmentRevision(rows.filter((row) => editableShipmentRow(row, day)));
  const shipmentRows = rows.map((row) => ({
    id: row.id, meter: row.meter_id, number: row.number, name: row.name,
    location: [row.unit_name || row.unit_number, row.location].filter(Boolean).join(" · "),
    reader: row.reader_name, email: row.reader_email, state: row.state,
    editable: editableShipmentRow(row, day), prepared: row.list_id !== null,
  }));
  const canManage = canManageStaff(staff);
  const base = readingOrigin();
  const host = new URL(base).hostname;
  const local = host === "localhost" || host === "127.0.0.1" || host === "[::1]";
  const expired = round.due < day;
  const deadline = round.due.split("-").reverse().join(".");
  const recipients = await Promise.all(groups.map(async (group) => {
    const assigned = rows.filter((row) => row.token === group.token);
    const open = assigned.filter((row) => row.state === "Offen").length;
    const url = new URL(`/reading-list/${group.token}`, base).href;
    const published = Boolean(group.shared_at) || group.state === "sent";
    const qr = published && open > 0 ? await QRCode.toDataURL(url, { width: 360, margin: 4, errorCorrectionLevel: "M" }) : null;
    const canSend = open > 0 && validReadingRecipient(group.email, group.current_email) &&
      (!group.state || group.state === "failed" || group.state === "queued");
    return { ...group, assigned, open, url, qr, published, canSend };
  }));
  const smtpReady = readingEmailAvailable();
  const sendable = recipients.filter((group) => group.canSend && (!group.shared_at || group.state === "queued")).length;

  return <main className="staff-main account-admin">
    <Brand />
    <p><Link href={`/dashboard?round=${id}#rundendetails`}>← Ableserunde</Link></p>
    <h1>Versand vorbereiten</h1>
    <p>{round.title} · Frist {deadline}</p>
    {saved && <p className="notice" role="status">Ableselisten aktualisiert.</p>}
    {error && <p className="notice" role="alert">{error}</p>}
    {local && <p className="notice">Die Links verwenden die lokale Adresse. Vor dem externen Versand muss eine erreichbare Leseadresse eingerichtet sein.</p>}
    {expired && <p className="notice">Die Ablesefrist ist abgelaufen.</p>}
    <ShipmentSelection key={revision} round={id} rows={shipmentRows} revision={revision} initialFilter={filter} canManage={canManage}>
    <section className="panel" id="emailversand">
      <div className="bar">
        <h2>Ableselisten und E-Mail-Versand</h2>
        {smtpReady && sendable > 0 && <form action="/api/delivery-send" method="post">
          <input type="hidden" name="round" value={id} />
          <input type="hidden" name="revision" value={revision} />
          <button>{sendable} {sendable === 1 ? "Einladung senden" : "Einladungen senden"}</button>
        </form>}
      </div>
      {queue && <p className="notice" role="status">Versand gestartet. <Link href={`/rounds/${id}/delivery#emailversand`}>Versandstatus aktualisieren</Link></p>}
      {!smtpReady && groups.length > 0 && <p className="meta">Direktversand benötigt SMTP und eine öffentliche HTTPS-Leseadresse.</p>}
      {!groups.length && <p className="meta">Noch keine Ableselisten erstellt.</p>}
      {recipients.map((group) => {
        const { subject, text } = readingEmailMessage(group.name, round, group.url, group.id);
        const mail = `mailto:${encodeURIComponent(group.email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(text)}`;
        const currentRecipient = validReadingRecipient(group.email, group.current_email);
        const emailStatus = group.state && {
          queued: "E-Mail wartet auf Versand",
          sending: group.stalled ? "Versandstatus unklar – vor erneutem Versand prüfen" : "E-Mail wird versandt",
          sent: "E-Mail vom Mailserver angenommen",
          failed: "Versand fehlgeschlagen – erneuter Versuch möglich",
          uncertain: "Versandstatus unklar – vor erneutem Versand prüfen",
        }[group.state];
        return <details key={group.id} id={`ableseliste-${group.id}`}
          open={shared === String(group.id) || (saved === "1" && !group.published && !group.state) || undefined}>
          <summary><strong>Liste {group.id} · {group.name}</strong> · {group.open} von {group.assigned.length} offen {group.email && `· ${group.email}`} · {emailStatus ?? (group.published ? "Link freigegeben" : "Entwurf")}</summary>
          <p className="meta">Zähler in dieser Liste: {group.assigned.map((row) => row.number).join(", ")}</p>
          {smtpReady && group.canSend && <form action="/api/delivery-send" method="post">
            <input type="hidden" name="round" value={id} />
            <input type="hidden" name="id" value={group.id} />
            <input type="hidden" name="list" value={group.token} />
            <input type="hidden" name="revision" value={revision} />
            <button type="submit">Liste {group.id} per E-Mail senden</button>
          </form>}
          {group.published ? <>
            <label>Ableselink<input readOnly value={group.url} /></label>
            <p><a href={group.url}>Ableseliste ansehen</a>{currentRecipient && group.qr && !local && <> · <a href={mail}>E-Mail-Entwurf öffnen</a></>}</p>
          </> : group.open > 0 && <form action="/api/delivery-share" method="post">
            <input type="hidden" name="round" value={id} />
            <input type="hidden" name="id" value={group.id} />
            <input type="hidden" name="revision" value={revision} />
            <p className="meta">Nach der Freigabe bleibt die Zählerauswahl dieser Liste fest.</p>
            <button className="secondary">Link und QR-Code freigeben</button>
          </form>}
          {group.open > 0 && !currentRecipient && <p className="meta">Die E-Mail-Adresse fehlt oder wurde geändert.</p>}
          {group.qr ? <div>
            <Image src={group.qr} alt={`QR-Code zur Ableseliste für ${group.name}`} width={160} height={160} unoptimized />
            <p><a href={group.qr} download={`PIMO-Ableseliste-${id}-${group.id}.png`}>QR-Code herunterladen</a></p>
          </div> : !expired && group.open === 0 && <p className="meta">Für diese Ableseliste sind keine Zählerstände offen.</p>}
          {canManage && <form className="account-operation" action="/api/delivery-revoke" method="post">
            <input type="hidden" name="id" value={group.id} /><input type="hidden" name="round" value={id} />
            <label><span><input name="confirm" type="checkbox" required /> Listenlink und bisherige QR-Links dieser Liste sperren</span></label>
            <button className="secondary">Ableseliste sperren</button>
          </form>}
        </details>;
      })}
    </section>
    </ShipmentSelection>
  </main>;
}
