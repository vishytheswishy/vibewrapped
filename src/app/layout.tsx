import { GeistPixelSquare } from "geist/font/pixel/square";
import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";

import type { ReactNode } from "react";
import { SITE_URL, YEAR } from "../lib/site.ts";
import { Credit, Logo } from "../ui/Logo.tsx";
import "./globals.css";

const title = localFont({
  src: "../../assets/fonts/arka/PantrySquare-Bold.ttf",
  weight: "700",
  variable: "--font-pantry-square",
});

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: "vibewrapped — Your year with agents", template: "%s · vibewrapped" },
  description:
    "Turn your Claude, Codex, OpenCode and Antigravity sessions into a playable year in review. Find out how cooked you are.",
};
export const viewport: Viewport = {
  themeColor: "#d2eec7",
  colorScheme: "light",
  viewportFit: "cover",
};

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${GeistPixelSquare.variable} ${title.variable}`}>
      <body>
        <header className="site-header">
          <Logo year={YEAR} />
          <Credit />
        </header>
        {children}
      </body>
    </html>
  );
}
