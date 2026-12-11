export type UiLanguage = "de" | "en";
export const uiLanguageCookie = "pimo_ui_language";

export function uiLanguage(value?: string): UiLanguage {
  return value === "en" ? "en" : "de";
}

export function uiText(language: UiLanguage) {
  return (german: string, english: string) => language === "en" ? english : german;
}

const statuses: Record<string, string> = {
  Offen: "Open", Erledigt: "Submitted", Überfällig: "Overdue",
  "Nicht ablesbar": "Could not read", Gesperrt: "Link disabled",
  "Zähler nicht zugänglich": "Meter inaccessible",
  "Zähler nicht auffindbar": "Meter not found",
  "Anzeige nicht lesbar": "Display unreadable",
};

export function readingLabel(value: string, language: UiLanguage) {
  return language === "en" && Object.hasOwn(statuses, value) ? statuses[value] : value;
}

export function readingDate(value: string, language: UiLanguage) {
  return new Intl.DateTimeFormat(language === "en" ? "en-GB" : "de-DE", {
    dateStyle: "medium", timeZone: "UTC",
  }).format(new Date(value + "T00:00:00Z"));
}
