import Link from "next/link";
import { db } from "@/lib/database";
import { readingProblems, requestForToken, today, tokenPattern } from "@/lib/rounds";

export const dynamic = "force-dynamic";

export default async function ReadPage({
  params, searchParams,
}: { params: Promise<{ token: string }>; searchParams: Promise<{ error?: string; list?: string }> }) {
  const { token } = await params;
  const { error, list } = await searchParams;
  const reading = requestForToken(token);
  const listLink = reading && list && tokenPattern.test(list) && db().prepare(`
    SELECT 1 FROM reading_lists l JOIN reading_list_requests j ON j.list_id=l.id
    WHERE l.token=? AND j.request_id=?
  `).get(list, reading.id);
  const open = reading && !reading.revoked && reading.due >= today() && !reading.submitted_at;
  return <main className="reader">
    <p className="brand">PIMO</p>
    <h1>Zählerstand melden</h1>
    {listLink && <p><Link href={`/reading-list/${list}`}>← Zur Ableseliste</Link></p>}
    {!open ? <p className="notice">
      {reading?.submitted_at ? (reading.problem
        ? `Ihr Hinweis wurde gespeichert: ${reading.problem}. Vielen Dank!`
        : "Ihr Zählerstand wurde gespeichert. Vielen Dank!") :
        "Dieser Link ist ungültig oder abgelaufen. Bitte wenden Sie sich an Ihre Hausverwaltung."}
    </p> : <>
      <p>{[reading.property_name, reading.unit_name || reading.unit_number].filter(Boolean).join(" · ")}</p>
      <p className="meta">{[reading.type, reading.name, reading.location].filter(Boolean).join(" · ")}</p>
      <p>Zählernummer <strong>{reading.number}</strong></p>
      {error && error !== "reason" && <p className="notice" role="alert">Bitte geben Sie einen gültigen Zählerstand ohne Tausendertrennzeichen ein.</p>}
      <form method="post" action="/api/submit">
        <input type="hidden" name="token" value={token} />
        {listLink && <input type="hidden" name="list" value={list} />}
        <label>Zählerstand<input name="value" inputMode="decimal" placeholder="z. B. 1234,56" maxLength={22} required /></label>
        <button>Stand absenden</button>
      </form>
      <details open={error === "reason" || undefined}>
        <summary>Zähler kann nicht abgelesen werden</summary>
        <form method="post" action="/api/submit">
          <input type="hidden" name="token" value={token} />
        {listLink && <input type="hidden" name="list" value={list} />}
          {error === "reason" && <p className="notice" role="alert">Bitte wählen Sie einen Grund aus und senden Sie den Hinweis erneut.</p>}
          <label>Grund<select name="problem" defaultValue="" required>
            <option value="" disabled>Grund auswählen</option>
            {readingProblems.map(({ code, label }) => <option key={code} value={code}>{label}</option>)}
          </select></label>
          <button>Meldung absenden</button>
        </form>
      </details>
    </>}
  </main>;
}
