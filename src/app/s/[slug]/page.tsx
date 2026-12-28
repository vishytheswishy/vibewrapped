import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { db } from "../../../db/index.ts";
import { sharedStory } from "../../../lib/store.ts";
import { Story } from "../../../story/Story.tsx";

type Props = { params: Promise<{ slug: string }> };

const read = cache((slug: string) => sharedStory(db, slug));

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const story = await read((await params).slug);
  if (!story) return { title: "Link turned off", robots: { index: false } };
  return {
    title: `How cooked is ${story.name}?`,
    description: `${story.name}'s ${story.year} with coding agents.`,
    robots: { index: false },
  };
}

export default async function SharedPage({ params }: Props) {
  const story = await read((await params).slug);
  if (!story) notFound();
  return (
    <Story
      story={story}
      label={story.name}
      actions={
        <Link className="button" href="/">
          Now do yours
        </Link>
      }
    />
  );
}
