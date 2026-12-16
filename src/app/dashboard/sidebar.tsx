"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import Image from "next/image";
import Brand from "@/app/brand";
import { uiText, type UiLanguage } from "@/lib/ui-language";

const icons = {
  overview: "M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z",
  create: "M12 5v14M5 12h14",
  rounds: "M5 5h14v16H5z M3 9h4m-4 5h4m-4 4h4m3-8h6m-6 4h6m-6 4h4",
  meters: "M4 19a9 9 0 1 1 16 0z M12 14l4-4 M7 12l1 1m4-6v2m5 4 1-1",
  upload: "M12 16V4m-4 4 4-4 4 4M4 16v4h16v-4",
  contacts: "M5 4h15v16H5z M3 8h4m-4 4h4m-4 4h4 M13 11a2 2 0 1 0 0-4 2 2 0 0 0 0 4zm-4 6a4 4 0 0 1 8 0",
  team: "M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zm-6 8a6 6 0 0 1 12 0m2-14a3 3 0 0 1 0 6m1 3a5 5 0 0 1 3 5",
  data: "M20 6c0 2-3.6 3-8 3s-8-1-8-3 3.6-3 8-3 8 1 8 3zm0 0v12c0 2-3.6 3-8 3s-8-1-8-3V6m0 6c0 2 3.6 3 8 3s8-1 8-3",
  account: "M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0ZM15 9a3 3 0 1 1-6 0 3 3 0 0 1 6 0Zm-9 10a6 6 0 0 1 12 0",
  logout: "M10 4H4v16h6m4-12 4 4-4 4m-5-4h11",
  toggle: "M5 8l4 4-4 4m7-8 4 4-4 4",
  menu: "M4 6h16M4 12h16M4 18h16",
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
  "#neue-runde": "create", "#ableserunden": "rounds", "#rundendetails": "rounds", "#zaehlerbestand": "meters",
};

function expandInventory() {
  const inventory = document.querySelector<HTMLDetailsElement>(".inventory-disclosure");
  if (inventory) inventory.open = true;
}

type Props = {
  language: UiLanguage;
  isAdmin: boolean;
  name: string;
  role: string;
  selectedSection: "overview" | "rounds" | "meters";
  initiallyCollapsed: boolean;
  canCreate: boolean;
};

