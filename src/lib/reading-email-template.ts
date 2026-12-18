export const readingEmailLimits = { subject: 200, greeting: 180, message: 2000, note: 1000, signature: 400 } as const;

export type ReadingEmailDraft = Record<keyof typeof readingEmailLimits, string>;
export type ReadingEmailMeter = { number: string; type: string };
type EmailRound = { title: string; due: string; property_name: string };
const previousStandardMessage = "bitte melden Sie die offenen Zählerstände über Ihre Ableseliste. Eine Anmeldung ist nicht erforderlich.";
const previousStandardSignature = "Vielen Dank\nPetersen Immobilien Management";
const standardMessage = "bitte melden Sie die offenen Zählerstände über Ihre Ableseliste. Eine Anmeldung ist nicht erforderlich.\n\nhiermit möchten wir Sie bitten eine Zählerablesung in dem o.g. Objekt durchzuführen. Die Frist entnehmen Sie der o.a. Liste der gewünschten Ablesungen.\n\nSie können zur Ablesung der Zähler die Werte direkt auf Ihrem Smartphone oder Tablet angeben und absenden.\n\nEs ist keine Registrierung oder Anmeldung notwendig - ein Internetbrowser und diese Email reichen völlig aus.\n\nHinweise:\n\n- Bitte beachten Sie, dass wir aufgrund der Vielzahl der Ablesungen, die Rückmeldung nur über diesen Weg akzeptieren können, bitte senden Sie uns keine Email oder Whatsapp mit den Zählerständen, sondern nur über diese Zählerablesung.\n\n- Sollte die Ablesung aus irgendeinem Grund nicht möglich sein, können Sie unter \"Zählerstand kann nicht abgelesen werden\" uns eine Text Nachricht hinterlassen.\n\n- Sollte sich eine Zählernummer geändert haben, so können Sie ebenfalls über \"Zählerstand kann nicht abgelesen werden\" den Zählerstand und die korrekte Zählernummer an uns übermitteln.\n\n- Bitte beachten Sie, dass Sie die Ablesung auch an jemand anderes delegieren können, in dem Sie den QR-Code oder den Link an einen Dritten Ableser weiterleiten.\n\nVielen Dank für Ihre Kooperation.";
const standardSignature = "Vielen Dank\nPetersen Immobilien Management\n+49 40 328 909 808";

// Refresh untouched standard fields in existing editable drafts; keep custom text.
export function refreshStandardReadingEmailDraft(draft: ReadingEmailDraft): ReadingEmailDraft {
  return {
    ...draft,
    message: draft.message === previousStandardMessage ? standardMessage : draft.message,
    signature: draft.signature === previousStandardSignature ? standardSignature : draft.signature,
  };
}

export function defaultReadingEmailDraft(name: string): ReadingEmailDraft {
  return {
    subject: "Zählerablesung für {Objekt} bis {Ablesefrist}",
    greeting: `Guten Tag ${name},`,
    message: standardMessage,
    note: "",
    signature: standardSignature,
  };
}

