import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { db } from "../../../db/index.ts";
import { viewer } from "../../../lib/auth.ts";
import { SITE_URL, YEAR } from "../../../lib/site.ts";
import { shareOf, storyOf } from "../../../lib/store.ts";
import { Story } from "../../../story/Story.tsx";
import { postText } from "../../../ui/share.ts";

export const metadata: Metadata = { title: "Your year", robots: { index: false } };

export default async function MyStoryPage() {
  const person = await viewer();
  if (!person) redirect("/");
  const story = await storyOf(db, person.id, YEAR);
  if (!story) redirect("/me");
  const link = await shareOf(db, person.id, YEAR);
  const recount = story.coverage.some((one) => one.oldPrompts > 0);
  return (
    <Story
      story={story}
      actions={
        (!story.time || recount) && (
          <Link className="button" href="/me#chats">
            {recount ? "Recount chats" : "Add your chats"}
          </Link>
        )
      }
      sharing={{
        year: YEAR,
        text:
          link && !link.scenes.includes("cooked")
            ? `My ${YEAR} with agents, vibewrapped.`
            : postText(story),
        url: link ? `${SITE_URL}/s/${link.slug}` : undefined,
      }}
    />
  );
}
