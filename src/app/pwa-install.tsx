"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";

type InstallPrompt = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

export default function PwaInstall() {
  const pathname = usePathname();
  const [prompt, setPrompt] = useState<InstallPrompt | null>(null);
  const [showHelp, setShowHelp] = useState(false);
  const [installed, setInstalled] = useState(false);

  useEffect(() => {
    const standalone = window.matchMedia("(display-mode: standalone)").matches ||
      Boolean((navigator as Navigator & { standalone?: boolean }).standalone);
    setInstalled(standalone);
    const onPrompt = (event: Event) => {
      event.preventDefault();
      setPrompt(event as InstallPrompt);
    };
    const onInstalled = () => { setInstalled(true); setPrompt(null); setShowHelp(false); };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    if ("serviceWorker" in navigator && window.isSecureContext) {
      navigator.serviceWorker.register("/pimo-sw.js", { scope: "/" }).catch(() => {
        // Installation support is optional; the normal web app remains usable.
      });
    }
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  if (installed || !["/app-start", "/login", "/dashboard"].includes(pathname)) return null;

  async function install() {
    if (!prompt) { setShowHelp((value) => !value); return; }
    try {
      await prompt.prompt();
      const choice = await prompt.userChoice;
      if (choice.outcome === "accepted") setInstalled(true);
    } catch { setShowHelp(true); }
    finally { setPrompt(null); }
  }

  return <aside aria-label="App installieren" style={{ maxWidth: "38rem", margin: "1rem auto", padding: "0 1rem", textAlign: "center" }}>
    <button type="button" className="secondary" onClick={install}>PIMO App installieren</button>
    {showHelp && <p className="meta">iPhone: In Safari auf Teilen und dann „Zum Home-Bildschirm“ tippen. Android: In Chrome das Menü öffnen und „App installieren“ oder „Zum Startbildschirm hinzufügen“ wählen. Am Computer: Installationsoption im Browser-Menü verwenden, falls verfügbar.</p>}
  </aside>;
}
