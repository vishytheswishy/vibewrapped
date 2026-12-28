"use client";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { type ReactNode, useEffect, useState, useSyncExternalStore } from "react";
import { newTicket } from "../app/me/actions.ts";
import { Copy } from "../app/me/controls.tsx";
import { type Progress, progress } from "../lib/wire.ts";
import { thisComputer } from "./computer.ts";
import { repository } from "./Logo.tsx";

const promptFor = (
  line: string,
) => `Make my vibewrapped. Please run this one command on this computer:

${line}

It counts the chats that Claude, Codex, OpenCode and Antigravity already saved here, and sends numbers to my own page: when, how much, and how often I used words on a fixed list. It never sends what the chats say. The source is at ${repository}.

It needs the internet and those apps' folders, so ask me if you need permission. Don't open the chats yourself. When it's done, tell me to go back to my browser.`;

const APPS = [
  {
    name: "Claude",
    mark: "/art/claude.png",
    link: (prompt: string) => `claude://code/new?q=${encodeURIComponent(prompt)}`,
  },
  {
    name: "Codex",
    mark: "/art/codex.png",
    link: (prompt: string) => `codex://new?prompt=${encodeURIComponent(prompt)}`,
  },
];

type State = Progress["state"] | "expired";

const never = () => () => {};

/** Opens someone's own agent with the counter ready to go, then plays the story once it has run. */
export function Launch({ site, children }: { site: string; children: ReactNode }) {
  const router = useRouter();
  const computer = useSyncExternalStore(never, thisComputer, () => "mac" as const);
  const [code, setCode] = useState<string>();
  const [state, setState] = useState<State>("waiting");
  const [opened, setOpened] = useState<string>();
  const [found, setFound] = useState<number>();
  const able = computer === "mac" || computer === "linux";

  useEffect(() => {
    if (able)
      newTicket().then(setCode, () => {
        setState("expired");
      });
  }, [able]);

  useEffect(() => {
    if (!code) return;
    let timer: ReturnType<typeof setTimeout>;
    let over = false;
    const ask = async () => {
      clearTimeout(timer);
      const response = await fetch("/api/ticket", {
        headers: { authorization: `Bearer ${code}` },
        cache: "no-store",
      }).catch(() => null);
      if (over) return;
      if (response?.status === 401) return setState("expired");
      const { data } = progress.safeParse(await response?.json().catch(() => null));
      if (over) return;
      if (data) setState(data.state);
      if (data?.state === "done") {
        setFound(data.found);
        // The story waits until they're looking.
        if (data.found > 0 && !document.hidden) return router.push("/me/story");
      }
      timer = setTimeout(ask, 1500);
    };
    // Browsers slow a page down while another app is in front, so ask again on the way back.
    const back = () => {
      if (!document.hidden) void ask();
    };
    document.addEventListener("visibilitychange", back);
    window.addEventListener("focus", back);
    void ask();
    return () => {
      over = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", back);
      window.removeEventListener("focus", back);
    };
  }, [code, router]);

  if (!able) return children;

  const line = `curl -fsSL ${site}/count | sh -s ${code ?? "…"}`;
  return (
    <div className="launch">
      {state === "waiting" && (
        <>
          <div className="actions">
            {APPS.map(({ name, mark, link }) => (
              <a
                key={name}
                className="button"
                aria-disabled={!code}
                href={code && link(promptFor(line))}
                onClick={() => setOpened(name)}
              >
                <Image src={mark} width={28} height={28} alt="" /> Open {name}
              </a>
            ))}
          </div>
          <p role="status">
            {opened
              ? `Press Return in ${opened}, and say yes if it asks. Your story starts here when it's done.`
              : "It opens with the message already typed. Press Return, and your story starts here."}
          </p>
          <p className="fine">
            It counts your chats from every app on this computer and sends only numbers, never what
            you said.
          </p>
          <details open={opened !== undefined}>
            <summary>Rather use a terminal?</summary>
            <p>Paste this in, or let Claude Code do it.</p>
            <Copy text={line} label="Copy" />
            <a
              className="button quiet"
              href={code && `claude-cli://open?q=${encodeURIComponent(promptFor(line))}`}
            >
              Open Claude Code
            </a>
          </details>
        </>
      )}
      {state === "counting" && (
        <div role="status">
          <h3>Counting your year…</h3>
          <progress className="meter" />
        </div>
      )}
      {state === "done" && (
        <p role="status">
          {found === 0
            ? "There are no chats from this year on this computer. Try the one you work on."
            : "Got it. Here it comes…"}
        </p>
      )}
      {state === "expired" && (
        <div role="alert">
          <p>This page has been open a while, so its code ran out.</p>
          <button type="button" className="button" onClick={() => window.location.reload()}>
            Get a new one
          </button>
        </div>
      )}
      <details>
        <summary>Pick a folder instead</summary>
        {children}
      </details>
    </div>
  );
}
