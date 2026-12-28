import { notFound } from "next/navigation";
import { ImageResponse } from "next/og";
import { db } from "../../../db/index.ts";
import { sharedStory } from "../../../lib/store.ts";
import { posterFonts, preview } from "../../../story/Poster.tsx";

export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const alt = "Someone's year with coding agents, and how cooked they are";

export default async function Image({ params }: { params: Promise<{ slug: string }> }) {
  const story = await sharedStory(db, (await params).slug);
  if (!story) notFound();
  // A link can be turned off at any time, so nothing on the way may keep a copy.
  return new ImageResponse(preview(story), {
    ...size,
    fonts: posterFonts(),
    headers: { "cache-control": "private, no-store" },
  });
}
