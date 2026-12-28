"use client";
import { useRouter } from "next/navigation";
import { type DragEvent, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { receipt } from "../../collector/receipt.ts";
import type { Report } from "./count.worker.ts";
import { added, countLogs, dropped, type Found, picked, send } from "./folders.ts";

type Computer = "mac" | "windows" | "linux" | "phone";

function thisComputer(): Computer {
  const agent = navigator.userAgent;
  // An iPad says it's a Mac, but no Mac has a touch screen.
  if (/iPhone|iPad|Android/i.test(agent) || (/Mac/.test(agent) && navigator.maxTouchPoints > 1))
    return "phone";
  return /Windows/.test(agent) ? "windows" : /Mac/.test(agent) ? "mac" : "linux";
}

// Every browser on a Mac says "Safari" except Firefox, but only Safari leaves out the rest.
const isSafari = () =>
  /Safari/.test(navigator.userAgent) && !/Chrome|Chromium|Android/.test(navigator.userAgent);

interface App {
  name: string;
  where: Partial<Record<Computer, string>>;
  note?: Partial<Record<Computer, string>>;
  /** Its chats sit inside a hidden folder, and Safari skips those without a word. */
  hidden?: true;
}

const ARCHIVED =
  "Archived some chats? They're next door, in a folder called archived_sessions. Add it too.";

const STILL_OPEN = "Quit OpenCode first. Browsers refuse a file that changes while they read it.";

const CHANGED =
  "Your browser couldn't read those files. If the app is open, quit it, then choose the folder again.";

const APPS: App[] = [
  {
    name: "Codex",
    where: {
      mac: "~/.codex/sessions",
      windows: "%USERPROFILE%\\.codex\\sessions",
      linux: "~/.codex/sessions",
    },
    note: { mac: ARCHIVED, windows: ARCHIVED, linux: ARCHIVED },
  },
  {
    name: "Claude Cowork",
    where: {
      mac: "~/Library/Application Support/Claude/local-agent-mode-sessions",
      windows: "%APPDATA%\\Claude\\local-agent-mode-sessions",
    },
    note: {
      windows:
        "Not there? Paste %LOCALAPPDATA%\\Packages instead, then open the folder that starts with Claude_, then LocalCache, Roaming, Claude.",
    },
    hidden: true,
  },
  {
    name: "Claude Code",
    where: {
      mac: "~/.claude/projects",
      windows: "%USERPROFILE%\\.claude\\projects",
      linux: "~/.claude/projects",
    },
  },
  {
    name: "OpenCode",
    where: {
      mac: "~/.local/share/opencode",
      windows: "%USERPROFILE%\\.local\\share\\opencode",
      linux: "~/.local/share/opencode",
    },
    note: { mac: STILL_OPEN, windows: STILL_OPEN, linux: STILL_OPEN },
  },
  {
    name: "Antigravity",
    where: { mac: "~/.gemini", windows: "%USERPROFILE%\\.gemini", linux: "~/.gemini" },
    hidden: true,
  },
];

const STEPS: Record<Exclude<Computer, "phone">, string[]> = {
  mac: ["Press ⌘ Shift G, then ⌘ V, then Return.", "Press Upload or Open."],
  windows: ["Press Ctrl V in the Folder box at the bottom.", "Press Upload."],
  linux: ["Press Ctrl L, then Ctrl V, then Enter.", "Press Upload or Open."],
};

type State =
  | { at: "choosing"; problem?: string }
  | { at: "looking" }
  | { at: "counting"; percent: number }
  | ({ at: "ready"; sending: boolean; problem?: string } & Pick<
      Extract<Report, { state: "counted" }>,
      "sessions" | "phrase" | "unread"
    >)
  | { at: "sent" };

const never = () => () => {};

/** Reads someone's logs in their browser, shows what it counted, and sends only that. */
export function Folders({ year }: { year: number }) {
  const router = useRouter();
  const computer = useSyncExternalStore(never, thisComputer, () => "mac" as const);
  const safari = useSyncExternalStore(never, isSafari, () => false);
  const [name, setName] = useState("Codex");
  const [state, setState] = useState<State>({ at: "choosing" });
  const [copied, setCopied] = useState(false);
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const found = useRef<Found>([]);
  const stop = useRef(() => {});
  useEffect(() => () => stop.current(), []);

  if (computer === "phone")
    return (
      <div className="folders">
        <p>
          Almost. Your chats are on your computer, not your phone. Open this page there and sign in
          the same way.
        </p>
      </div>
    );

  const apps = APPS.filter((app) => app.where[computer]);
  const app = apps.find((one) => one.name === name) ?? apps[0];
  const address = app?.where[computer] ?? "";
  const note = app?.note?.[computer];

  async function count(more: Found) {
    if (more.length === 0) {
      setState({
        at: "choosing",
        problem: `There are no chats in that folder. For ${app?.name}, it should be ${address}`,
      });
      return;
    }
    found.current = added(found.current, more);
    setState({ at: "counting", percent: 0 });
    const job = countLogs({ files: found.current, year }, (percent) =>
      setState({ at: "counting", percent }),
    );
    stop.current = job.stop;
    try {
      const { sessions, phrase, unread } = await job.done;
      found.current = found.current.filter(({ path }) => !unread.includes(path));
      setState(
        sessions.length > 0
          ? { at: "ready", sending: false, sessions, phrase, unread }
          : {
              at: "choosing",
              problem: unread.length > 0 ? CHANGED : `Those chats have nothing from ${year}.`,
            },
      );
    } catch {
      found.current = [];
      setState({
        at: "choosing",
        problem: CHANGED,
      });
    }
  }

  function copy() {
    navigator.clipboard.writeText(address).then(
      () => setCopied(true),
      () => setCopied(false),
    );
  }

  async function drop(event: DragEvent) {
    event.preventDefault();
    setOver(false);
    if (busy) return;
    const more = dropped(event.dataTransfer);
    setState({ at: "looking" });
    await count(await more.catch(() => []));
  }

  const busy =
    state.at === "looking" || state.at === "counting" || (state.at === "ready" && state.sending);

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the button inside does the same job.
    <div
      className="folders drop"
      data-over={over}
      onDragOver={(event) => {
        event.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={drop}
    >
      <input
        ref={input}
        type="file"
        hidden
        multiple
        // React has no type for this one.
        {...{ webkitdirectory: "" }}
        onChange={(event) => {
          const { files } = event.currentTarget;
          const more = files ? picked(files) : [];
          event.currentTarget.value = "";
          void count(more);
        }}
      />
      {state.at === "ready" && (
        <section className="receipt">
          <h3>This is everything that will be sent</h3>
          <ul>
            {receipt(state.sessions).map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
          {state.phrase && (
            <p>
              Your go-to line was “{state.phrase.phrase}”, {state.phrase.times} times. That stays
              here. Only this page knows.
            </p>
          )}
          {state.unread.length > 0 && (
            <p role="status">
              {state.unread.length === 1 ? "One file" : `${state.unread.length} files`} changed
              after you chose the folder, so your browser wouldn't read{" "}
              {state.unread.length === 1 ? "it" : "them"}. To add{" "}
              {state.unread.length === 1 ? "it" : "them"}, quit the app and choose the folder again.
            </p>
          )}
          <details>
            <summary>See the exact numbers</summary>
            <pre>{JSON.stringify(state.sessions.slice(0, 20), null, 2)}</pre>
            {state.sessions.length > 20 && (
              <p className="fine">These are the first 20 of {state.sessions.length} records.</p>
            )}
          </details>
          <button
            type="button"
            className="button"
            disabled={state.sending}
            onClick={async () => {
              setState({ ...state, sending: true, problem: undefined });
              try {
                await send(state.sessions, year);
                setState({ at: "sent" });
                router.push("/me/story");
              } catch (error) {
                setState({
                  ...state,
                  sending: false,
                  problem: error instanceof Error ? error.message : "That didn't work. Try again.",
                });
              }
            }}
          >
            {state.sending ? "Sending…" : "Send these numbers"}
          </button>
          {state.problem && <p role="alert">{state.problem}</p>}
        </section>
      )}
      {(state.at === "choosing" || state.at === "ready") && (
        <section className="folder">
          <h3>{state.at === "ready" ? "Use another app too?" : "Which app do you use?"}</h3>
          <div className="actions">
            {apps.map((one) => (
              <button
                key={one.name}
                type="button"
                className={one === app ? "button" : "button quiet"}
                aria-pressed={one === app}
                onClick={() => {
                  setName(one.name);
                  setCopied(false);
                }}
              >
                {one.name}
              </button>
            ))}
          </div>
          {app?.hidden && safari ? (
            <p>
              Safari can't see {app.name} chats, because they're in a hidden folder. Open this page
              in Chrome or Edge and sign in the same way.
            </p>
          ) : (
            <>
              <div className="copy">
                <code>{address}</code>
                <button type="button" className="button quiet" onClick={copy}>
                  <span aria-live="polite">{copied ? "Copied" : "Copy"}</span>
                </button>
              </div>
              <button
                type="button"
                className="button"
                onClick={() => {
                  copy();
                  input.current?.click();
                }}
              >
                Choose folder
              </button>
              <p>That copies the address and opens a window. In it:</p>
              <ol className="folder-steps">
                {STEPS[computer].map((step) => (
                  <li key={step}>{step}</li>
                ))}
              </ol>
              <p className="fine">
                Your browser may call this an upload. It isn't one: the page reads the folder on
                your computer, and nothing is sent until you press Send. You can also drop the
                folder here.
              </p>
              {note && <p className="fine">{note}</p>}
            </>
          )}
        </section>
      )}
      {state.at === "choosing" && state.problem && <p role="alert">{state.problem}</p>}
      {state.at === "looking" && <p role="status">Looking through the folder…</p>}
      {state.at === "counting" && (
        <div role="status">
          <p>Counting on your computer…</p>
          <progress className="meter" max={100} value={state.percent} />
        </div>
      )}
      {state.at === "sent" && <p role="status">Sent. Here it comes…</p>}
    </div>
  );
}
