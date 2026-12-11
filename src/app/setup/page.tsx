import Brand from "@/app/brand";
import Link from "next/link";
import { redirect } from "next/navigation";
import { bootstrapAllowed } from "@/lib/auth";
export const dynamic = "force-dynamic";

export default async function Setup({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  if (!bootstrapAllowed()) redirect("/login");
  const { error } = await searchParams;
  return <main className="reader">
    <Brand />
    <h1>Administratorkonto einrichten</h1>
    {error && <p role="alert" className="notice">Einrichtung fehlgeschlagen. Prüfen Sie den Einrichtungsschlüssel.</p>}
    <p className="meta">Verwenden Sie das bisherige gemeinsame Passwort als Einrichtungsschlüssel.</p>
    <form action="/api/setup" method="post">
      <label>Einrichtungsschlüssel<input type="password" name="setup_key" autoComplete="off" required /></label>
      <label>Name<input name="name" maxLength={100} autoComplete="name" required /></label>
      <label>Benutzername<input name="username" minLength={3} maxLength={80} autoComplete="username" required /></label>
      <label>Eigenes Passwort<input type="password" name="password" minLength={14} maxLength={200} autoComplete="new-password" required /></label>
      <button>Konto einrichten</button>
    </form>
    <p><Link href="/login">Zurück zur Anmeldung</Link></p>
  </main>;
}
