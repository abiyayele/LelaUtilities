import Link from "next/link";
import { db } from "@/lib/database";
import { status, today, tokenPattern, type ReadingRequest } from "@/lib/rounds";

export const dynamic = "force-dynamic";

export default async function ReadingList({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const list = tokenPattern.test(token) ? db().prepare(`
    SELECT l.id,r.due FROM reading_lists l JOIN rounds r ON r.id=l.round_id WHERE l.token=? AND NOT EXISTS (SELECT 1 FROM removed_rounds x WHERE x.round_id=r.id)
  `).get(token) as { id: number; due: string } | undefined : undefined;
  const active = list && list.due >= today();
  const rows = active ? db().prepare(`
    SELECT q.*, m.type,m.number,m.name,m.location,m.unit_name,m.unit_number,m.property_name,r.due
    FROM reading_list_requests j JOIN requests q ON q.id=j.request_id JOIN meters m ON m.id=q.meter_id
    JOIN rounds r ON r.id=q.round_id WHERE j.list_id=? ORDER BY m.unit_number,m.type,m.number
  `).all(list.id) as ReadingRequest[] : [];

  return <main className="reader">
    <p className="brand">PIMO</p>
    <h1>Ihre Ableseliste</h1>
    {!active ? <p className="notice">Dieser Link ist ungültig oder abgelaufen.</p> : <>
      <p>Frist {list.due.split("-").reverse().join(".")}</p>
      {rows.map((row) => <section key={row.id} className="panel">
        <h2>{row.number} · {row.name}</h2>
        <p>{[row.property_name, row.unit_name || row.unit_number, row.location].filter(Boolean).join(" · ")}</p>
        {status(row) === "Offen" ? <Link className="button" href={`/read/${row.token}?list=${token}`}>Zählerstand melden</Link> : <p>{status(row)}</p>}
      </section>)}
    </>}
  </main>;
}
