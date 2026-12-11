"use client";

import Image from "next/image";
import Link from "next/link";
import { useState, useSyncExternalStore } from "react";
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
  toggle: "M4 5h16v14H4z M9 5v14m7-10-3 3 3 3",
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
  const hash = useSyncExternalStore(subscribeToHash, () => window.location.hash, () => "");
  const activeSection = sectionsByHash[hash] ?? selectedSection;
  const t = uiText(language);
  const toggleLabel = collapsed ? t("Menü ausklappen", "Expand sidebar") : t("Menü einklappen", "Collapse sidebar");
  const initials = name.trim().split(/\s+/).slice(0, 2).map((part) => Array.from(part)[0]).join("").toUpperCase();
  const mainLinks = [
    { icon: "overview", href: "/dashboard", label: t("Übersicht", "Overview") },
    { icon: "rounds", href: "#ableserunden", label: t("Ableserunden", "Reading rounds") },
    { icon: "meters", href: "#zaehlerbestand", label: t("Zählerbestand", "Meter inventory") },
  ] as const;
  const adminLinks = [
    { icon: "upload", href: "#import", label: t("CSV-Import", "CSV import") },
    { icon: "contacts", href: "/readers", label: t("Ablesekontakte", "Reading contacts") },
    { icon: "team", href: "/staff", label: t("Teamkonten", "Team accounts") },
    { icon: "data", href: "/data", label: t("Datenverwaltung", "Data management") },
  ] as const;

  function renderLink({ icon, href, label }: { icon: keyof typeof icons; href: string; label: string }) {
    return <a key={href} href={href} className="sidebar-link" aria-label={label} title={collapsed ? label : undefined}
      aria-current={activeSection === icon ? (href.startsWith("#") ? "location" : "page") : undefined}>
      <Icon name={icon} /><span className="sidebar-copy">{label}</span>
    </a>;
  }

  function toggle() {
    const next = !collapsed;
    setCollapsed(next);
    document.cookie = `pimo_sidebar=${next ? "collapsed" : "expanded"}; Path=/dashboard; Max-Age=31536000; SameSite=Lax`;
  }

  return <aside className="sidebar" data-collapsed={collapsed}>
    <div className="sidebar-top">
      <Link href="/dashboard" className="staff-brand" aria-label={t("Petersen Immobilien Management – Zählerablesung", "Petersen Immobilien Management – Meter readings")}>
        <Image src="/petersen-logo.png" alt="" width={520} height={145} className="sidebar-logo" unoptimized />
        <Image src="/petersen-mark.png" alt="" width={73} height={145} className="sidebar-mark" unoptimized />
        <small className="sidebar-copy">{t("Zählerablesung", "Meter readings")}</small>
      </Link>
      <button type="button" className="sidebar-toggle" onClick={toggle} aria-controls="sidebar-content"
        aria-expanded={!collapsed} aria-label={toggleLabel} title={toggleLabel}>
        <Icon name="toggle" />
      </button>
    </div>
    <div id="sidebar-content" className="sidebar-content">
      <nav className="sidebar-nav" aria-label={t("Hauptnavigation", "Main navigation")}>
        <div className="sidebar-group">{mainLinks.map(renderLink)}</div>
        {isAdmin && <div className="sidebar-group sidebar-admin">
          <p className="sidebar-copy">{t("Verwaltung", "Administration")}</p>
          {adminLinks.map(renderLink)}
        </div>}
      </nav>
      <div className="sidebar-footer">
        <Link href="/account" className="sidebar-profile" aria-label={t("Mein Konto", "My account")} title={name}>
          <span className="sidebar-avatar" aria-hidden="true">{initials || <Icon name="account" />}</span>
          <span className="sidebar-copy"><strong>{name}</strong><small>{role}</small></span>
        </Link>
        <form method="post" action="/api/logout">
          <button className="sidebar-link" aria-label={t("Abmelden", "Sign out")} title={collapsed ? t("Abmelden", "Sign out") : undefined}>
            <Icon name="logout" /><span className="sidebar-copy">{t("Abmelden", "Sign out")}</span>
          </button>
        </form>
      </div>
    </div>
  </aside>;
}
