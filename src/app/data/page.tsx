import Brand from "@/app/brand";
import Link from "next/link";
import { redirect } from "next/navigation";
import { canManageStaff, staffSession } from "@/lib/auth";
import { previewRemoval, removalScope } from "@/lib/data-removal";

const descriptions = {
  meter: "Löscht den Zähler, seine importierten Ablesungen und seine Anfragen. Leere Runden werden entfernt.",
  property: "Löscht alle Zähler dieses Objekts, ihre importierten Ablesungen und ihre Anfragen. Leere Runden werden entfernt.",
  inventory: "Leert den Zählerbestand einschließlich Objekten, importierten Ablesungen, Ableserunden, Meldungen und Ableselinks. Teamkonten und Ablesekontakte bleiben erhalten.",
  history: "Löscht die importierten historischen Ablesungen. Zähler und Meldungen aus Ableserunden bleiben erhalten.",
  reader: "Löscht den Kontakt und seine Zuweisungen. Seine Ableselisten und bisherigen QR-Links werden ungültig. Zähler und Meldungen bleiben erhalten.",
  contacts: "Löscht alle Ablesekontakte und Zuweisungen. Verteilte Ableselisten und deren bisherige QR-Links werden ungültig. Zähler und Meldungen bleiben erhalten.",
  round: "Löscht die bereits entfernte Runde samt Anfragen, Meldungen und Ableselinks. Zähler und importierte Ablesungen bleiben erhalten.",
};
const labels = {
  meters: "Zähler", history: "Importierte Ablesungen", rounds: "Betroffene Runden",
  requests: "Ableseanfragen einschließlich Meldungen", contacts: "Kontakte", lists: "Ableselisten",
};

export default async function DataPage({ searchParams }: {
  searchParams: Promise<{ scope?: string; key?: string; backup?: string; error?: string }>;
}) {
  const staff = await staffSession();
  if (!staff) redirect("/login");
  if (staff.must_change) redirect("/account");
  if (!canManageStaff(staff)) redirect("/dashboard");
  const { scope: rawScope, key = "", backup, error } = await searchParams;
  const scope = removalScope(rawScope ?? "");
  const preview = scope ? previewRemoval(scope, key) : null;

  return <main className="staff-main account-admin">
    <Brand />
    <p><Link href="/dashboard">← Übersicht</Link></p>
    <h1>Datenverwaltung</h1>
    {backup && <p className="notice" role="status">Daten gelöscht. SQLite-Sicherung im Datenverzeichnis: <code>{backup}</code></p>}
    {error && <p className="notice" role="alert">{error}</p>}
    <section className="panel">
      <h2>Bestand bereinigen</h2>
      <ul>
        <li><Link href="/data?scope=inventory">Gesamten Zählerbestand leeren</Link></li>
        <li><Link href="/data?scope=history">Nur importierte Ablesungen löschen</Link></li>
        <li><Link href="/data?scope=contacts">Alle Ablesekontakte löschen</Link></li>
      </ul>
      <p className="meta">Einzelne Zähler, Objekte und Kontakte können Sie aus der jeweiligen Übersicht auswählen.</p>
    </section>
    {scope && <section className="panel">
      <h2>{preview?.title ?? "Keine Daten zum Löschen"}</h2>
      {preview && <>
        <p>{descriptions[scope]}</p>
        <ul>{Object.entries(labels).map(([field, label]) => {
          const value = preview[field as keyof typeof preview];
          return typeof value === "number" ? <li key={field}>{label}: {value}</li> : null;
        })}</ul>
        <p className="meta">Vor dem Löschen wird eine überprüfte SQLite-Sicherung im NAS-Datenvolume erstellt.</p>
        <form action="/api/data-remove" method="post">
          <input type="hidden" name="scope" value={scope} />
          <input type="hidden" name="key" value={key} />
          <input type="hidden" name="expected" value={JSON.stringify(preview)} />
          <label>Zur Bestätigung LÖSCHEN eingeben<input name="confirmation" autoComplete="off" required /></label>
          <button className="danger">Daten löschen</button>
        </form>
      </>}
    </section>}
  </main>;
}
