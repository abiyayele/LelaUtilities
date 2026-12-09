import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "PIMO · Zählerablesung",
  robots: { index: false, follow: false },
  referrer: "strict-origin",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="de"><body>{children}</body></html>;
}
