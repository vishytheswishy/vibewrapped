import { createReadStream } from "node:fs";
import { mkdir, mkdtemp, readdir, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { isLog, type Log } from "../collector/read.ts";

/** Reads a folder from disk, standing in for one picked in a browser. */
export async function logsIn(root: string): Promise<Log[]> {
  const names = await readdir(root, { recursive: true });
  return Promise.all(
    names.filter(isLog).map(async (name) => {
      const path = join(root, name);
      const { size, mtimeMs } = await stat(path);
      return {
        path,
        size,
        modified: mtimeMs,
        chunks: () => createReadStream(path),
        slice: (from, to) => Bun.file(path).slice(from, to).bytes(),
      };
    }),
  );
}

/** Builds a folder of invented logs in the shapes the agents write. */
export async function logs(files: Record<string, unknown[]>): Promise<Log[]> {
  const root = await mkdtemp(join(tmpdir(), "vibewrapped-"));
  for (const [name, rows] of Object.entries(files)) {
    const path = join(root, name);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, `${rows.map((row) => JSON.stringify(row)).join("\n")}\n`);
  }
  return logsIn(root);
}

export const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
/** What a session ID looks like once it leaves the computer. */
export const scrambled = (id: string) =>
  new Bun.CryptoHasher("sha256").update(id).digest("hex").slice(0, 32);

type Extra = Record<string, unknown>;

export const claude = (session: number) => {
  const base = { sessionId: uuid(session), cwd: "/work/app" };
  return {
    ask: (timestamp: string, content: unknown, extra: Extra = {}) => ({
      ...base,
      type: "user",
      timestamp,
      message: { role: "user", content },
      ...extra,
    }),
    answer: (timestamp: string, id: string, output: number, block?: Extra, extra: Extra = {}) => ({
      ...base,
      type: "assistant",
      timestamp,
      message: {
        id,
        model: "claude-opus-5-6",
        content: [block ?? { type: "text", text: "Done." }],
        usage: {
          input_tokens: 10,
          cache_creation_input_tokens: 20,
          cache_read_input_tokens: 30,
          output_tokens: output,
        },
      },
      ...extra,
    }),
    result: (timestamp: string, id: string, extra: Extra = {}, failed = false) => ({
      ...base,
      type: "user",
      timestamp,
      message: {
        role: "user",
        content: [{ type: "tool_result", tool_use_id: id, content: "ok", is_error: failed }],
      },
      ...extra,
    }),
  };
};

export const use = (id: string, name: string, input: Extra = {}) => ({
  type: "tool_use",
  id,
  name,
  input,
});

export const codexTokens = (output: number) => ({
  input_tokens: 100,
  cached_input_tokens: 60,
  output_tokens: output,
});

export const codexRow = (type: string, timestamp: string, payload: Extra, extra: Extra = {}) => ({
  type,
  timestamp,
  payload,
  ...extra,
});

export const codexMeta = (session: number, extra: Extra = {}) =>
  codexRow("session_meta", "2026-03-02T10:00:00.000Z", {
    id: uuid(session),
    cwd: "/work/app",
    ...extra,
  });
