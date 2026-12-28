import { GeistPixelSquare } from "geist/font/pixel/square";
import "@fontsource/pixelify-sans/latin-700.css";
import type { Metadata, Viewport } from "next";

import type { ReactNode } from "react";
import { SITE_URL } from "../lib/site.ts";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: "vibewrapped — Your year with agents", template: "%s · vibewrapped" },
  description:
    "Turn your Claude Code, Claude Cowork and Codex sessions into a playable year in review. Find out how cooked you are.",
};
export const viewport: Viewport = {
  themeColor: "#d2eec7",
  colorScheme: "light",
  viewportFit: "cover",
};

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={GeistPixelSquare.variable}>
      <body>{children}</body>
    </html>
  );
}
