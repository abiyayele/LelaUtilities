"use client";

import { useState } from "react";
import { uiText, type UiLanguage } from "@/lib/ui-language";

type Props = {
  properties: { property_number: string; name: string; total: number; reader_id: number | null }[];
  contacts: { id: number; name: string; email: string }[];
  initialProperty: string;
  day: string;
  language: UiLanguage;
};

export default function RoundForm({ properties, contacts, initialProperty, day, language }: Props) {
  const [property, setProperty] = useState(initialProperty);
  const [reader, setReader] = useState("");
  const t = uiText(language);
  const defaultReaderId = properties.find((item) => item.property_number === property)?.reader_id;
  const preferred = contacts.find(({ id }) => id === defaultReaderId);
  return <form action="/api/round" method="post">
    <label>{t("Objekt", "Property")}<select name="property" value={property} onChange={(event) => {
      setProperty(event.target.value);
      setReader("");
    }}>
      {properties.map((item) => <option key={item.property_number} value={item.property_number}>{item.name} · {item.total} {t("Zähler", "meters")}</option>)}
    </select></label>
    <label>{t("Ablesekontakt", "Reader")}<select name="reader" value={reader} onChange={(event) => setReader(event.target.value)}>
      <option value="">{preferred ? `${preferred.name} · ${t("Objektzuweisung", "Property default")}` : t("Kein Objektkontakt", "No property reader")}</option>
      {contacts.map(({ id, name, email }) => <option key={id} value={id}>{email ? `${name} · ${email}` : name}</option>)}
    </select></label>
    <label>{t("Titel", "Title")}<input name="title" placeholder={t("Jahresablesung", "Annual reading")} maxLength={120} required /></label>
    <label>{t("Ablesefrist", "Reading deadline")}<input type="date" name="due" min={day} required /></label>
    <button>{t("Runde erstellen", "Create round")}</button>
  </form>;
}
