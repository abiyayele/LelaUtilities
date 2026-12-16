"use client";

import { useEffect, useId, useRef, useState } from "react";
import { uiText, type UiLanguage } from "@/lib/ui-language";

type Props = {
  properties: { property_number: string; name: string; total: number; reader_id: number | null }[];
  contacts: { id: number; name: string; email: string }[];
  initialProperty: string;
  day: string;
  language: UiLanguage;
};

type Option = { value: string; label: string; keywords?: string };

function searchKey(value: string) {
  return value.toLowerCase().replace(/ß/g, "ss").normalize("NFD").replace(/\p{M}/gu, "");
}

function SearchableSelect({ name, label, placeholder, options, value, onChange, language }: {
  name: string; label: string; placeholder: string; options: Option[];
  value: string; onChange: (value: string) => void; language: UiLanguage;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const fieldId = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const firstOption = useRef<HTMLButtonElement>(null);
  const t = uiText(language);
  const selectedLabel = options.find((option) => option.value === value)?.label;
  const words = searchKey(search).trim().split(/\s+/).filter(Boolean);
  const matches = options.filter((option) =>
    words.every((word) => searchKey(`${option.label} ${option.keywords ?? ""}`).includes(word)));

  useEffect(() => {
    if (open) input.current?.focus();
  }, [open]);

  function close() {
    setOpen(false);
    setSearch("");
  }

  return <div className="searchable-select" onBlur={(event) => {
    if (!event.currentTarget.contains(event.relatedTarget)) close();
  }} onKeyDown={(event) => {
    if (open && event.key === "Escape") {
      event.preventDefault();
      close();
      trigger.current?.focus();
    }
  }}>
    <label htmlFor={fieldId}>{label}</label>
    <input type="hidden" name={name} value={value} />
    <button id={fieldId} ref={trigger} type="button" className="searchable-trigger" title={selectedLabel} aria-expanded={open} aria-controls={open ? `${fieldId}-choices` : undefined}
      onClick={() => open ? close() : setOpen(true)}>
      <span>{selectedLabel ?? placeholder}</span><span aria-hidden="true">▾</span>
    </button>
    {open && <div id={`${fieldId}-choices`} className="searchable-menu">
      <input ref={input} type="search" aria-label={placeholder} placeholder={placeholder} value={search}
        onChange={(event) => setSearch(event.target.value)} onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === "ArrowDown") {
            event.preventDefault();
            firstOption.current?.focus();
          }
        }} />
      <div className="searchable-options">
        {matches.map((option, index) => <button key={option.value} ref={index === 0 ? firstOption : undefined}
          type="button" aria-pressed={option.value === value} onClick={() => {
            onChange(option.value);
            close();
            trigger.current?.focus();
          }}>{option.label}</button>)}
        {!matches.length && <span className="meta" role="status">{t("Keine Treffer", "No matches")}</span>}
      </div>
    </div>}
  </div>;
}

export default function RoundForm({ properties, contacts, initialProperty, day, language }: Props) {
  const [property, setProperty] = useState(initialProperty);
  const [reader, setReader] = useState("");
  const t = uiText(language);
  const defaultReaderId = properties.find((item) => item.property_number === property)?.reader_id;
  const preferred = contacts.find(({ id }) => id === defaultReaderId);
  return <form className="round-booking-fields" action="/api/round" method="post">
    <SearchableSelect name="property" label={t("Objekt", "Property")} placeholder={t("Objekt suchen", "Search properties")}
      language={language} value={property} onChange={(value) => {
        if (value !== property) {
          setProperty(value);
          setReader("");
        }
      }}
      options={properties.map((item) => ({
        value: item.property_number, label: `${item.name} · ${item.total} ${t("Zähler", "meters")}`, keywords: item.property_number,
      }))} />
    <SearchableSelect name="reader" label={t("Ablesekontakt", "Reader")} placeholder={t("Ablesekontakt suchen", "Search readers")}
      language={language} value={reader} onChange={setReader}
      options={[
        { value: "", label: preferred ? `${preferred.name} · ${t("Objektzuweisung", "Property default")}` : t("Kein Objektkontakt", "No property reader"), keywords: preferred?.email },
        ...contacts.map(({ id, name, email }) => ({ value: String(id), label: email ? `${name} · ${email}` : name })),
      ]} />
    <label>{t("Titel der Runde", "Round title")}<input name="title" placeholder={t("Jahresablesung", "Annual reading")} maxLength={120} required /></label>
    <label>{t("Ablesefrist", "Reading deadline")}<input type="date" name="due" min={day} required /></label>
    <button>{t("Runde erstellen", "Create round")}</button>
  </form>;
}
