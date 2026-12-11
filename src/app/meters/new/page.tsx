import Brand from "@/app/brand";
import Link from "next/link";
import { redirect } from "next/navigation";
import { canManageStaff, staffSession } from "@/lib/auth";
import { db } from "@/lib/database";
import MeterForm from "./meter-form";

type Props = { searchParams: Promise<{ property?: string; error?: string }> };

export default async function NewMeter({ searchParams }: Props) {
  const staff = await staffSession();
  if (!staff) redirect("/login");
  if (staff.must_change) redirect("/account");
  if (!canManageStaff(staff)) redirect("/dashboard");

  const { property, error } = await searchParams;
  const properties = db().prepare(`
    SELECT property_number AS number, MAX(property_name) AS name
    FROM meters GROUP BY property_number ORDER BY name, number
  `).all() as { number: string; name: string }[];
  const types = db().prepare("SELECT DISTINCT type FROM meters ORDER BY type").all() as { type: string }[];

  return <main className="staff-main account-admin">
    <Brand />
    <p><Link href="/dashboard#zaehlerbestand">← Zum Zählerbestand</Link></p>
    <h1>Zähler hinzufügen</h1>
    <section className="panel">
      {error && <p className="notice" role="alert">{error}</p>}
      <MeterForm properties={properties.map(({ number, name }) => ({ number, name }))} types={types.map(({ type }) => type)} initialProperty={property} />
    </section>
  </main>;
}
