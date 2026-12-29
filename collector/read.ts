import { AntigravityReader } from "./antigravity.ts";
import { ClaudeReader } from "./claude.ts";
import { CodexReader } from "./codex.ts";
import { OpenCodeReader } from "./opencode.ts";
import type { Pieces } from "./sqlite.ts";
import { type Options, Survey } from "./survey.ts";

/** One log file, from a folder opened in a browser. */
export interface Log extends Pieces {
  path: string;
  /** When it was last written, in milliseconds. */
  modified: number;
  chunks(): AsyncIterable<Uint8Array>;
}

export const nameOf = (path: string) => path.split(/[\\/]/).at(-1) ?? "";

const CODEX = /^rollout-.+\.jsonl$/;
/** Claude Cowork writes the same files as Claude Code. Its `audit.jsonl` repeats them. */
const CLAUDE = /^(?:agent-.+|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\.jsonl$/i;
/** Changes that OpenCode hasn't merged yet sit beside its database. */
const OPENCODE = /^opencode(?:-[\w.-]+)?\.db(?:-wal)?$/;
/** Antigravity names each chat's folder, and may keep a short and a full transcript in it. */
const ANTIGRAVITY =
  /([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})[\\/]\.system_generated[\\/]logs[\\/]transcript(_full)?\.jsonl$/i;

export const isLog = (path: string) =>
  [CODEX, CLAUDE, OPENCODE].some((pattern) => pattern.test(nameOf(path))) || ANTIGRAVITY.test(path);

/** The database a file belongs to, whether it's the file itself or its unmerged changes. */
export const databaseOf = (path: string): string | undefined =>
  OPENCODE.test(nameOf(path)) ? path.replace(/-wal$/, "") : undefined;

/** The best transcript of each Antigravity chat, by the chat's ID. */
function transcripts(logs: Log[]): Map<string, Log> {
  const best = new Map<string, Log>();
  for (const log of logs) {
    const [, id, full] = ANTIGRAVITY.exec(log.path) ?? [];
    if (id && (full || !best.has(id))) best.set(id, log);
  }
  return best;
}

/** Counts every log. */
export async function read(
  logs: Log[],
  options: Options,
  onProgress: (done: number, total: number) => void = () => {},
): Promise<Survey> {
  const survey = new Survey(options);
  const recent = logs
    .filter((log) => new Date(log.modified).getFullYear() >= options.year)
    .toSorted((a, b) => a.path.localeCompare(b.path));
  const named = (pattern: RegExp) => recent.filter((log) => pattern.test(nameOf(log.path)));
  const [claudeLogs, codexLogs] = [named(CLAUDE), named(CODEX)];
  // A live rollout may continue after a shorter copy was archived. The first copy wins.
  codexLogs.sort((a, b) => b.size - a.size || b.modified - a.modified);
  const antigravityLogs = transcripts(recent);
  const databases = logs
    .filter((log) => databaseOf(log.path) === log.path)
    .map((main) => {
      const wal = logs.find((log) => log.path === `${main.path}-wal`);
      return { main, wal, modified: Math.max(main.modified, wal?.modified ?? 0) };
    })
    // Where two hold the same chat, the newest is right.
    .toSorted((a, b) => b.modified - a.modified);

  const claude = new ClaudeReader(
    survey,
    claudeLogs.map((log) => nameOf(log.path).replace(/\.jsonl$/, "")),
  );
  const codex = new CodexReader(survey);
  const antigravity = new AntigravityReader(survey);
  const opencode = new OpenCodeReader(survey);

  const total = [
    ...claudeLogs,
    ...codexLogs,
    ...antigravityLogs.values(),
    ...databases.flatMap(({ main, wal }) => (wal ? [main, wal] : [main])),
  ].reduce((sum, log) => sum + log.size, 0);
  let done = 0;
  const each = async (log: Log, size: number, work: () => Promise<void>) => {
    try {
      await work();
      survey.filesRead += 1;
    } catch {
      survey.unread.push(log.path);
    }
    done += size;
    onProgress(done, total);
  };
  for (const log of claudeLogs) await each(log, log.size, () => claude.read(log.chunks()));
  for (const log of codexLogs) await each(log, log.size, () => codex.read(log.chunks()));
  for (const [id, log] of antigravityLogs)
    await each(log, log.size, () => antigravity.read(id, log.chunks()));
  for (const { main, wal } of databases) {
    let read = 0;
    await each(main, main.size + (wal?.size ?? 0), () =>
      opencode.read(main, wal, (bytes) => {
        read += bytes;
        onProgress(done + read, total);
      }),
    );
  }
  return survey;
}
