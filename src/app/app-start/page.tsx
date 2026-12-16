import Brand from "@/app/brand";
import Link from "next/link";

export default function AppStart() {
  return <main className="reader">
    <Brand />
    <h1>PIMO · Zählerablesung</h1>
    <p>Willkommen zur digitalen Zählerablesung.</p>
    <section className="panel">
      <h2>Zählerstand melden</h2>
      <p>Öffnen Sie den persönlichen Ableselink aus Ihrer Einladung oder scannen Sie den QR-Code mit der Kamera. Eine Anmeldung ist nicht erforderlich.</p>
    </section>
    <section className="panel">
      <h2>Für Mitarbeiter</h2>
      <p><Link href="/dashboard">Verwaltung öffnen</Link></p>
    </section>
  </main>;
}
