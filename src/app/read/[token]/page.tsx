import Brand from "@/app/brand";
import Link from "next/link";
import { db } from "@/lib/database";
import { readingProblemMaxLength, requestForToken, today, tokenPattern } from "@/lib/rounds";
import { readingLabel, uiLanguage, uiText } from "@/lib/ui-language";

export const dynamic = "force-dynamic";

export default async function ReadPage({
  params, searchParams,
}: { params: Promise<{ token: string }>; searchParams: Promise<{ error?: string; list?: string; lang?: string }> }) {
  const { token } = await params;
  const { error, list, lang } = await searchParams;
  const language = uiLanguage(lang);
  const t = uiText(language);
  const reading = requestForToken(token);
  const listLink = reading && list && tokenPattern.test(list) && db().prepare(`
    SELECT 1 FROM reading_lists l JOIN reading_list_requests j ON j.list_id=l.id
    WHERE l.token=? AND j.request_id=?
  `).get(list, reading.id);
  const switchQuery = new URLSearchParams({ lang: language === "de" ? "en" : "de" });
  if (listLink && list) switchQuery.set("list", list);
  if (error === "reason" || error === "date" || error === "1") switchQuery.set("error", error);
  const day = today();
  const open = reading && !reading.revoked && reading.due >= day && !reading.submitted_at;
  return <div className="reading-screen">
    <main className="reader" lang={language}>
      <div className="bar">
        <Brand />
        <Link className="language-link" href={`/read/${encodeURIComponent(token)}?${switchQuery}`} lang={language === "de" ? "en" : "de"}>
          {t("English", "Deutsch")}
        </Link>
      </div>
      <h1>{t("Zählerstand melden", "Submit a meter reading")}</h1>
      {listLink && <p><Link href={`/reading-list/${list}?lang=${language}`}>{t("← Zur Ableseliste", "← Back to reading list")}</Link></p>}
      {!open ? <p className="notice" role="status">
        {reading?.submitted_at ? (reading.problem
          ? `${t("Ihr Hinweis wurde gespeichert", "Your report was saved")}: ${readingLabel(reading.problem, language)}. ${t("Vielen Dank!", "Thank you!")}`
          : t("Ihr Zählerstand wurde gespeichert. Vielen Dank!", "Your meter reading was saved. Thank you!")) :
          t("Dieser Link ist ungültig oder abgelaufen. Bitte wenden Sie sich an Ihre Hausverwaltung.", "This link is invalid or has expired. Please contact your property manager.")}
      </p> : <>
        <p>{[reading.property_name, reading.unit_name || reading.unit_number].filter(Boolean).join(" · ")}</p>
        <p className="meta">{[reading.type, reading.name, reading.location].filter(Boolean).join(" · ")}</p>
        <p>{t("Zählernummer", "Meter number")} <strong>{reading.number}</strong></p>
        {error === "date" && <p className="notice" role="alert">{t("Bitte geben Sie ein gültiges Ablesedatum ein, das nicht in der Zukunft liegt.", "Enter a valid reading date that is today or earlier.")}</p>}
        {error === "1" && <p className="notice" role="alert">{t(
          "Bitte geben Sie einen gültigen Zählerstand ohne Tausendertrennzeichen ein.",
          "Enter a valid reading without thousands separators.",
        )}</p>}
        <form method="post" action="/api/submit">
          <input type="hidden" name="token" value={token} />
          <input type="hidden" name="lang" value={language} />
          {listLink && <input type="hidden" name="list" value={list} />}
          <label>{t("Zählerstand", "Meter reading")}<input name="value" inputMode="decimal" placeholder={t("z. B. 1234,56", "e.g. 1234.56")} maxLength={22} required /></label>
          <label>{t("Ablesedatum", "Reading date")}<input type="date" name="reading_date" defaultValue={day} max={day} required /></label>
          <button>{t("Stand absenden", "Submit reading")}</button>
        </form>
        <details className="reader-problem" open={error === "reason" || undefined}>
          <summary>{t("Zählerstand kann nicht abgelesen werden", "Report a problem")}</summary>
          <form method="post" action="/api/submit">
            <input type="hidden" name="token" value={token} />
            <input type="hidden" name="lang" value={language} />
            {listLink && <input type="hidden" name="list" value={list} />}
            {error === "reason" && <p className="notice" role="alert">{t(`Bitte geben Sie einen Grund mit höchstens ${readingProblemMaxLength} Zeichen ein.`, `Enter a reason of up to ${readingProblemMaxLength} characters.`)}</p>}
            <label>{t("Grund", "Reason")}
              <textarea name="problem" rows={3} maxLength={readingProblemMaxLength} aria-describedby="reason-limit" required />
              <small id="reason-limit" className="meta">{t(`Maximal ${readingProblemMaxLength} Zeichen`, `Up to ${readingProblemMaxLength} characters`)}</small>
            </label>
            <button>{t("Meldung absenden", "Send report")}</button>
          </form>
        </details>
      </>}
    </main>
  </div>;
}
