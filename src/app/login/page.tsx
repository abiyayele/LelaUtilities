import Brand from "@/app/brand";
import Link from "next/link";
import { redirect } from "next/navigation";
import { bootstrapAllowed, staffSession } from "@/lib/auth";

export default async function Login({ searchParams }: { searchParams: Promise<{ error?: string; changed?: string }> }) {
  const staff = await staffSession();
  if (staff) redirect(staff.must_change ? "/account" : "/dashboard");
  const { error, changed } = await searchParams;
  return <div className="login-screen">
    <main className="reader login-card">
      <Brand />
      <h1>Mitarbeiter-Anmeldung</h1>
      {error && <p role="alert" className="notice">Anmeldung fehlgeschlagen. Prüfen Sie Benutzername und Passwort oder versuchen Sie es später erneut.</p>}
      {changed && <p role="status" className="notice">Passwort geändert. Bitte melden Sie sich erneut an.</p>}
      <form action="/api/login" method="post">
        <label>Benutzername<input autoComplete="username" name="username" maxLength={80} required /></label>
        <label>Passwort<input type="password" autoComplete="current-password" name="password" maxLength={200} required /></label>
        <button>Anmelden</button>
      </form>
      {bootstrapAllowed() && <p><Link href="/setup">Erstes Administratorkonto einrichten</Link></p>}
    </main>
  </div>;
}
