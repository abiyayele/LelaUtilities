import Brand from "@/app/brand";
import Image from "next/image";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import QRCode from "qrcode";
import { canManageStaff, readingOrigin, staffSession } from "@/lib/auth";
import { deliveryRows, editableShipmentRow, shipmentRevision, readers } from "@/lib/readers";
import {
  readingEmailAvailable, readingEmailLists, validReadingRecipient,
} from "@/lib/reading-email";
import { activeRound, status, today } from "@/lib/rounds";
import { defaultReadingEmailDraft, readingEmailMessage } from "@/lib/reading-email-template";
import EmailWorkspace from "./email-workspace";
import ShipmentSelection from "./shipment-selection";

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ saved?: string; created?: string; error?: string; filter?: string; queue?: string; shared?: string; emailList?: string; draftSaved?: string }> };

export default async function DeliveryPage({ params, searchParams }: Props) {
  const staff = await staffSession();
  if (!staff) redirect("/login");
  if (staff.must_change) redirect("/account");
  const id = Number((await params).id);
  if (!Number.isSafeInteger(id) || id < 1) notFound();
  const round = activeRound(id);
  if (!round) notFound();
  const { saved, created, error, filter, shared, emailList, draftSaved } = await searchParams;
  const day = today();
  const rows = deliveryRows(id).map((row) => ({ ...row, state: status(row, day) }));
  const groups = readingEmailLists(id);
  const revision = shipmentRevision(rows.filter((row) => editableShipmentRow(row, day)));
  const shipmentRows = rows.map((row) => ({
    id: row.id, meter: row.meter_id, number: row.number, name: row.name,
    location: [row.unit_name || row.unit_number, row.location].filter(Boolean).join(" · "),
    reader: row.reader_name, email: row.reader_email, state: row.state,
    editable: editableShipmentRow(row, day), prepared: row.list_id !== null, listId: row.list_id,
  }));
  const canManage = canManageStaff(staff);
  const base = readingOrigin();
  const host = new URL(base).hostname;
  const local = host === "localhost" || host === "127.0.0.1" || host === "[::1]";
  const expired = round.due < day;
  const deadline = round.due.split("-").reverse().join(".");
  const recipients = await Promise.all(groups.map(async (group) => {
    const assigned = rows.filter((row) => row.list_id === group.id && row.token === group.token);
    const open = assigned.filter((row) => row.state === "Offen").length;
    const url = new URL(`/reading-list/${group.token}`, base).href;
    const published = Boolean(group.shared_at) || group.state === "sent";
    const qr = published && open > 0 ? await QRCode.toDataURL(url, { width: 360, margin: 4, errorCorrectionLevel: "M" }) : null;
    const canSend = open > 0 && validReadingRecipient(group.email, group.current_email) &&
      (!group.state || group.state === "failed" || group.state === "queued");
    return { ...group, assigned, open, url, qr, published, canSend };
  }));
  const smtpReady = readingEmailAvailable();
  const sampleQr = recipients.some((group) => !group.qr)
    ? await QRCode.toDataURL("https://ablesung.example.test/reading-list/vorschau", { width: 240, margin: 4, errorCorrectionLevel: "M" })
    : "";
  const sendable = recipients.filter((group) => group.canSend && (!group.shared_at || group.state === "queued")).length;

  return <main className="staff-main account-admin">
    <Brand />
    <p><Link href={`/dashboard?round=${id}#rundendetails`}>← Ableserunde</Link></p>
    <h1>Versand vorbereiten</h1>
    <p>{round.title} · Frist {deadline}</p>
    {saved && <p className="notice" role="status">Ableselisten aktualisiert.</p>}
    {created && <p className="notice" role="status">{Number(created) === 1 ? "Neue Ableseliste erstellt." : `${Number(created)} neue Ableselisten erstellt.`}</p>}
    {error && <p className="notice" role="alert">{error}</p>}
    {local && <p className="notice">Die Links verwenden die lokale Adresse. Vor dem externen Versand muss eine erreichbare Leseadresse eingerichtet sein.</p>}
    {expired && <p className="notice">Die Ablesefrist ist abgelaufen.</p>}
    <ShipmentSelection key={JSON.stringify(rows.filter((row) => editableShipmentRow(row, day)).map((row) => [row.id, row.list_id]).sort((a, b) => Number(a[0]) - Number(b[0])))} round={id} rows={shipmentRows} revision={revision} initialFilter={filter} canManage={canManage}>
      {recipients.length > 0 ? <EmailWorkspace
        round={{ ...round }} revision={revision} initialList={Number(emailList ?? shared)}
        smtpReady={smtpReady} sendable={sendable}
        contacts={readers().filter((contact) => validReadingRecipient(contact.email, contact.email))
          .map(({ id, name, email }) => ({ id, name, email }))}
        notice={<>
          {draftSaved && <p className="notice" role="status">E-Mail-Entwurf gespeichert.</p>}
        </>}
        groups={recipients.map((group) => {
          const meters = group.assigned.map(({ number, type }) => ({ number, type }));
          const { subject, text } = readingEmailMessage(group.draft ?? defaultReadingEmailDraft(group.name), round, group.url, group.id, undefined, meters);
          const mail = `mailto:${encodeURIComponent(group.email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(text)}`;
          const currentRecipient = validReadingRecipient(group.email, group.current_email);
          const emailStatus = group.state && {
            queued: "E-Mail wartet auf Versand",
            sending: group.stalled ? "Versandstatus unklar – vor erneutem Versand prüfen" : "E-Mail wird versandt",
            sent: "Erfolgreich versandt",
            failed: "Versand fehlgeschlagen – erneuter Versuch möglich",
            uncertain: "Versandstatus unklar – vor erneutem Versand prüfen",
          }[group.state];
          return {
            id: group.id, readerId: group.reader_id, recipientEditable: group.open > 0 && !group.shared_at && !group.state, name: group.name, email: group.email, token: group.token, numbers: group.assigned.map((row) => row.number), meters,
            pending: group.state === "queued" || (group.state === "sending" && !group.stalled),
            sent: group.state === "sent",
            status: emailStatus ?? (group.published ? "Link freigegeben" : "Entwurf"),
            canSend: group.canSend, editable: group.open > 0 && (!group.state || group.state === "failed"),
            draft: group.draft, draftRevision: group.draft_revision ?? "", previewQr: group.qr ?? sampleQr, sampleQr: !group.qr,
            sharingControls: <details id={`ableseliste-${group.id}`} className="email-sharing" open={shared === String(group.id) || undefined}>
              <summary>Ableselink und QR-Code · Liste {group.id}</summary>
              {group.published ? <>
                <label>Ableselink<input readOnly value={group.url} /></label>
                <p><a href={group.url}>Ableseliste ansehen</a>{currentRecipient && group.qr && !local && <> · <a href={mail}>Im E-Mail-Programm öffnen</a></>}</p>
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
              {!group.published && !group.state && group.assigned.length > 0 && group.assigned.every((row) => editableShipmentRow(row, day)) && <form className="account-operation" action="/api/delivery-discard-draft" method="post">
                <input type="hidden" name="id" value={group.id} /><input type="hidden" name="round" value={id} />
                <input type="hidden" name="revision" value={revision} />
                <label><span><input name="confirm" type="checkbox" required /> Entwurf auflösen und Zähler erneut zur Auswahl freigeben</span></label>
                <button className="secondary">Entwurf auflösen</button>
              </form>}
              {canManage && <form className="account-operation" action="/api/delivery-revoke" method="post">
                <input type="hidden" name="id" value={group.id} /><input type="hidden" name="round" value={id} />
                <label><span><input name="confirm" type="checkbox" required /> Listenlink und bisherige QR-Links dieser Liste sperren</span></label>
                <button className="secondary">Ableseliste sperren</button>
              </form>}
            </details>,
          };
        })}
      /> : <section className="panel" id="emailversand">
        <h2>Ableselisten und E-Mail-Versand</h2>
        <p className="meta">Noch keine Ableselisten erstellt.</p>
      </section>}
    </ShipmentSelection>
  </main>;
}
