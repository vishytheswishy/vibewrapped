import { ImageResponse } from "next/og";
import { db } from "../../../db/index.ts";
import { viewer } from "../../../lib/auth.ts";
import { YEAR } from "../../../lib/site.ts";
import { storyOf } from "../../../lib/store.ts";
import { scenesIn } from "../../../lib/story.ts";
import { poster, posterFonts } from "../../../story/Poster.tsx";

export async function GET(request: Request): Promise<Response> {
  const person = await viewer();
  if (!person) return Response.json({ message: "Sign in first." }, { status: 401 });
  const story = await storyOf(db, person.id, YEAR);
  if (!story) return Response.json({ message: "Upload your numbers first." }, { status: 404 });
  const wanted = new URL(request.url).searchParams.get("card") ?? "cooked";
  const card = scenesIn(story).find((scene) => scene === wanted);
  if (!card) return Response.json({ message: "That card isn't in your story." }, { status: 404 });
  return new ImageResponse(poster(story, card), {
    width: 1080,
    height: 1920,
    fonts: posterFonts(),
    headers: { "cache-control": "private, no-store" },
  });
}
