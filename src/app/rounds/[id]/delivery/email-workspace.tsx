"use client";

import { useRef, useState, type ReactNode } from "react";
import { defaultReadingEmailDraft, readingEmailLimits, readingEmailMessage, type ReadingEmailDraft } from "@/lib/reading-email-template";

type Group = {
  id: number;
  name: string;
  email: string;
  token: string;
  numbers: string[];
  status: string;
  draft: ReadingEmailDraft | null;
  draftRevision: string;
  editable: boolean;
  canSend: boolean;
  previewQr: string;
  sampleQr: boolean;
  sharingControls: ReactNode;
};

const labels: Record<keyof ReadingEmailDraft, string> = {
  subject: "Betreff", greeting: "Anrede", message: "Nachricht", note: "Zusätzlicher Hinweis", signature: "Signatur",
};

function initialDraft(group: Group) {
  return group.draft ?? defaultReadingEmailDraft(group.name);
}

export default function EmailWorkspace({ groups, round, revision, initialList, sendable, smtpReady, notice }: {
  groups: Group[];
  round: { id: number; title: string; due: string; property_name: string };
  revision: string;
  initialList: number;
  sendable: number;
  smtpReady: boolean;
  notice?: ReactNode;
}) {
  const first = groups.find((group) => group.id === initialList) ?? groups[0];
  const [selectedId, setSelectedId] = useState(first.id);
  const [draft, setDraft] = useState(() => initialDraft(first));
  const note = useRef<HTMLTextAreaElement>(null);
  const group = groups.find((item) => item.id === selectedId) ?? first;
  const baseline = initialDraft(group);
  const dirty = Object.keys(labels).some((key) => draft[key as keyof ReadingEmailDraft] !== baseline[key as keyof ReadingEmailDraft]);
  const preview = readingEmailMessage(draft, round, "#", group.id, {
    logo: "/petersen-logo.png", qr: group.previewQr,
  });
  const sendLabel = group.status === "E-Mail wartet auf Versand" ? "Versand fortsetzen" : "E-Mail senden";

  function select(next: Group) {
    if (next.id === group.id) return;
    setSelectedId(next.id);
    setDraft(initialDraft(next));
  }

  function change(key: keyof ReadingEmailDraft, value: string) {
    setDraft((current) => ({ ...current, [key]: value }));
  }

  function insert(value: string) {
    const field = note.current;
    if (!field) return;
    const start = field.selectionStart;
    const end = field.selectionEnd;
    const next = draft.note.slice(0, start) + value + draft.note.slice(end);
    if (next.length > readingEmailLimits.note) return;
    change("note", next);
    requestAnimationFrame(() => { field.focus(); field.setSelectionRange(start + value.length, start + value.length); });
  }

  return <section className="panel" id="emailversand">
    <div className="bar email-workspace-heading">
      <h2>Ableselisten und E-Mail-Versand</h2>
      {smtpReady && sendable > 0 && <form action="/api/delivery-send" method="post">
        <input type="hidden" name="round" value={round.id} />
        <input type="hidden" name="revision" value={revision} />
        <button className="secondary" disabled={dirty}>{sendable} {sendable === 1 ? "Einladung senden" : "Einladungen senden"}</button>
      </form>}
    </div>
    {notice}
    {!smtpReady && <p className="meta">Direktversand benötigt SMTP und eine öffentliche HTTPS-Leseadresse.</p>}
    {dirty && <p className="notice" role="status">Speichern oder verwerfen Sie die Änderungen vor dem Listenwechsel oder Versand.</p>}
    <div className="email-workspace">
      <section className="email-workspace-card" aria-labelledby="email-lists-title">
        <h3 id="email-lists-title">Ableselisten</h3>
        <div className="email-list-options">
          {groups.map((item) => <button key={item.id} type="button" className="email-list-option"
            aria-pressed={item.id === group.id} disabled={dirty && item.id !== group.id} onClick={() => select(item)}>
            <strong>Liste {item.id} · {item.name}</strong>
            <span>{item.numbers.length} Zähler · {item.status}</span>
          </button>)}
        </div>
        <h4>Zähler in Liste {group.id}</h4>
        <ul className="email-meter-numbers">{group.numbers.map((number, index) => <li key={index}>{number}</li>)}</ul>
      </section>
      <section className="email-workspace-card" aria-labelledby="email-edit-title">
        <h3 id="email-edit-title">{group.editable ? "E-Mail bearbeiten" : "E-Mail"}</h3>
        <p className="email-recipient"><strong>Empfänger</strong> {group.name}{group.email && <> · {group.email}</>}</p>
        <form action="/api/delivery-email-draft" method="post" className="email-draft-form">
          <input type="hidden" name="round" value={round.id} />
          <input type="hidden" name="id" value={group.id} />
          <input type="hidden" name="list" value={group.token} />
          <input type="hidden" name="draftRevision" value={group.draftRevision} />
          <label>{labels.subject}<input name="subject" required readOnly={!group.editable} maxLength={readingEmailLimits.subject} value={draft.subject} onChange={(event) => change("subject", event.target.value)} /></label>
          <label>{labels.greeting}<input name="greeting" required readOnly={!group.editable} maxLength={readingEmailLimits.greeting} value={draft.greeting} onChange={(event) => change("greeting", event.target.value)} /></label>
          {(["message", "note", "signature"] as const).map((field) => <label key={field}>{labels[field]}
            <textarea name={field} ref={field === "note" ? note : undefined} required={field !== "note"} readOnly={!group.editable}
              rows={field === "message" ? 4 : 2} maxLength={readingEmailLimits[field]} value={draft[field]}
              onChange={(event) => change(field, event.target.value)} />
          </label>)}
          {group.editable && <>
            <div className="bar email-draft-tools">
              <button type="button" className="secondary" onClick={() => insert("{Objekt}")}>Objekt in Hinweis einsetzen</button>
              <button type="button" className="secondary" onClick={() => insert("{Ablesefrist}")}>Frist in Hinweis einsetzen</button>
            </div>
            <div className="bar email-draft-tools">
              <button type="button" className="secondary" onClick={() => setDraft(defaultReadingEmailDraft(group.name))}>Standard wiederherstellen</button>
              {dirty && <button type="button" className="secondary" onClick={() => setDraft(baseline)}>Änderungen verwerfen</button>}
              <button disabled={!dirty}>Entwurf speichern</button>
            </div>
          </>}
        </form>
        {smtpReady && group.canSend && <form action="/api/delivery-send" method="post" className="email-list-send">
          <input type="hidden" name="round" value={round.id} />
          <input type="hidden" name="id" value={group.id} />
          <input type="hidden" name="list" value={group.token} />
          <input type="hidden" name="revision" value={revision} />
          <input type="hidden" name="draftRevision" value={group.draftRevision} />
          <button disabled={dirty}>{sendLabel}</button>
        </form>}
      </section>
      <section className="email-workspace-card email-preview" aria-labelledby="email-preview-title">
        <h3 id="email-preview-title">Live-Vorschau · Liste {group.id}</h3>
        <p className="email-preview-subject">{preview.subject}</p>
        <iframe title="E-Mail-Vorschau" sandbox="" srcDoc={preview.html} />
        {group.sampleQr && <p className="meta">Beispiel-QR. Beim Versand wird der QR-Code für diese Ableseliste eingesetzt.</p>}
      </section>
    </div>
    {!dirty && group.sharingControls}
  </section>;
}
