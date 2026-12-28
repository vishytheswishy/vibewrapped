import type { NextConfig } from "next";

export default {
  agentRules: false,
  outputFileTracingIncludes: {
    "/api/poster": ["./assets/fonts/arka/*", "./public/art/*.png"],
    "/s/[slug]/opengraph-image": ["./assets/fonts/arka/*", "./public/art/*.png"],
  },
  serverExternalPackages: ["pg"],
} satisfies NextConfig;
