"use client";
import {
  type DragEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { count, n } from "../story/words.ts";
import type { Computer } from "./agent.ts";
import type { Report } from "./count.worker.ts";
import { added, countLogs, dropped, type Found, picked } from "./folders.ts";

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

/** How to get hold of the home folder, which no app shows by default. */
const HOME: Record<Exclude<Computer, "phone">, string> = {
  mac: "In Finder, press ⌘ Shift H, then ⌘ ↑. Drag the folder that's selected.",
  windows: "Open C:\\Users in File Explorer. Drag the folder with your name.",
  linux: "Open your file manager one level above Home. Drag the folder with your name.",
};

const STEPS: Record<Exclude<Computer, "phone">, string[]> = {
  mac: ["Press ⌘ Shift G, then ⌘ V, then Return.", "Press Upload or Open."],
  windows: ["Press Ctrl V in the Folder box at the bottom.", "Press Upload."],
  linux: ["Press Ctrl L, then Ctrl V, then Enter.", "Press Upload or Open."],
};

export type Counted = Extract<Report, { state: "counted" }>;

/** Anything here stays in memory on the device that read the chats. */
export function LocalResults({ counted }: { counted: Counted }) {
  const { unread, skipped, local } = counted;
  return (
    <>
      {unread.length > 0 && (
        <p role="status">
          {unread.length === 1 ? "One file" : count(unread.length, "file")} changed after you chose
          the folder. Quit the app and choose the folder again to include{" "}
          {unread.length === 1 ? "it" : "them"}.
        </p>
      )}
      {skipped > 0 && (
        <p role="status">Skipped {count(skipped, "log entry", "log entries")} we couldn't read.</p>
      )}
      {local.length > 0 && (
        <details>
          <summary>More phrases, only on this computer</summary>
          <p className="fine">These combinations stay out of your saved story and share link.</p>
          <ul>
            {local.map(({ phrase, count }) => (
              <li key={phrase}>
                “{phrase}” · {n(count)} prompts
              </li>
            ))}
          </ul>
        </details>
      )}
    </>
  );
}

type State =
  | { at: "choosing"; problem?: string }
  | { at: "looking" }
  | { at: "counting"; percent: number }
  | { at: "ready"; counted: Counted };

const never = () => () => {};

/** Reads someone's logs in their browser. What happens to the counts is up to `ready`. */
export function Folders({
  computer,
  year,
  ready,
}: {
  computer: Exclude<Computer, "phone">;
  year: number;
  ready: (counted: Counted) => ReactNode;
}) {
  const safari = useSyncExternalStore(never, isSafari, () => false);
  const [name, setName] = useState("Codex");
  const [state, setState] = useState<State>({ at: "choosing" });
  const [copied, setCopied] = useState(false);
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const found = useRef<Found>([]);
  const stop = useRef(() => {});
  useEffect(() => () => stop.current(), []);

  const apps = APPS.filter((app) => app.where[computer]);
  const app = apps.find((one) => one.name === name) ?? apps[0];
  const address = app?.where[computer] ?? "";
  const note = app?.note?.[computer];

  async function count(more: Found) {
    if (more.length === 0) {
      setState({
        at: "choosing",
        problem: safari
          ? "There are no chats in there that Safari can see. Try this page in Chrome or Edge."
          : "There are no chats in there. Try your home folder, the one with your name on it.",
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
      const counted = await job.done;
      const { sessions, unread } = counted;
      found.current = found.current.filter(({ path }) => !unread.includes(path));
      setState(
        sessions.length > 0
          ? { at: "ready", counted }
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

  const busy = state.at === "looking" || state.at === "counting";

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
      {state.at === "ready" && ready(state.counted)}
      {state.at === "choosing" && (
        <section className="home-folder">
          <h3>Drop your home folder here</h3>
          <p>{HOME[computer]}</p>
        </section>
      )}
      {state.at === "choosing" && state.problem && <p role="alert">{state.problem}</p>}
      {!busy && (
        <details className="folder">
          <summary>{state.at === "ready" ? "Add another app" : "Or pick one app's folder"}</summary>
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
                your computer. You can also drop the folder here.
              </p>
              {note && <p className="fine">{note}</p>}
            </>
          )}
        </details>
      )}
      {state.at === "looking" && <p role="status">Looking through the folder…</p>}
      {state.at === "counting" && (
        <div role="status">
          <p>Counting on your computer…</p>
          <progress className="meter" max={100} value={state.percent} />
        </div>
      )}
    </div>
  );
}
