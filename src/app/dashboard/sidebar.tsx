"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { uiText, type UiLanguage } from "@/lib/ui-language";

const icons = {
  overview: "M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z",
  rounds: "M5 5h14v16H5z M3 9h4m-4 5h4m-4 4h4m3-8h6m-6 4h6m-6 4h4",
  meters: "M4 19a9 9 0 1 1 16 0z M12 14l4-4 M7 12l1 1m4-6v2m5 4 1-1",
  upload: "M12 16V4m-4 4 4-4 4 4M4 16v4h16v-4",
  contacts: "M5 4h15v16H5z M3 8h4m-4 4h4m-4 4h4 M13 11a2 2 0 1 0 0-4 2 2 0 0 0 0 4zm-4 6a4 4 0 0 1 8 0",
  team: "M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zm-6 8a6 6 0 0 1 12 0m2-14a3 3 0 0 1 0 6m1 3a5 5 0 0 1 3 5",
  data: "M20 6c0 2-3.6 3-8 3s-8-1-8-3 3.6-3 8-3 8 1 8 3zm0 0v12c0 2-3.6 3-8 3s-8-1-8-3V6m0 6c0 2 3.6 3 8 3s8-1 8-3",
  account: "M12 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zm-7 9a7 7 0 0 1 14 0",
  logout: "M10 4H4v16h6m4-12 4 4-4 4m-5-4h11",
  toggle: "M5 8l4 4-4 4m7-8 4 4-4 4",
  more: "M4 12h.01M12 12h.01M20 12h.01",
};

function Icon({ name }: { name: keyof typeof icons }) {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={icons[name]} />
  </svg>;
}

function subscribeToHash(callback: () => void) {
  window.addEventListener("hashchange", callback);
  return () => window.removeEventListener("hashchange", callback);
}

const sectionsByHash: Partial<Record<string, string>> = {
  "#ableserunden": "rounds", "#rundendetails": "rounds", "#zaehlerbestand": "meters", "#import": "upload",
};

type Props = {
  language: UiLanguage;
  isAdmin: boolean;
  name: string;
  role: string;
  selectedSection: "overview" | "rounds" | "meters";
  initiallyCollapsed: boolean;
};

export default function Sidebar({ language, isAdmin, name, role, selectedSection, initiallyCollapsed }: Props) {
  const [collapsed, setCollapsed] = useState(initiallyCollapsed);
  const more = useRef<HTMLDetailsElement>(null);
  const moreTrigger = useRef<HTMLElement>(null);
  const hash = useSyncExternalStore(subscribeToHash, () => window.location.hash, () => "");
  const activeSection = sectionsByHash[hash] ?? selectedSection;
  const t = uiText(language);
  const toggleLabel = collapsed ? t("Menü ausklappen", "Expand sidebar") : t("Menü einklappen", "Collapse sidebar");
  const moreLabel = t("Mehr", "More");
  const mainLinks = [
    { icon: "overview", href: "/dashboard", label: t("Übersicht", "Overview") },
    { icon: "rounds", href: "#ableserunden", label: t("Ableserunden", "Reading rounds") },
    { icon: "meters", href: "#zaehlerbestand", label: t("Zählerbestand", "Meter inventory"), shortLabel: t("Zähler", "Meters") },
  ] as const;
  const adminLinks = [
    { icon: "upload", href: "#import", label: t("CSV-Import", "CSV import") },
    { icon: "contacts", href: "/readers", label: t("Ablesekontakte", "Reading contacts") },
    { icon: "team", href: "/staff", label: t("Teamkonten", "Team accounts") },
    { icon: "data", href: "/data", label: t("Datenverwaltung", "Data management") },
  ] as const;

  useEffect(() => {
    function dismiss(event: PointerEvent) {
      if (more.current?.open && event.target instanceof Node && !more.current.contains(event.target)) {
        more.current.open = false;
      }
    }
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, []);

  function renderLink({ icon, href, label, shortLabel = label }: { icon: keyof typeof icons; href: string; label: string; shortLabel?: string }) {
    return <a key={href} href={href} className="sidebar-link" aria-label={label}
      onClick={() => { if (more.current) more.current.open = false; }}
      aria-current={activeSection === icon ? (href.startsWith("#") ? "location" : "page") : undefined}>
      <Icon name={icon} /><span className="sidebar-copy" aria-hidden="true">{label}</span>
      <span className="sidebar-mobile-label" aria-hidden="true">{shortLabel}</span>
    </a>;
  }

  function toggle() {
    const next = !collapsed;
    setCollapsed(next);
    document.cookie = `pimo_sidebar=${next ? "collapsed" : "expanded"}; Path=/dashboard; Max-Age=31536000; SameSite=Lax`;
  }

  return <aside className="sidebar no-print" data-collapsed={collapsed}>
    <nav id="sidebar-content" className="sidebar-nav" aria-label={t("Hauptnavigation", "Main navigation")}>
      {mainLinks.map(renderLink)}
      <details className="sidebar-more" ref={more} onKeyDown={(event) => {
        if (event.key === "Escape" && more.current?.open) {
          more.current.open = false;
          moreTrigger.current?.focus();
        }
      }}>
        <summary ref={moreTrigger} className="sidebar-link" aria-label={moreLabel} data-active={activeSection === "upload"}>
          <Icon name="more" /><span className="sidebar-copy" aria-hidden="true">{moreLabel}</span>
          <span className="sidebar-mobile-label" aria-hidden="true">{moreLabel}</span>
        </summary>
        <div className="sidebar-menu">
          <div className="sidebar-identity"><strong>{name}</strong><small>{role}</small></div>
          {renderLink({ icon: "account", href: "/account", label: t("Mein Konto", "My account") })}
          {isAdmin && <div className="sidebar-admin">
            <p>{t("Verwaltung", "Administration")}</p>
            {adminLinks.map(renderLink)}
          </div>}
          <form method="post" action="/api/logout">
            <button className="sidebar-link"><Icon name="logout" />{t("Abmelden", "Sign out")}</button>
          </form>
        </div>
      </details>
      <button type="button" className="sidebar-link sidebar-toggle" onClick={toggle} aria-controls="sidebar-content"
        aria-expanded={!collapsed} aria-label={toggleLabel} title={toggleLabel}>
        <Icon name="toggle" /><span className="sidebar-copy" aria-hidden="true">{toggleLabel}</span>
      </button>
    </nav>
  </aside>;
}
