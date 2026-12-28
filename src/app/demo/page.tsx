import type { Metadata } from "next";
import Link from "next/link";
import { demoStory } from "../../lib/demo.ts";
import { Story } from "../../story/Story.tsx";

export const metadata: Metadata = { title: "Demo" };

export default function Demo() {
  return (
    <Story
      story={demoStory()}
      label="Demo data"
      actions={
        <Link href="/" className="button main">
          Now do yours
        </Link>
      }
    />
  );
}
