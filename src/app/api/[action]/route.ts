import { cookies } from "next/headers";
import { after } from "next/server";
import { uiLanguage, uiLanguageCookie } from "@/lib/ui-language";
import { randomBytes } from "node:crypto";
import { deleteRemovedRounds, removalScope, removeData } from "@/lib/data-removal";
import { transaction } from "@/lib/database";
import {
  audit, authenticate, bootstrapAllowed, canManageStaff, changeOwnPassword, createStaff,
  logIn, logOut, manageStaff, origin, readingOrigin, setupKeyMatches, staffSession,
} from "@/lib/auth";
import { editMeter } from "@/lib/meter-details";
import { assignReader, discardReadingDraft, importReaders, prepareLists, revokeList, saveReader, shareReadingList } from "@/lib/readers";
import { queueReadingEmails, saveReadingEmailDraft, sendReadingEmails, updateReadingRecipient } from "@/lib/reading-email";
import { createMeter } from "@/lib/meter-create";
import { dateIso, decimal, importMeters } from "@/lib/meter-import";
import { activeRound, readingProblemLabel, readingProblemMaxLength, requests, setRoundRemoved, status, today, tokenPattern } from "@/lib/rounds";

const token = () => randomBytes(32).toString("base64url");
const redirect = (path: string) => Response.redirect(new URL(path, origin()), 303);
const roundUrl = (round: number) => `/dashboard?round=${round}`;
const maxRequestBytes = 12 * 1024 * 1024;
const invalid = (message: string) => new Response(message, { status: 400 });
const anonymousActions = new Set(["login", "setup", "submit"]);
const adminActions = new Set(["import", "meter-create", "meter-edit", "reader-import", "reader-save", "reader-assign", "delivery-revoke", "round-remove", "round-restore", "round-delete", "data-remove", "reopen", "correct", "staff-create", "staff-manage"]);
const denied = () => new Response("Keine Berechtigung", { status: 403 });
const attempts = new Map<string, { count: number; until: number }>();

function limited(key: string) {
  const now = Date.now();
  for (const [ip, entry] of attempts) if (entry.until <= now) attempts.delete(ip);
  const entry = attempts.get(key) ?? { count: 0, until: now + 60_000 };
  if (entry.count >= 8) return true;
  if (attempts.size >= 1000 && !attempts.has(key)) return true;
  attempts.set(key, { ...entry, count: entry.count + 1 });
  return false;
}