export default function Sidebar({ language, isAdmin, name, role, selectedSection, initiallyCollapsed, canCreate }: Props) {
  const [collapsed, setCollapsed] = useState(initiallyCollapsed);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const importDialog = useRef<HTMLDialogElement>(null);
  const drawerTrigger = useRef<HTMLButtonElement>(null);
  const drawerClose = useRef<HTMLButtonElement>(null);
  const hash = useSyncExternalStore(subscribeToHash, () => window.location.hash, () => "");
  const activeSection = sectionsByHash[hash] ?? selectedSection;
  const t = uiText(language);
  const toggleLabel = collapsed ? t("Menü ausklappen", "Expand sidebar") : t("Menü einklappen", "Collapse sidebar");
  const importLabel = t("Zähler importieren", "Import meters");
  const accountLabel = t("Mein Konto", "My account");
  const logoutLabel = t("Abmelden", "Sign out");
  const mainLinks = [
    { icon: "overview", href: "/dashboard", label: t("Übersicht", "Overview") },
    { icon: "rounds", href: "#ableserunden", label: t("Ableserunden", "Reading rounds") },
    { icon: "meters", href: "#zaehlerbestand", label: t("Zählerbestand", "Meter inventory") },
  ] as const;
  const adminLinks = [
    { icon: "contacts", href: "/readers", label: t("Ablesekontakte", "Reading contacts") },
    { icon: "team", href: "/staff", label: t("Teamkonten", "Team accounts") },
    { icon: "data", href: "/data", label: t("Datenverwaltung", "Data management") },
  ] as const;

  useEffect(() => {
    if (hash === "#zaehlerbestand") expandInventory();
    if (hash === "#import" && importDialog.current && !importDialog.current.open) importDialog.current.showModal();
  }, [hash]);

  useEffect(() => {
    if (drawerOpen) drawerClose.current?.focus();
  }, [drawerOpen]);

  function closeDrawer() {
    setDrawerOpen(false);
    drawerTrigger.current?.focus();
  }

  function renderLink({ icon, href, label }: { icon: keyof typeof icons; href: string; label: string }) {
    return <a key={href} href={href} className="sidebar-link" aria-label={label} title={label}
      onClick={() => {
        if (href === "#zaehlerbestand") expandInventory();
        if (drawerOpen) closeDrawer();
      }}
      aria-current={activeSection === icon ? (href.startsWith("#") ? "location" : "page") : undefined}>
      <Icon name={icon} /><span className="sidebar-copy" aria-hidden="true">{label}</span>
    </a>;
  }

  function toggle() {
    const next = !collapsed;
    setCollapsed(next);
    document.cookie = `pimo_sidebar=${next ? "collapsed" : "expanded"}; Path=/dashboard; Max-Age=31536000; SameSite=Lax`;
  }

  return <>
    <button className="sidebar-drawer-trigger no-print" type="button" ref={drawerTrigger} onClick={() => setDrawerOpen(true)}
      aria-controls="sidebar-content" aria-expanded={drawerOpen} aria-label={t("Menü öffnen", "Open navigation")}><Icon name="menu" /></button>
    {drawerOpen && <div className="sidebar-backdrop no-print" aria-hidden="true" onClick={closeDrawer} />}
    <aside className="sidebar no-print" data-collapsed={collapsed} data-drawer-open={drawerOpen} onKeyDown={(event) => {
      if (event.key === "Escape" && drawerOpen && !event.defaultPrevented) closeDrawer();
    }}>
      <nav id="sidebar-content" className="sidebar-nav" aria-label={t("Hauptnavigation", "Main navigation")}>
        <div className="sidebar-header">
          <a className="sidebar-brand" href="/dashboard" aria-label="Petersen Immobilien Management" title="Petersen Immobilien Management">
            <Brand decorative />
            <Image className="sidebar-mark" src="/petersen-mark.png" alt="" width={73} height={145} unoptimized />
          </a>
          <button type="button" className="sidebar-link sidebar-toggle" onClick={toggle} aria-controls="sidebar-content"
            aria-expanded={!collapsed} aria-label={toggleLabel} title={toggleLabel}><Icon name="toggle" /></button>
          <button className="sidebar-link sidebar-drawer-close" type="button" ref={drawerClose} onClick={closeDrawer}
            aria-label={t("Menü schließen", "Close navigation")} title={t("Menü schließen", "Close navigation")}><Icon name="toggle" /></button>
        </div>
        <div className="sidebar-links">
          {renderLink(mainLinks[0])}
          {canCreate && renderLink({ icon: "create", href: "#neue-runde", label: t("Runde erstellen", "Create round") })}
          {mainLinks.slice(1).map(renderLink)}
          {isAdmin && <button className="sidebar-link" type="button" aria-label={importLabel} title={importLabel} onClick={() => {
            if (drawerOpen) closeDrawer();
            importDialog.current?.showModal();
          }}>
            <Icon name="upload" /><span className="sidebar-copy" aria-hidden="true">{importLabel}</span>
          </button>}
        </div>
        <div className="sidebar-footer">
          {isAdmin && adminLinks.map(renderLink)}
          <form method="post" action="/api/logout">
            <button className="sidebar-link" aria-label={logoutLabel} title={logoutLabel}>
              <Icon name="logout" /><span className="sidebar-copy" aria-hidden="true">{logoutLabel}</span>
            </button>
          </form>
          <a href="/account" className="sidebar-link sidebar-profile" aria-label={accountLabel} title={accountLabel}>
            <Icon name="account" />
            <span className="sidebar-copy sidebar-identity" aria-hidden="true"><strong>{name}</strong><small>{role}</small></span>
          </a>
        </div>
      </nav>
    </aside>
    {isAdmin && <dialog className="meter-import-dialog no-print" ref={importDialog} aria-labelledby="import-title">
      <h2 id="import-title">{importLabel}</h2>
      <p className="meta">{t("VE-Zähler- oder Objektzähler-Export (CSV), bis 10 MB.", "Unit or property meter export (CSV), up to 10 MB.")}</p>
      <form action="/api/import" method="post" encType="multipart/form-data">
        <label>{t("CSV-Datei", "CSV file")}<input type="file" name="file" accept=".csv,text/csv" required /></label>
        <div className="bar">
          <button type="button" className="secondary" onClick={() => importDialog.current?.close()}>{t("Abbrechen", "Cancel")}</button>
          <button>{t("Importieren", "Import")}</button>
        </div>
      </form>
    </dialog>}
  </>;
}
