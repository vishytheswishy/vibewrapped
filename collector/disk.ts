import { createReadStream } from "node:fs";
import { open, readdir, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { isLog, type Log } from "./read.ts";

const env = process.env;
const home = homedir();

/** Where each app keeps its chats. The apps' own settings can move most of them. */
function places(): string[] {
  const codex = env.CODEX_HOME ?? join(home, ".codex");
  const claude = env.CLAUDE_CONFIG_DIR?.split(",") ?? [
    join(home, ".claude"),
    join(home, ".config/claude"),
  ];
  return [
    ...claude.map((folder) => join(folder, "projects")),
    join(home, "Library/Application Support/Claude/local-agent-mode-sessions"),
    join(codex, "sessions"),
    join(codex, "archived_sessions"),
    join(env.XDG_DATA_HOME ?? join(home, ".local/share"), "opencode"),
    join(home, ".gemini"),
  ];
}

async function logAt(path: string): Promise<Log> {
  const { size, mtimeMs } = await stat(path);
  return {
    path,
    size,
    modified: mtimeMs,
    chunks: () => createReadStream(path),
    slice: async (from, to) => {
      const file = await open(path);
      try {
        const bytes = new Uint8Array(to - from);
        const { bytesRead } = await file.read(bytes, 0, bytes.length, from);
        return bytes.subarray(0, bytesRead);
      } finally {
        await file.close();
      }
    },
  };
}

async function walk(folder: string): Promise<string[]> {
  // An app that isn't here, or a folder we aren't allowed into, has nothing to count.
  const entries = await readdir(folder, { withFileTypes: true }).catch(() => []);
  const found: string[] = [];
  for (const entry of entries) {
    const path = join(folder, entry.name);
    if (entry.isDirectory()) found.push(...(await walk(path)));
    else if (entry.isFile() && isLog(path)) found.push(path);
  }
  return found;
}

/** Every chat log on this computer that we know how to count. */
export async function logsHere(): Promise<Log[]> {
  const paths = new Set((await Promise.all(places().map(walk))).flat());
  const logs = await Promise.all([...paths].map((path) => logAt(path).catch(() => null)));
  return logs.filter((log) => log !== null);
}
