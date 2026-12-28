import { ClaudeReader } from "./claude.ts";
import { CodexReader } from "./codex.ts";
import { type Options, Survey } from "./survey.ts";

/** One log file, from a folder opened in a browser. */
export interface Log {
  path: string;
  size: number;
  /** When it was last written, in milliseconds. */
  modified: number;
  chunks(): AsyncIterable<Uint8Array>;
}

export const nameOf = (path: string) => path.split(/[\\/]/).at(-1) ?? "";

const CODEX = /^rollout-.+\.jsonl$/;
/** Claude Cowork writes the same files as Claude Code. Its `audit.jsonl` repeats them. */
const CLAUDE = /^(?:agent-.+|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\.jsonl$/i;

export const isLog = (path: string) => CODEX.test(nameOf(path)) || CLAUDE.test(nameOf(path));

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
  const claude = new ClaudeReader(
    survey,
    claudeLogs.map((log) => nameOf(log.path).replace(/\.jsonl$/, "")),
  );
  const codex = new CodexReader(survey);
  const total = [...claudeLogs, ...codexLogs].reduce((sum, log) => sum + log.size, 0);
  let done = 0;
  for (const [reader, group] of [
    [claude, claudeLogs],
    [codex, codexLogs],
  ] as const) {
    for (const log of group) {
      await reader.read(log.chunks());
      survey.filesRead += 1;
      done += log.size;
      onProgress(done, total);
    }
  }
  return survey;
}