type Context = { params: Promise<{ action: string }> };
export async function POST(request: Request, { params }: Context) {
  const { action } = await params;
  const requestOrigin = request.headers.get("origin");
  const allowedOrigin = action === "submit" && requestOrigin === readingOrigin() ? readingOrigin() : origin();
  if (requestOrigin !== allowedOrigin) return new Response("Unzulässige Anfrage", { status: 403 });
  const staff = anonymousActions.has(action) ? null : await staffSession();
  if (!anonymousActions.has(action) && !staff) return redirect("/login");
  if (staff?.must_change && !["password", "logout"].includes(action)) return redirect("/account");
  if (adminActions.has(action) && !canManageStaff(staff)) return denied();
  if (action === "logout") {
    await logOut();
    return redirect("/login");
  }
  const length = Number(request.headers.get("content-length"));
  if (!length || length > maxRequestBytes) return new Response("Datei zu groß", { status: 413 });

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return invalid("Ungültiges Formular");
  }
  const raw = (name: string) => String(form.get(name) ?? "");
  const field = (name: string) => raw(name).trim();
  const id = Number(field("id"));
  const round = Number(field("round"));
  const readingToken = field("token");
  const listToken = field("list");
  const readQuery = new URLSearchParams(tokenPattern.test(listToken) ? { list: listToken } : {});
  if (field("lang") === "en") readQuery.set("lang", "en");
  try {
    switch (action) {
      case "login": {
        const ip = request.headers.get("x-utility-client") ?? "local";
        if (limited(ip)) return redirect("/login?error=1");
        const account = await authenticate(field("username"), raw("password"));
        if (!account || !await logIn(account.id, account.password_hash)) return redirect("/login?error=1");
        attempts.delete(ip);
        return redirect(account.must_change ? "/account" : "/dashboard");
      }
      case "setup": {
        const ip = request.headers.get("x-utility-client") ?? "local";
        if (limited(ip) || !bootstrapAllowed() || !setupKeyMatches(raw("setup_key"))) return redirect("/setup?error=1");
        if (setupKeyMatches(raw("password"))) return invalid("Wählen Sie ein anderes Passwort als den Einrichtungsschlüssel.");
        const account = await createStaff({ username: field("username"), name: field("name"), password: raw("password"), role: "admin" });
        await logIn(account.id);
        return redirect("/dashboard");
      }
      case "password":
        if (!staff) return denied();
        if (raw("password") !== raw("confirm")) return redirect("/account?error=" + encodeURIComponent("Die neuen Passwörter stimmen nicht überein."));
        try {
          await changeOwnPassword(staff, raw("current"), raw("password"));
        } catch (error) {
          return redirect("/account?error=" + encodeURIComponent(error instanceof Error && !("code" in error) ? error.message : "Passwortänderung fehlgeschlagen."));
        }
        return redirect("/login?changed=1");
      case "staff-create":
      case "staff-manage": {
        if (!staff) return denied();
        const role = field("role");
        if (role !== "admin" && role !== "employee") return invalid("Ungültige Rolle.");
        try {
          if (action === "staff-create") {
            await createStaff({ username: field("username"), name: field("name"), password: raw("password"), role, actor: staff.id });
          } else {
            await manageStaff(staff, id, field("operation"), role, raw("password"));
          }
        } catch (error) {
          return redirect("/staff?error=" + encodeURIComponent(error instanceof Error && !("code" in error) ? error.message : "Kontoaktion fehlgeschlagen."));
        }
        return redirect("/staff?saved=1");
      }
      case "ui-language": {
        const language = uiLanguage(field("language"));
        (await cookies()).set(uiLanguageCookie, language, {
          path: "/", sameSite: "lax", httpOnly: true, secure: new URL(origin()).protocol === "https:",
          maxAge: 60 * 60 * 24 * 365,
        });
        return redirect(Number.isSafeInteger(round) && round > 0 ? roundUrl(round) : "/dashboard");
      }
      case "meter-create": {
        if (!staff) return denied();
        try {
          const created = createMeter({
            property: field("property"), propertyNumber: field("propertyNumber"), propertyName: field("propertyName"),
            scope: field("scope"), building: field("building"), unitNumber: field("unitNumber"), unitName: field("unitName"),
            type: field("type"), number: field("number"), name: field("name"), location: field("location"),
          }, staff.id);
          const query = new URLSearchParams({ property: created.property, search: created.number, meterAdded: "1" });
          return redirect(`/dashboard?${query}#zaehlerbestand`);
        } catch (error) {
          const query = new URLSearchParams({
            property: field("property").slice(0, 120),
            error: error instanceof Error && !("code" in error) ? error.message : "Zähler konnte nicht gespeichert werden.",
          });
          return redirect(`/meters/new?${query}`);
        }
      }
      case "reader-import": {
        if (!staff) return denied();
        try {
          const file = form.get("file");
          if (!(file instanceof File) || !file.size || file.size > 2 * 1024 * 1024) {
            throw new Error("Bitte eine CSV-Datei bis 2 MB auswählen.");
          }
          const csv = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
          const { added, skipped } = importReaders(csv, staff.id);
          return redirect(`/readers?added=${added}&skipped=${skipped}#kontakt-import`);
        } catch (error) {
          const message = error instanceof TypeError ? "Bitte speichern Sie die CSV-Datei als UTF-8." :
            error instanceof Error && !("code" in error) ? error.message : "Kontaktimport fehlgeschlagen.";
          return redirect("/readers?" + new URLSearchParams({ error: message }) + "#kontakt-import");
        }
      }
      case "delivery-recipient": {
        if (!staff) return denied();
        try {
          const result = updateReadingRecipient(round, { id, token: field("list"), draftRevision: field("draftRevision") }, Number(field("recipient")), staff.id);
          return Response.json(result);
        } catch (error) {
          return Response.json({ error: error instanceof Error && !("code" in error) ? error.message : "Empfänger konnte nicht gespeichert werden." }, { status: 409 });
        }
      }
      case "meter-edit":
      case "reader-save":
      case "reader-assign":
      case "delivery-discard-draft":
      case "delivery-prepare":
      case "delivery-send":
      case "delivery-email-draft":
      case "delivery-share":
      case "delivery-revoke": {
        if (!staff) return denied();
        const target = action.startsWith("delivery-") ? `/rounds/${round}/delivery` :
          id && action !== "reader-save" ? `/meters/${id}` : "/readers";
        try {
          if (action === "meter-edit") editMeter(id, {
            building: field("building"), unit_number: field("unitNumber"), unit_name: field("unitName"),
            type: field("type"), number: field("number"), name: field("name"), location: field("location"),
          }, staff.id);
          else if (action === "reader-save") saveReader(id, field("name"), field("email"), staff.id);
          else if (action === "reader-assign") assignReader(field("property"), id, Number(field("reader")), staff.id);
          else if (action === "delivery-revoke") {
            if (field("confirm") !== "on") throw new Error("Bitte das Sperren bestätigen.");
            revokeList(round, id, staff.id);
          }
          else if (action === "delivery-send") {
            const queued = queueReadingEmails(round, field("revision"), form.has("id") ? {
              id, token: field("list"), draftRevision: field("draftRevision"),
            } : undefined);
            if (!queued) throw new Error("Keine offenen Ableselisten für den E-Mail-Versand.");
            const actor = staff.id;
            after(() => sendReadingEmails(round, actor));
            return redirect(target + (form.has("id") ? `?queue=1&emailList=${id}#emailversand` : "?queue=1#emailversand"));
          } else if (action === "delivery-email-draft") {
            saveReadingEmailDraft(round, { id, token: field("list"), draftRevision: field("draftRevision") }, form, staff.id);
            return redirect(target + `?emailList=${id}&draftSaved=1#emailversand`);
          } else if (action === "delivery-share") {
            shareReadingList(round, id, staff.id, field("revision"));
            return redirect(target + `?shared=${id}#ableseliste-${id}`);
          } else if (action === "delivery-discard-draft") {
            if (field("confirm") !== "on") throw new Error("Bitte das Auflösen des Entwurfs bestätigen.");
            discardReadingDraft(round, id, staff.id, field("revision"));
            return redirect(target + "?saved=1#empfaenger");
          } else {
            const ids = prepareLists(round, staff.id, form.getAll("request").map(Number), field("revision"));
            return redirect(target + `?created=${ids.length}&emailList=${ids[0]}#emailversand`);
          }
          return redirect(target + "?saved=1");
        } catch (error) {
          const message = error instanceof Error && !("code" in error) ? error.message : "Vorgang fehlgeschlagen.";
          const query = new URLSearchParams({ error: message });
          if (action === "delivery-email-draft" || (action === "delivery-send" && form.has("id"))) {
            query.set("emailList", String(id));
            return redirect(target + "?" + query + "#emailversand");
          }
          return redirect(target + "?" + query);
        }
      }
      case "import": {
        if (!staff) return denied();
        const file = form.get("file");
        if (!(file instanceof File) || !file.size || file.size > 10 * 1024 * 1024) return invalid("Bitte eine CSV-Datei bis 10 MB auswählen.");
        const { meters, added } = importMeters(new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer()),
          (database, count) => audit(database, staff.id, "Zähler importiert", String(count)));
        return redirect(`/dashboard?imported=${meters}&history=${added}`);
      }
      case "data-remove": {
        if (!staff) return denied();
        const scope = removalScope(field("scope"));
        if (!scope) return invalid("Ungültiger Löschbereich.");
        const key = field("key").slice(0, 120);
        const retry = new URLSearchParams({ scope, key });
        try {
          if (field("confirmation") !== "LÖSCHEN") throw new Error("Bitte geben Sie LÖSCHEN zur Bestätigung ein.");
          const backup = removeData(scope, key, raw("expected"), staff.id);
          return redirect("/data?" + new URLSearchParams({ backup }));
        } catch (error) {
          retry.set("error", error instanceof Error && !("code" in error) ? error.message : "Löschen oder Sicherung fehlgeschlagen.");
          return redirect("/data?" + retry);
        }
      }
      case "round-delete": {
        if (!staff) return denied();
        if (!["LÖSCHEN", "DELETE"].includes(field("confirmation"))) {
          return redirect("/dashboard?roundDeleteError=confirmation#ableserunden");
        }
        try {
          const deleted = deleteRemovedRounds(form.getAll("removedRound"), staff.id);
          return redirect(deleted ? "/dashboard?roundChange=deleted#ableserunden" : "/dashboard?roundDeleteError=selection#ableserunden");
        } catch {
          return redirect("/dashboard?roundDeleteError=failed#ableserunden");
        }
      }
      case "round-remove":
      case "round-restore": {
        if (!staff) return denied();
        const remove = action === "round-remove";
        if (remove && field("confirm") !== "on") return invalid("Bitte das Entfernen bestätigen.");
        setRoundRemoved(round, staff.id, remove);
        return redirect(`/dashboard?roundChange=${remove ? "removed" : "restored"}#ableserunden`);
      }
      case "round": {
        if (!staff) return denied();
        const due = dateIso(field("due"));
        const title = field("title");
        const property = field("property");
        const reader = field("reader");
        if (!title || title.length > 120 || due < today()) return invalid("Bitte Titel und gültige Frist eingeben.");
        const created = transaction((database) => {
          const selected = database.prepare("SELECT id FROM meters WHERE property_number=?").all(property);
          if (!selected.length) throw new Error("Für dieses Objekt wurden keine Zähler gefunden.");
          if (reader && (!/^[1-9]\d*$/.test(reader) || !database.prepare("SELECT 1 FROM readers WHERE id=?").get(reader))) {
            throw new Error("Ablesekontakt nicht gefunden.");
          }
          const row = database.prepare("INSERT INTO rounds(title,due,property_number) VALUES (?,?,?) RETURNING id")
            .get(title, due, property) as { id: number };
          if (reader) database.prepare("INSERT INTO round_readers(round_id,reader_id) VALUES (?,?)").run(row.id, reader);
          const add = database.prepare("INSERT INTO requests(round_id,meter_id,token) VALUES (?,?,?)");
          for (const meter of selected) add.run(row.id, meter.id, token());
          audit(database, staff.id, "Ableserunde erstellt", String(row.id));
          return row.id;
        });
        return redirect(roundUrl(created));
      }
      case "submit": {
        if (!tokenPattern.test(readingToken)) return invalid("Ungültiger Link");
        const response = () => Response.redirect(new URL(`/read/${readingToken}${readQuery.size ? "?" + readQuery : ""}`, allowedOrigin), 303);
        const reason = field("problem");
        const isProblem = form.has("problem");
        if (isProblem && (!reason || raw("problem").length > readingProblemMaxLength)) {
          readQuery.set("error", "reason");
          return response();
        }
        const problem = isProblem ? readingProblemLabel(reason) ?? reason : null;
        const value = problem ? null : decimal(field("value"));
        const day = today();
        let readingDate: string | null = null;
        if (!isProblem && form.has("reading_date")) {
          try {
            readingDate = dateIso(field("reading_date"));
            if (readingDate > day || readingDate.startsWith("0000")) throw new Error("Ungültiges Ablesedatum");
          } catch {
            readQuery.set("error", "date");
            return response();
          }
        }
        transaction((database) => {
          const submittedAt = new Date().toISOString();
          const updated = database.prepare(`
            UPDATE requests SET value=?, problem=?, submitted_at=?, reading_date=?
            WHERE token=? AND submitted_at IS NULL AND revoked=0
              AND round_id IN (SELECT id FROM rounds WHERE due>=? AND id NOT IN (SELECT round_id FROM removed_rounds))
            RETURNING id
          `).get(value, problem, submittedAt, readingDate, readingToken, day);
          if (updated) database.prepare(`
            UPDATE reading_lists SET shared_at=? WHERE shared_at IS NULL
            AND id=(SELECT list_id FROM reading_list_requests WHERE request_id=?)
          `).run(submittedAt, updated.id);
        });
        return response();
      }
      case "correct":
      case "reopen": {
        if (!staff) return denied();
        const value = action === "reopen" ? null : decimal(field("value"));
        const reason = field("reason");
        if (!reason || reason.length > 300) return invalid("Bitte einen Korrekturgrund eingeben.");
        transaction((database) => {
          if (!activeRound(round)) throw new Error("Ableserunde nicht gefunden.");
          const old = database.prepare(`
            SELECT q.value,q.problem,q.revoked,r.due FROM requests q JOIN rounds r ON r.id=q.round_id
            WHERE q.id=? AND q.round_id=? AND q.submitted_at IS NOT NULL
          `).get(id, round);
          if (!old) throw new Error("Ablesung nicht gefunden.");
          if (value === null && (String(old.due) < today() || old.revoked)) {
            throw new Error("Die Frist ist abgelaufen oder der Ableselink ist gesperrt.");
          }
          const changedAt = new Date().toISOString();
          database.prepare(`
            INSERT INTO submission_changes(request_id,staff_id,old_value,old_problem,new_value,reason,changed_at)
            VALUES (?,?,?,?,?,?,?)
          `).run(id, staff.id, old.value, old.problem, value, reason, changedAt);
          if (value === null) {
            database.prepare("UPDATE requests SET value=NULL,problem=NULL,submitted_at=NULL,reading_date=NULL WHERE id=?").run(id);
          } else {
            database.prepare("INSERT INTO corrections(request_id,old_value,new_value,reason,changed_at) VALUES (?,?,?,?,?)")
              .run(id, old.value, value, reason, changedAt);
            database.prepare("UPDATE requests SET value=?,problem=NULL WHERE id=?").run(value, id);
          }
          audit(database, staff.id, value === null ? "Ablesung erneut geöffnet" : "Zählerstand korrigiert", String(id));
        });
        return redirect(roundUrl(round));
      }
      case "reissue":
      case "revoke":
        if (!staff) return denied();
        transaction((database) => {
          if (!activeRound(round)) throw new Error("Ableserunde nicht gefunden.");
          const changed = action === "reissue"
            ? database.prepare(`
                UPDATE requests SET token=?,revoked=0 WHERE id=? AND round_id=? AND submitted_at IS NULL
                  AND round_id IN (SELECT id FROM rounds WHERE due>=? AND id NOT IN (SELECT round_id FROM removed_rounds))
              `).run(token(), id, round, today())
            : database.prepare("UPDATE requests SET revoked=1 WHERE id=? AND round_id=? AND submitted_at IS NULL AND revoked=0").run(id, round);
          if (changed.changes) audit(database, staff.id, action === "reissue" ? "Ableselink neu erstellt" : "Ableselink gesperrt", String(id));
        });
        return redirect(roundUrl(round));
      default:
        return new Response(null, { status: 404 });
    }
  } catch (error) {
    if (action === "submit" && tokenPattern.test(readingToken)) {
      readQuery.set("error", "1");
      return Response.redirect(new URL(`/read/${readingToken}?${readQuery}`, allowedOrigin), 303);
    }
    return invalid(error instanceof Error && !("code" in error) ? error.message : "Vorgang fehlgeschlagen.");
  }
}