function escapeHtml(value: string) {
  const entities: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
  return value.replace(/[&<>"']/g, (character) => entities[character]);
}

function lines(value: string) {
  return escapeHtml(value).replace(/\n/g, "<br>");
}

export function readingEmailMessage(
  draft: ReadingEmailDraft, round: EmailRound, url: string, _listId: number,
  images?: { logo: string; qr: string },
  meters: readonly ReadingEmailMeter[] = [],
) {
  const deadline = round.due.split("-").reverse().join(".");
  const property = round.property_name || round.title;
  const resolve = (text: string) => text.replace(/\{(Objekt|Ablesefrist)\}/g, (_, key: string) =>
    key === "Objekt" ? property : deadline);
  const subject = resolve(draft.subject).replace(/\s+/g, " ").trim();
  const greeting = resolve(draft.greeting);
  const message = resolve(draft.message);
  const note = resolve(draft.note);
  const signature = resolve(draft.signature);
  const link = escapeHtml(url);
  const meterText = meters.length ? ["Zählernummer | Zählerart | Ablesefrist", ...meters.map((meter) => [meter.number, meter.type, deadline].join(" | "))].join("\n") : "Ablesefrist " + deadline;
  const meterRows = meters.map((meter) => `<tr><td style="padding:8px 10px;border-top:1px solid #e1d8eb;overflow-wrap:anywhere;word-break:break-word">${escapeHtml(meter.number)}</td><td style="padding:8px 8px;border-top:1px solid #e1d8eb;overflow-wrap:anywhere;word-break:break-word">${escapeHtml(meter.type)}</td><td align="right" style="padding:8px 10px;border-top:1px solid #e1d8eb;white-space:nowrap">${escapeHtml(deadline)}</td></tr>`).join("");
  return {
    subject,
    text: [`Zählerablesung\n${property}\n${meterText}`, greeting, message, note,
      `Ableseliste öffnen: ${url}`, signature].filter(Boolean).join("\n\n"),
    html: `<!doctype html>
<html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head>
<body style="margin:0;background:#f6f5f2;color:#232323">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f6f5f2">
  <tr><td align="center" style="padding:24px 12px">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px;background:#fff;border:1px solid #e6e0e9;border-radius:15px;font-family:Arial,sans-serif">
      <tr><td style="padding:20px 30px 18px;border-bottom:1px solid #ebe6ee">
        ${images ? `<img src="${escapeHtml(images.logo)}" width="178" alt="Petersen Immobilien Management" style="display:block;max-width:100%;height:auto;border:0">` : "<strong>Petersen Immobilien Management</strong>"}
      </td></tr>
      <tr><td style="padding:23px 30px 25px;color:#232323;font-size:15px;line-height:1.5">
        <h1 style="margin:0 0 4px;font-size:34px;line-height:1.16;letter-spacing:-.7px">Zählerablesung</h1>
        <p style="margin:0 0 14px;color:#535057;font-size:18px">${escapeHtml(property)}</p>
        <table width="100%" cellspacing="0" cellpadding="0" style="background:#f2edf7;border:1px solid #e9e0f0;border-radius:8px;color:#513969;font-size:13px;table-layout:fixed">
          ${meters.length ? `<thead><tr><th scope="col" width="40%" align="left" style="padding:9px 10px;overflow-wrap:anywhere;word-break:break-word">Zählernummer</th><th scope="col" width="30%" align="left" style="padding:9px 8px;overflow-wrap:anywhere;word-break:break-word">Zählerart</th><th scope="col" width="30%" align="right" style="padding:9px 10px;overflow-wrap:anywhere;word-break:break-word">Ablesefrist</th></tr></thead><tbody>${meterRows}</tbody>` : `<tr><th scope="row" align="left" style="padding:9px 13px">Ablesefrist</th><td align="right" style="padding:9px 13px;white-space:nowrap">${escapeHtml(deadline)}</td></tr>`}
        </table>
        <p style="margin:16px 0 4px">${lines(greeting)}</p>
        <p style="margin:0 0 13px;color:#413c46">${lines(message).replace(/(^|<br>)Hinweise:(?=<br>|$)/g, "$1<strong>Hinweise:</strong>")}</p>
        ${note ? `<p style="margin:0 0 13px;color:#413c46">${lines(note)}</p>` : ""}
        <p style="margin:0 0 16px"><a href="${link}" style="display:inline-block;padding:9px 19px;background:#5b4574;color:#fff;text-decoration:none;font-weight:bold;border-radius:7px">Ableseliste öffnen</a></p>
        ${images ? `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#faf9fb;border:1px solid #ebe5ef;border-radius:9px">
          <tr>
            <td width="100" style="padding:8px"><img src="${escapeHtml(images.qr)}" width="100" height="100" alt="QR-Code zur Ableseliste" style="display:block;border:0"></td>
            <td style="padding:8px 12px 8px 6px"><p style="margin:0 0 4px;font-size:15px"><strong>Mit einem anderen Gerät öffnen</strong></p><p style="margin:0;font-size:13px;color:#57515e">Scannen Sie den QR-Code mit Ihrer Kamera, um dieselbe Ableseliste zu öffnen.</p></td>
          </tr>
        </table>` : ""}
        <p style="margin:16px 0 0;font-size:14px;color:#413c46">${signature === standardSignature ? "Vielen Dank<br><strong>Petersen Immobilien Management<br>+49 40 328 909 808</strong>" : signature === previousStandardSignature ? "Vielen Dank<br><strong>Petersen Immobilien Management</strong>" : lines(signature)}</p>
      </td></tr>
    </table>
  </td></tr>
</table>
</body></html>`,
  };
}
