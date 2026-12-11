import Brand from "@/app/brand";
import Link from "next/link";
import { redirect } from "next/navigation";
import { canManageStaff, roleLabel, staffSession, type Role, type Staff } from "@/lib/auth";
import { db } from "@/lib/database";

function RoleSelect({ role = "employee" }: { role?: Role }) {
  return <label>Rolle<select name="role" defaultValue={role}>
    <option value="employee">Mitarbeitende</option>
    <option value="admin">Administrator</option>
  </select></label>;
}

export default async function StaffPage({ searchParams }: { searchParams: Promise<{ saved?: string; error?: string }> }) {
  const account = await staffSession();
  if (!account) redirect("/login");
  if (account.must_change) redirect("/account");
  if (!canManageStaff(account)) redirect("/dashboard");

  const { saved, error } = await searchParams;
  const accounts = db().prepare("SELECT id,username,name,role,active,must_change FROM staff ORDER BY active DESC,name,username").all() as Staff[];
  const activity = db().prepare(`
    SELECT e.id, a.username, e.action, e.target, e.created_at
    FROM staff_audit e JOIN staff a ON a.id=e.staff_id ORDER BY e.id DESC LIMIT 20
  `).all() as { id: number; username: string; action: string; target: string; created_at: string }[];
  const date = new Intl.DateTimeFormat("de-DE", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Berlin" });

  return <main className="staff-main account-admin">
    <Brand />
    <p><Link href="/dashboard">← Zur Übersicht</Link></p>
    <h1>Teamkonten</h1>
    {saved && <p className="notice" role="status">Die Änderung wurde gespeichert.</p>}
    {error && <p className="notice" role="alert">{error}</p>}
    <section className="panel">
      <h2>Konto erstellen</h2>
      <p className="meta">Geben Sie das Startpasswort direkt an die Person weiter. Beim ersten Anmelden muss sie es ändern.</p>
      <form className="team-create" action="/api/staff-create" method="post">
        <label>Name<input name="name" maxLength={100} required /></label>
        <label>Benutzername<input name="username" minLength={3} maxLength={80} required /></label>
        <RoleSelect />
        <label>Startpasswort<input name="password" type="password" minLength={14} maxLength={200} autoComplete="new-password" required /></label>
        <button>Konto erstellen</button>
      </form>
    </section>
    <section className="panel">
      <h2>Konten</h2>
      <div className="table"><table>
        <thead><tr><th>Name / Benutzername</th><th>Rolle</th><th>Status</th><th>Aktionen</th></tr></thead>
        <tbody>{accounts.map((staff) => <tr key={staff.id}>
          <td><strong>{staff.name}</strong><small className="muted-block">{staff.username}</small></td>
          <td>{roleLabel(staff.role)}</td>
          <td>{!staff.active ? "Deaktiviert" : staff.must_change ? "Passwortwechsel ausstehend" : "Aktiv"}</td>
          <td>{staff.id === account.id ? <Link href="/account">Mein Konto</Link> : <details>
            <summary>Konto verwalten</summary>
            <form className="account-operation" action="/api/staff-manage" method="post">
              <input type="hidden" name="id" value={staff.id} /><input type="hidden" name="operation" value="role" />
              <RoleSelect role={staff.role} /><button>Rolle speichern</button>
            </form>
            <form className="account-operation" action="/api/staff-manage" method="post">
              <input type="hidden" name="id" value={staff.id} /><input type="hidden" name="role" value={staff.role} />
              <input type="hidden" name="operation" value={staff.active ? "disable" : "enable"} />
              <button className="secondary">{staff.active ? "Konto deaktivieren" : "Konto aktivieren"}</button>
            </form>
            <form className="account-operation" action="/api/staff-manage" method="post">
              <input type="hidden" name="id" value={staff.id} /><input type="hidden" name="role" value={staff.role} />
              <input type="hidden" name="operation" value="reset" />
              <label>Neues Startpasswort<input type="password" name="password" minLength={14} maxLength={200} autoComplete="new-password" required /></label>
              <button className="secondary">Passwort zurücksetzen</button>
            </form>
          </details>}</td>
        </tr>)}</tbody>
      </table></div>
    </section>
    <section className="panel">
      <h2>Letzte Teamaktionen</h2>
      <div className="table"><table>
        <thead><tr><th>Zeitpunkt</th><th>Konto</th><th>Aktion</th><th>Referenz</th></tr></thead>
        <tbody>{activity.map((event) => <tr key={event.id}>
          <td>{date.format(new Date(event.created_at))}</td><td>{event.username}</td><td>{event.action}</td><td>{event.target}</td>
        </tr>)}</tbody>
      </table></div>
    </section>
  </main>;
}
