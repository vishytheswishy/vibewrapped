import { headers } from "next/headers";
import Image from "next/image";
import Link from "next/link";
import type { CSSProperties } from "react";
import { providers, viewer } from "../lib/auth.ts";
import { demoStory } from "../lib/demo.ts";
import { YEAR } from "../lib/site.ts";
import { onlyScenes } from "../lib/story.ts";
import { computerOf } from "../ui/agent.ts";
import { Credit, Logo, repository } from "../ui/Logo.tsx";
import { Start } from "./start.tsx";
import { Toaster } from "./toaster.tsx";

const sample = onlyScenes(demoStory(), ["time", "app", "books", "phrases", "swarm", "cooked"]);

const APPS = [
  ["Claude", "claude"],
  ["Codex", "codex"],
  ["OpenCode", "opencode"],
  ["Antigravity", "antigravity"],
] as const;

export default async function Home() {
  const guess = computerOf((await headers()).get("user-agent") ?? "");
  return (
    <main className="home">
      <header>
        <Logo year={YEAR} />
        <Credit />
      </header>
      <section className="welcome">
        <h1>
          How{" "}
          <span className="letters">
            <span className="sr">cooked</span>
            {Array.from("COOKED").map((char, i) => {
              const letter = char.charCodeAt(0) - 65;
              return (
                <i
                  aria-hidden="true"
                  key={"COOKED".slice(0, i + 1)}
                  style={
                    {
                      "--col": letter % 13,
                      "--row": i % 5,
                      animationDelay: `${0.1 + 0.075 * i}s`,
                    } as CSSProperties
                  }
                />
              );
            })}
          </span>{" "}
          are you?
        </h1>
        <Toaster story={{ ...sample, days: [] }} />
        <div className="invitation">
          <h2>
            Your year with{" "}
            <span className="marks">
              {APPS.map(([name, file]) => (
                <Image key={name} src={`/art/${file}.png`} width={56} height={56} alt={name} />
              ))}
            </span>
          </h2>
          <div className="start">
            {(await viewer()) ? (
              <Link className="button" href="/me/story">
                See how you fared
              </Link>
            ) : (
              <Start providers={providers} year={YEAR} guess={guess} />
            )}
          </div>
        </div>
      </section>
      <footer>
        <p>
          Your chats, prompts, code and file names stay on your computer. Your story is private
          until you share it.
        </p>
        <nav aria-label="More">
          <Link href="/leaderboard">Leaderboard</Link>
          <Link href="/privacy">Privacy</Link>
          <a href={repository} target="_blank" rel="noreferrer">
            Source on GitHub
          </a>
        </nav>
      </footer>
    </main>
  );
}
