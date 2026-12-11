import Brand from "@/app/brand";
import Link from "next/link";
import { redirect } from "next/navigation";
import { canManageStaff, staffSession } from "@/lib/auth";
import { db } from "@/lib/database";
import { readers } from "@/lib/readers";

export default async function Readers({ searchParams }: { searchParams: Promise<{ error?: string; saved?: string; added?: string; skipped?: string }> }) {
  const staff = await staffSession();
  if (!staff) redirect("/login");
  if (staff.must_change) redirect("/account");
  if (!canManageStaff(staff)) redirect("/dashboard");
  const { saved, error, added, skipped } = await searchParams;
  const contacts = readers();
  const properties = db().prepare(`
    SELECT m.property_number AS number,MAX(m.property_name) AS name,p.reader_id
    FROM meters m LEFT JOIN property_readers p ON m.property_number=p.property_number
    GROUP BY m.property_number ORDER BY name
  `).all() as { number: string; name: string; reader_id: number | null }[];

  return <main className="staff-main account-admin">
    <Brand />
    <p><Link href="/dashboard">← Übersicht</Link></p>
    <h1>Ablesekontakte</h1>
    {saved && <p className="notice" role="status">Gespeichert.</p>}
    {error && <p className="notice" role="alert">{error}</p>}
    <section className="panel">
      <h2>Kontakt hinzufügen</h2>
      <form className="team-create" action="/api/reader-save" method="post">
        <label>Name<input name="name" maxLength={160} required /></label>
        <label>E-Mail (optional)<input name="email" type="email" maxLength={254} /></label>
        <button>Kontakt speichern</button>
      </form>
    </section>
    <section className="panel" id="kontakt-import">
      <div className="bar">
        <h2>Kontakte per CSV importieren</h2>
        <a href="/pimo-ablesekontakte-vorlage.csv" download>CSV-Vorlage herunterladen</a>
      </div>
      <p className="meta">UTF-8-CSV mit Name und optional E-Mail, bis 2 MB. Erkannte Kontakte werden übersprungen.</p>
      {added !== undefined && <p className="notice" role="status">{Number(added)} hinzugefügt · {Number(skipped)} übersprungen</p>}
      <form className="team-create" action="/api/reader-import" method="post" encType="multipart/form-data">
        <label>Kontaktdatei<input name="file" type="file" accept=".csv,text/csv" required /></label>
        <button>Kontakte importieren</button>
      </form>
    </section>
    {contacts.length > 0 && <section className="panel">
      <h2>Kontakte bearbeiten</h2>
      {contacts.map((contact) => <details key={contact.id}>
        <summary>{contact.name}</summary>
        <form className="team-create" action="/api/reader-save" method="post">
          <input type="hidden" name="id" value={contact.id} />
          <label>Name<input name="name" maxLength={160} defaultValue={contact.name} required /></label>
          <label>E-Mail (optional)<input name="email" type="email" maxLength={254} defaultValue={contact.email} /></label>
          <button>Änderungen speichern</button>
          <Link href={`/data?scope=reader&key=${contact.id}`}>Kontakt löschen</Link>
        </form>
      </details>)}
    </section>}
    <section className="panel">
      <h2>Standardkontakt je Objekt</h2>
      <p className="meta">Eine Zählerzuweisung hat Vorrang. Bereits erstellte Ableselisten behalten ihre Zuordnung.</p>
      <div className="table"><table>
        <thead><tr><th>Objekt</th><th>Standardkontakt</th></tr></thead>
        <tbody>{properties.map((property) => <tr key={property.number}>
          <td>{property.name} · {property.number}</td>
          <td><form className="bar" action="/api/reader-assign" method="post">
            <input type="hidden" name="property" value={property.number} />
            <select name="reader" defaultValue={property.reader_id ?? 0} aria-label={`Ablesekontakt für ${property.name}`}>
              <option value="0">Nicht zugewiesen</option>
              {contacts.map((contact) => <option key={contact.id} value={contact.id}>{contact.name}</option>)}
            </select>
            <button className="secondary">Speichern</button>
          </form></td>
        </tr>)}</tbody>
      </table></div>
    </section>
  </main>;
}
