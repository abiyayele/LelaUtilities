"use client";

import { useEffect, useId, useRef, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { defaultReadingEmailDraft, readingEmailLimits, readingEmailMessage, type ReadingEmailDraft, type ReadingEmailMeter } from "@/lib/reading-email-template";

type Group = {
  id: number;
  readerId: number;
  recipientEditable: boolean;
  name: string;
  email: string;
  token: string;
  numbers: string[];
  meters: ReadingEmailMeter[];
  status: string;
  pending: boolean;
  sent: boolean;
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

export default function EmailWorkspace({ groups, round, revision, initialList, sendable, smtpReady, notice, contacts }: {
  groups: Group[];
  contacts: { id: number; name: string; email: string }[];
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
  const [savingRecipient, setSavingRecipient] = useState(false);
  const [refreshingRecipient, startRecipientRefresh] = useTransition();
  const [recipientError, setRecipientError] = useState("");
  const [expectedRecipientRevision, setExpectedRecipientRevision] = useState("");
  const recipientLock = useRef(false);
  const [contactSearch, setContactSearch] = useState("");
  const [contactOpen, setContactOpen] = useState(false);
  const contactFieldId = useId();
  const contactTrigger = useRef<HTMLButtonElement>(null);
  const contactInput = useRef<HTMLInputElement>(null);
  const firstContact = useRef<HTMLButtonElement>(null);
  const note = useRef<HTMLTextAreaElement>(null);
  const group = groups.find((item) => item.id === selectedId) ?? first;
  const baseline = initialDraft(group);
  const recipient = { id: group.readerId, name: group.name, email: group.email };
  const recipientId = recipient.id;
  const waitingForRecipient = Boolean(expectedRecipientRevision && expectedRecipientRevision !== group.draftRevision);
  const busy = savingRecipient || refreshingRecipient || waitingForRecipient;
  const dirty = Object.keys(labels).some((key) => draft[key as keyof ReadingEmailDraft] !== baseline[key as keyof ReadingEmailDraft]);
  const searchWords = contactSearch.toLowerCase().trim().split(/\s+/).filter(Boolean);
  const matchingContacts = contacts.filter((contact) => searchWords.every((word) =>
    (contact.name + " " + contact.email).toLowerCase().includes(word)));
  const router = useRouter();
  useEffect(() => {
    if (expectedRecipientRevision && expectedRecipientRevision === group.draftRevision) {
      recipientLock.current = false;
      setExpectedRecipientRevision("");
    }
  }, [expectedRecipientRevision, group.draftRevision]);
  useEffect(() => {
    if (contactOpen) contactInput.current?.focus();
  }, [contactOpen]);
  function closeContacts() {
    setContactOpen(false);
    setContactSearch("");
  }
  const pending = groups.some((item) => item.pending);
  useEffect(() => {
    if (!pending || dirty || busy) return;
    const timer = window.setInterval(() => router.refresh(), 2500);
    return () => window.clearInterval(timer);
  }, [pending, dirty, busy, router]);
  const preview = readingEmailMessage(draft, round, "#", group.id, {
    logo: "/petersen-logo.png", qr: group.previewQr,
  }, group.meters);
  const sendLabel = group.status === "E-Mail wartet auf Versand" ? "Versand fortsetzen" : "E-Mail senden";

  function select(next: Group) {
    if (busy || next.id === group.id) return;
    setSelectedId(next.id);
    setDraft(initialDraft(next));
    setRecipientError("");
    closeContacts();
  }

  async function changeRecipient(id: number) {
    const next = contacts.find((contact) => contact.id === id);
    if (!next || busy || recipientLock.current || !group.recipientEditable) return;
    if (next.id === recipient.id && next.name === recipient.name && next.email === recipient.email && draft.greeting === defaultReadingEmailDraft(next.name).greeting && baseline.greeting === draft.greeting) return;
    recipientLock.current = true;
    setSavingRecipient(true);
    setRecipientError("");
    try {
      const body = new URLSearchParams({ round: String(round.id), id: String(group.id), list: group.token, draftRevision: group.draftRevision, recipient: String(id) });
      const response = await fetch("/api/delivery-recipient", { method: "POST", body, credentials: "same-origin", redirect: "error" });
      const result = await response.json();
      if (!response.ok || typeof result.draftRevision !== "string" || typeof result.name !== "string" || typeof result.greeting !== "string") {
        throw new Error(result.error || "Empfänger konnte nicht gespeichert werden.");
      }
      setDraft((current) => ({ ...current, greeting: result.greeting }));
      setExpectedRecipientRevision(result.draftRevision);
      startRecipientRefresh(() => router.refresh());
    } catch (error) {
      recipientLock.current = false;
      setRecipientError(error instanceof Error ? error.message : "Empfänger konnte nicht gespeichert werden.");
    } finally {
      setSavingRecipient(false);
    }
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
      {smtpReady && sendable > 0 && <form action="/api/delivery-send" method="post" onSubmit={(event) => { if (busy || dirty) event.preventDefault(); }}>
        <input type="hidden" name="round" value={round.id} />
        <input type="hidden" name="revision" value={revision} />
        <button className="secondary" disabled={dirty || busy}>{sendable === 1 ? "Einladung senden" : "Einladungen senden"}</button>
      </form>}
    </div>
    {notice}
    {!smtpReady && <p className="meta">Direktversand benötigt SMTP und eine öffentliche HTTPS-Leseadresse.</p>}
    {dirty && <p className="notice" role="status">Speichern oder verwerfen Sie die Änderungen vor dem Listenwechsel oder Versand.</p>}
    <div className="email-workspace">
      <section className="email-workspace-card" aria-labelledby="email-edit-title">
        <h3 id="email-edit-title">{group.editable ? "E-Mail bearbeiten" : "E-Mail"}</h3>
        {!group.recipientEditable && <p className="email-recipient"><strong>Empfänger</strong> {group.name}{group.email && <> · {group.email}</>}</p>}
        <form action="/api/delivery-email-draft" method="post" className="email-draft-form" onSubmit={(event) => { if (busy) event.preventDefault(); }}>
          <input type="hidden" name="round" value={round.id} />
          <input type="hidden" name="id" value={group.id} />
          <input type="hidden" name="list" value={group.token} />
          <input type="hidden" name="draftRevision" value={group.draftRevision} />
          {group.recipientEditable && <>
            <div className="searchable-select" onBlur={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget)) closeContacts();
            }} onKeyDown={(event) => {
              if (contactOpen && event.key === "Escape") {
                event.preventDefault();
                closeContacts();
                contactTrigger.current?.focus();
              }
            }}>
              <label htmlFor={contactFieldId}>Empfänger</label>
              <button id={contactFieldId} ref={contactTrigger} type="button" className="searchable-trigger" disabled={busy}
                title={recipient.name + " · " + recipient.email} aria-expanded={contactOpen}
                aria-controls={contactOpen ? contactFieldId + "-choices" : undefined}
                onClick={() => contactOpen ? closeContacts() : setContactOpen(true)}>
                <span key={JSON.stringify([recipient.id, recipient.name, recipient.email])} translate="no">{recipient.name} · {recipient.email || "E-Mail fehlt"}</span><span aria-hidden="true">▾</span>
              </button>
              {contactOpen && <div id={contactFieldId + "-choices"} className="searchable-menu">
                <input ref={contactInput} type="search" aria-label="Kontakt suchen" placeholder="Name oder E-Mail suchen"
                  value={contactSearch} onChange={(event) => setContactSearch(event.target.value)} onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === "ArrowDown") {
                      event.preventDefault();
                      firstContact.current?.focus();
                    }
                  }} />
                <div className="searchable-options">
                  {matchingContacts.slice(0, 50).map((contact, index) => <button key={contact.id}
                    ref={index === 0 ? firstContact : undefined} type="button" aria-pressed={contact.id === recipientId}
                    onClick={() => {
                      changeRecipient(contact.id);
                      closeContacts();
                      contactTrigger.current?.focus();
                    }}>{contact.name} · {contact.email}</button>)}
                  {!matchingContacts.length && <span className="meta" role="status">Keine Treffer</span>}
                  {matchingContacts.length > 50 && <span className="meta">50 von {matchingContacts.length} Kontakten · Suche eingrenzen</span>}
                </div>
              </div>}
            </div>
            {busy && <p className="meta" role="status">Empfänger wird gespeichert …</p>}
            {recipientError && <p className="notice" role="alert">{recipientError}</p>}
            {waitingForRecipient && !savingRecipient && !refreshingRecipient && <button type="button" className="secondary" onClick={() => startRecipientRefresh(() => router.refresh())}>Empfängerstatus erneut laden</button>}
          </>}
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
              <button type="button" className="secondary" onClick={() => setDraft(defaultReadingEmailDraft(group.recipientEditable ? recipient.name : group.name))}>Standard wiederherstellen</button>
              {dirty && <button type="button" className="secondary" onClick={() => { setDraft(baseline); closeContacts(); }}>Änderungen verwerfen</button>}
              <button disabled={!dirty || busy}>Entwurf speichern</button>
            </div>
          </>}
        </form>
        {group.sent && <p className="email-sent" role="status">✓ Erfolgreich versandt</p>}
        {smtpReady && group.canSend && <form action="/api/delivery-send" method="post" onSubmit={(event) => { if (busy || dirty) event.preventDefault(); }} className="email-list-send">
          <input type="hidden" name="round" value={round.id} />
          <input type="hidden" name="id" value={group.id} />
          <input type="hidden" name="list" value={group.token} />
          <input type="hidden" name="revision" value={revision} />
          <input type="hidden" name="draftRevision" value={group.draftRevision} />
          <button disabled={dirty || busy}>{sendLabel}</button>
        </form>}
      </section>
      <section className="email-workspace-card email-preview" aria-labelledby="email-preview-title">
        <h3 id="email-preview-title">Live-Vorschau</h3>
        <p className="meta">An: <span key={JSON.stringify([group.readerId, group.name, group.email])} translate="no">{group.name} · {group.email}</span></p>
        <p className="email-preview-subject">{preview.subject}</p>
        <iframe title="E-Mail-Vorschau" sandbox="" srcDoc={preview.html} />
        {group.sampleQr && <p className="meta">Beispiel-QR. Beim Versand wird der QR-Code für diese Ableseliste eingesetzt.</p>}
      </section>
    </div>
    <section className="email-workspace-card email-saved-lists" aria-labelledby="email-lists-title">
      <h3 id="email-lists-title">Gespeicherte Ableselisten</h3>
      <label>Ableseliste auswählen
        <select value={group.id} disabled={dirty || busy} onChange={(event) => {
          const next = groups.find((item) => item.id === Number(event.target.value));
          if (next) select(next);
        }}>
          {groups.map((item) => <option key={item.id} value={item.id}>Liste {item.id} · {item.name} · {item.numbers.length} Zähler · {item.status}</option>)}
        </select>
      </label>
      <div className="table email-saved-table"><table>
        <thead><tr><th>Liste</th><th>Empfänger</th><th>Zähler</th><th>Status</th></tr></thead>
        <tbody>{groups.map((item) => <tr key={item.id}>
          <td><button type="button" className="secondary" aria-pressed={item.id === group.id} disabled={busy || (dirty && item.id !== group.id)} onClick={() => select(item)}>Liste {item.id}</button></td>
          <td><span key={JSON.stringify([item.readerId, item.name, item.email])} translate="no">{item.name}{item.email && <small className="muted-block">{item.email}</small>}</span></td>
          <td>{item.numbers.length}</td>
          <td aria-live={item.id === group.id ? "polite" : undefined}>{item.sent ? <span className="email-sent">✓ {item.status}</span> : item.status}</td>
        </tr>)}</tbody>
      </table></div>
      <h4>Zähler in Liste {group.id}</h4>
      <ul className="email-meter-numbers">{group.numbers.map((number, index) => <li key={index}>{number}</li>)}</ul>
      {!dirty && !busy && group.sharingControls}
    </section>
  </section>;
}
