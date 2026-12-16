import type { Metadata, Viewport } from "next";
import "./globals.css";
import PwaInstall from "./pwa-install";

export const metadata: Metadata = {
  title: "PIMO · Zählerablesung",
  robots: { index: false, follow: false },
  referrer: "strict-origin",
  manifest: "/pimo.webmanifest",
  appleWebApp: { capable: true, title: "PIMO Utility", statusBarStyle: "default" },
  icons: { apple: [{ url: "/pimo-apple-touch.png", sizes: "180x180", type: "image/png" }] },
};

export const viewport: Viewport = { themeColor: "#5b4574" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="de"><body>{children}<PwaInstall /></body></html>;
}
