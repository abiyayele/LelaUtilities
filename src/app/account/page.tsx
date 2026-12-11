import Brand from "@/app/brand";
import Link from "next/link";
import { redirect } from "next/navigation";
import { roleLabel, staffSession } from "@/lib/auth";

export default async function Account({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const staff = await staffSession();
  if (!staff) redirect("/login");
  const { error } = await searchParams;
  return <main className="reader">
    <Brand />
    <h1>Mein Konto</h1>
    <p>{staff.name} · {roleLabel(staff.role)}</p>
    {staff.must_change ? <p className="notice">Legen Sie vor der ersten Nutzung ein eigenes Passwort fest.</p> :
      <p><Link href="/dashboard">Zur Übersicht</Link></p>}
    {error && <p role="alert" className="notice">{error}</p>}
    <form action="/api/password" method="post">
      <label>Aktuelles Passwort<input type="password" name="current" autoComplete="current-password" maxLength={200} required /></label>
      <label>Neues Passwort<input type="password" name="password" minLength={14} maxLength={200} autoComplete="new-password" required /></label>
      <label>Passwort bestätigen<input type="password" name="confirm" minLength={14} maxLength={200} autoComplete="new-password" required /></label>
      <button>Passwort ändern</button>
    </form>
    <form action="/api/logout" method="post" className="account-logout"><button>Abmelden</button></form>
  </main>;
}
