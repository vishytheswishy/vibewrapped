import { databaseOf, isLog, nameOf } from "../../collector/read.ts";
import { send as sendTo } from "../../collector/send.ts";
import type { SessionSample } from "../lib/wire.ts";
import type { Job, Report } from "./count.worker.ts";

export type Found = Job["files"];

export const picked = (list: FileList): Found =>
  [...list]
    .map((file) => ({ path: file.webkitRelativePath || file.name, file }))
    .filter(({ path }) => isLog(path));

// A dropped entry can provide a fresh snapshot if its app writes to the log mid-scan.
// Folder pickers only supply Files, which can't be reopened.
const droppedEntries = new WeakMap<File, FileSystemFileEntry>();
async function fileOf(entry: FileSystemFileEntry) {
  const file = await new Promise<File>((resolve, reject) => entry.file(resolve, reject));
  droppedEntries.set(file, entry);
  return file;
}

async function childrenOf(folder: FileSystemDirectoryEntry): Promise<FileSystemEntry[]> {
  const reader = folder.createReader();
  const all: FileSystemEntry[] = [];
  // Each call hands over about a hundred at a time, then an empty list at the end.
  for (;;) {
    const some = await new Promise<FileSystemEntry[]>((resolve, reject) =>
      reader.readEntries(resolve, reject),
    );
    if (some.length === 0) return all;
    all.push(...some);
  }
}

async function walk(entry: FileSystemEntry): Promise<Found> {
  if (entry.isFile)
    return isLog(entry.fullPath)
      ? [{ path: entry.fullPath.slice(1), file: await fileOf(entry as FileSystemFileEntry) }]
      : [];
  const found: Found = [];
  for (const child of await childrenOf(entry as FileSystemDirectoryEntry))
    found.push(...(await walk(child)));
  return found;
}

/** Where each app keeps its chats, from someone's home folder. `collector/disk.ts` knows the same places. */
const PLACES = [
  ".claude/projects",
  ".config/claude/projects",
  "Library/Application Support/Claude/local-agent-mode-sessions",
  "AppData/Roaming/Claude/local-agent-mode-sessions",
  ".codex/sessions",
  ".codex/archived_sessions",
  ".local/share/opencode",
  ".gemini",
];
/** What tells a home folder without chats from any other folder. Nobody wants theirs searched. */
const HOMELY = ["Library", "AppData", "Desktop", ".config"];

const inside = (folder: FileSystemDirectoryEntry, paths: string[]): Promise<FileSystemEntry[]> =>
  Promise.all(
    paths.map(
      (path) =>
        new Promise<FileSystemEntry | null>((resolve) =>
          folder.getDirectory(path, {}, resolve, () => resolve(null)),
        ),
    ),
  ).then((found) => found.filter((entry) => entry !== null));

/** Goes straight to the chats in a home folder, and never lists anything else in it. */
async function chatsIn(entry: FileSystemEntry): Promise<Found> {
  if (entry.isFile) return walk(entry);
  const folder = entry as FileSystemDirectoryEntry;
  const places = await inside(folder, PLACES);
  if (places.length > 0) return (await Promise.all(places.map(walk))).flat();
  return (await inside(folder, HOMELY)).length > 0 ? [] : walk(entry);
}

/** Call this straight from the drop: the browser forgets what was dropped right after. */
export function dropped(data: DataTransfer): Promise<Found> {
  const entries = [...data.items]
    .map((item) => item.webkitGetAsEntry())
    .filter((entry) => entry !== null);
  return Promise.all(entries.map(chatsIn)).then((found) => found.flat());
}

/** Adds newly found logs, leaving out any already here from an overlapping folder. */
export function added(before: Found, more: Found): Found {
  // A database and its unmerged changes only make sense together, so a new pair replaces both.
  const place = ({ path }: Found[number]) => databaseOf(path) ?? path;
  const again = new Set(more.map(place));
  const kept = before.filter((one) => !again.has(place(one)));
  const key = ({ path, file }: Found[number]) =>
    `${nameOf(path)} ${file.size} ${file.lastModified}`;
  return [...new Map([...kept, ...more].map((one) => [key(one), one])).values()];
}

export function countLogs(
  job: Job,
  onProgress: (percent: number) => void,
): { done: Promise<Extract<Report, { state: "counted" }>>; stop: () => void } {
  const worker = new Worker(new URL("./count.worker.ts", import.meta.url), { type: "module" });
  const done = new Promise<Extract<Report, { state: "counted" }>>((resolve, reject) => {
    worker.onmessage = async ({ data, ports }: MessageEvent<Report>) => {
      if (data.state === "counting") return onProgress(data.done);
      if (data.state === "retry") {
        const previous = job.files[data.index];
        const entry = previous && droppedEntries.get(previous.file);
        const fresh = entry && (await fileOf(entry).catch(() => undefined));
        if (previous && fresh) previous.file = fresh;
        ports[0]?.postMessage(fresh);
        return;
      }
      worker.terminate();
      resolve(data);
    };
    worker.onerror = (event) => {
      worker.terminate();
      reject(new Error(event.message));
    };
  });
  worker.postMessage(job);
  return { done, stop: () => worker.terminate() };
}

/** Sends the numbers from the page they belong to. */
export const send = (sessions: SessionSample[], year: number) =>
  sendTo("/api/upload", sessions, year);