function csvCell(value: unknown) {
  const text = String(value ?? "");
  const safe = /^[\s]*[=+@-]|^[\t\r\n]/.test(text) ? "'" + text : text;
  return '"' + safe.replaceAll('"', '""') + '"';
}

export async function GET(request: Request, { params }: Context) {
  if ((await params).action !== "export") return new Response(null, { status: 404 });
  const staff = await staffSession();
  if (!staff) return redirect("/login");
  if (staff.must_change) return redirect("/account");
  const round = Number(new URL(request.url).searchParams.get("round"));
  if (!Number.isSafeInteger(round) || round <= 0) return invalid("Ungültige Runde");
  const rows = requests(round);
  if (!rows.length) return new Response(null, { status: 404 });
  const result = [["Objektnummer", "Objekt", "Gebäude", "Einheit", "Zählerart", "Zählernummer", "Frist", "Status", "Stand", "Meldung", "Eingang", "Zählername", "Ablesedatum"]];
  for (const row of rows) result.push([
    row.property_number, row.property_name, row.building, row.unit_number, row.type, row.number,
    row.due, status(row), row.value?.replace(".", ",") ?? "", row.problem ?? "", row.submitted_at ?? "", row.name, row.reading_date ?? "",
  ]);
  return new Response("\uFEFF" + result.map((row) => row.map(csvCell).join(";")).join("\r\n"), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8", "Cache-Control": "no-store",
      "Content-Disposition": `attachment; filename="pimo-ableserunde-${round}.csv"`,
    },
  });
}
