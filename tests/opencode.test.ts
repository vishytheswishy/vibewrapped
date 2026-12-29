import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { utimes } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { read as readLogs } from "../collector/read.ts";
import { modelFor } from "../src/lib/names.ts";
import { upload } from "../src/lib/wire.ts";
import { added } from "../src/ui/folders.ts";
import { logs, logsIn, scrambled, uuid } from "./logs.ts";

const START = Date.UTC(2026, 2, 2, 10);
const at = (seconds: number) => START + seconds * 1000;
const folder = () => mkdtempSync(join(tmpdir(), "vibewrapped-"));
const read = async (root: string, exclude: string[] = []) => {
  const survey = await readLogs(await logsIn(root), { year: 2026, exclude });
  return { sessions: survey.finish(), skipped: survey.linesSkipped };
};

type Data = Record<string, unknown>;
const used = { input: 60, output: 20, reasoning: 5, cache: { read: 40, write: 3 } };

/** The tables of OpenCode 1, and of OpenCode 2 after them. */
function open(path: string) {
  const db = new Database(path);
  db.run("pragma journal_mode = wal");
  db.run("pragma wal_autocheckpoint = 0");
  db.run(
    "create table if not exists `session` (`id` text primary key, `parent_id` text, `directory` text not null, `time_created` integer not null)",
  );
  db.run(
    "create table if not exists message (id text primary key, session_id text not null, time_created integer not null, data text not null, constraint fk foreign key (session_id) references session(id))",
  );
  db.run(
    "create table if not exists part (id text primary key, message_id text not null, session_id text not null, data text not null)",
  );
  let made = 0;
  const id = () => {
    made += 1;
    return `x${made}`;
  };
  return {
    db,
    chat: (name: string, began: number, parent: string | null = null, directory = "/work/app") =>
      db.run("insert into session values (?, ?, ?, ?)", [name, parent, directory, at(began)]),
    say: (chat: string, second: number, data: Data, parts: Data[]) => {
      const message = id();
      // The column holds when a row was copied, which for a fork isn't when it was said.
      db.run("insert into message values (?, ?, ?, ?)", [
        message,
        chat,
        at(99_999),
        JSON.stringify({ time: { created: at(second), completed: at(second + 9) }, ...data }),
      ]);
      for (const part of parts)
        db.run("insert into part values (?, ?, ?, ?)", [id(), message, chat, JSON.stringify(part)]);
    },
    upgrade: () => {
      db.run(
        "create table session_v2 (id text primary key, parent_id text, fork_session_id text, directory text not null, time_created integer not null)",
      );
      db.run(
        "create table session_message (id text primary key, session_id text, type text, seq integer, data text)",
      );
      db.run(
        "create table session_part (id text primary key, message_id text, session_id text, type text, data text)",
      );
    },
    newChat: (name: string, began: number, parent: string | null = null) =>
      db.run("insert into session_v2 values (?, ?, null, '/work/app', ?)", [
        name,
        parent,
        at(began),
      ]),
    newSay: (chat: string, second: number, type: string, data: Data, parts: Data[] = []) => {
      const message = id();
      db.run("insert into session_message values (?, ?, ?, ?, ?)", [
        message,
        chat,
        type,
        made,
        JSON.stringify({ time: { created: at(second), completed: at(second + 9) }, ...data }),
      ]);
      for (const part of parts)
        db.run("insert into session_part values (?, ?, ?, ?, ?)", [
          id(),
          message,
          chat,
          String(part.type),
          JSON.stringify(part),
        ]);
    },
  };
}

const user = { role: "user", agent: "build" };
const assistant = { role: "assistant", modelID: "glm-5.2", providerID: "zai", tokens: used };
const text = (words: string, extra: Data = {}) => ({ type: "text", text: words, ...extra });
const tool = (name: string, from: number, to: number, state: Data) => ({
  type: "tool",
  tool: name,
  state: { status: "completed", time: { start: at(from), end: at(to) }, ...state },
});

test("reads OpenCode 1 from a database whose changes aren't merged yet", async () => {
  const root = folder();
  const { db, chat, say } = open(join(root, "opencode.db"));
  chat("ses_main", 0);
  say("ses_main", 1, { ...user, agent: "plan" }, [
    text("please add a damn test"),
    text("SECRET file contents", { synthetic: true }),
  ]);
  say("ses_main", 10, assistant, [
    { type: "step-start" },
    { type: "reasoning", text: "hm", time: { start: at(11), end: at(12) } },
    tool("write", 20, 30, {
      input: { filePath: "/work/app/a.ts", content: "one\ntwo\n" },
      metadata: { exists: false },
    }),
    tool("write", 31, 32, {
      input: { filePath: "/work/app/b.ts", content: "who knows\n" },
      metadata: { exists: true },
    }),
    tool("edit", 33, 34, {
      input: { filePath: "/work/app/c.py" },
      metadata: { diff: "--- c.py\n+++ c.py\n@@ -1 +1,2 @@\n one\n+two\n" },
    }),
    tool("edit", 35, 36, {
      status: "error",
      input: { filePath: "/work/app/c.py" },
      metadata: { diff: "+never happened\n" },
    }),
    tool("apply_patch", 37, 38, {
      input: {},
      metadata: { files: [{ filePath: "/work/app/d.rs", patch: "@@\n+x\n+y\n+z\n" }] },
    }),
    tool("bash", 40, 100, { input: { command: "bun test" }, metadata: {} }),
    tool("bash", 100, 100, {
      input: { command: 'git commit -m "Add tabs"' },
      metadata: { exit: 0 },
    }),
    tool("bash", 100, 100, {
      input: { command: 'git commit -m "Fix tabs"' },
      metadata: { exit: 1 },
    }),
    tool("acme_internal_thing", 101, 102, { input: {}, metadata: {} }),
  ]);
  say("ses_main", 120, { ...assistant, error: { name: "MessageAbortedError" } }, []);
  say("ses_main", 130, user, [{ type: "compaction" }]);
  chat("ses_help", 40, "ses_main");
  say("ses_help", 41, user, [text("Look at a.ts")]);
  say("ses_help", 42, assistant, []);
  chat("ses_other", 0, null, "/work/secret");
  say("ses_other", 1, user, [text("hello")]);

  const { sessions, skipped } = await read(root, ["/work/secret"]);
  expect(skipped).toBe(0);
  expect(sessions.map((one) => [one.kind, one.prompts.length])).toEqual([
    ["session", 1],
    ["subagent", 0],
  ]);
  const [main] = sessions;
  expect(main?.usage).toEqual([
    {
      day: "2026-03-02",
      model: "GLM 5.2",
      input: 120,
      cacheWrite: 6,
      cacheRead: 80,
      output: 50,
    },
  ]);
  expect(main?.written).toEqual({ lines: 6, languages: { TypeScript: 2, Python: 1, Rust: 3 } });
  expect(main?.tools).toEqual({ Edit: 5, Shell: 3, Other: 1 });
  expect(main?.commits).toEqual({ features: 1, fixes: 0, other: 0 });
  expect(main?.spent.Testing).toBe(62);
  expect(main?.habits).toEqual({ interruptions: 1, planned: 1, handsOff: 0, long: 0 });
  expect(main?.spoken.swears).toEqual({ damn: 1 });
  const sent = JSON.stringify(upload.parse({ version: 1, year: 2026, timeZone: "UTC", sessions }));
  for (const secret of ["SECRET", "acme", "/work", "ses_main", "a.ts", "bun test"])
    expect(sent).not.toContain(secret);
  db.close();
});

test("OpenCode shell results prefer recorded diffs and count only successful writes", async () => {
  const root = folder();
  const { db, chat, say } = open(join(root, "opencode.db"));
  chat("ses_main", 0);
  say("ses_main", 1, user, [text("start")]);
  const input = { command: "cat > a.ts <<EOF\na\nb\nEOF" };
  say("ses_main", 2, assistant, [
    tool("bash", 3, 4, { input, metadata: { exit: 0 } }),
    tool("bash", 5, 6, { input, metadata: { exit: 1 } }),
    tool("bash", 7, 8, {
      input,
      metadata: { exit: 0, files: [{ filePath: "a.ts", patch: "+c" }] },
    }),
    tool("bash", 9, 10, {
      input: { command: "git commit -F msg" },
      output: "[main 123abcd] Fix tabs\n 1 file changed",
      metadata: { exit: 0 },
    }),
  ]);
  const { sessions } = await read(root);
  expect(sessions[0]?.written).toEqual({ lines: 3, inferred: 2, languages: { TypeScript: 3 } });
  expect(sessions[0]?.commits.fixes).toBe(1);
  db.close();
});

test("a fork counts only what came after it", async () => {
  const root = folder();
  const { chat, say } = open(join(root, "opencode.db"));
  chat("ses_first", 0);
  chat("ses_fork", 500);
  for (const name of ["ses_first", "ses_fork"]) {
    say(name, 1, user, [text("start")]);
    say(name, 2, assistant, []);
  }
  say("ses_fork", 501, user, [text("and again")]);
  say("ses_fork", 502, assistant, []);
  const { sessions } = await read(root);
  expect(sessions.map((one) => [one.prompts.length, one.usage[0]?.input])).toEqual([
    [1, 60],
    [1, 60],
  ]);
});

test("reads OpenCode 2, and an upgraded chat only once", async () => {
  const root = folder();
  const { chat, say, upgrade, newChat, newSay } = open(join(root, "opencode.db"));
  chat("ses_old", 0);
  say("ses_old", 1, user, [text("start")]);
  upgrade();
  newChat("ses_old", 0);
  const answer = { agent: "build", model: { id: "claude-opus-4.5" }, tokens: used, content: [] };
  const wrote = (name: string, said: string, metadata: Data) => ({
    type: "tool",
    name: "write",
    state: {
      status: "completed",
      input: { path: `/work/app/${name}`, content: "one\ntwo\n" },
      content: [{ type: "text", text: said }],
      metadata,
    },
    time: { created: at(10), ran: at(11), completed: at(12) },
  });
  newSay("ses_old", 1, "user", { text: "start" });
  // Chats from before the upgrade keep their parts inside the message.
  newSay("ses_old", 2, "assistant", {
    ...answer,
    content: [text("ok"), wrote("a.ts", "Wrote file successfully.", { exists: false })],
  });
  newChat("ses_new", 1000);
  newSay("ses_new", 1001, "user", { text: "make a plan" });
  newSay("ses_new", 1002, "synthetic", { text: "nobody typed this" });
  newSay("ses_new", 1003, "assistant", { ...answer, agent: "plan" }, [
    wrote("b.ts", "Created file successfully: b.ts", {}),
    wrote("c.ts", "Wrote file successfully: c.ts", {}),
    text("done"),
  ]);
  newSay("ses_new", 1020, "idle", { outcome: "interrupted" });
  newSay("ses_new", 1030, "user", { text: "never answered" });
  const { sessions, skipped } = await read(root);
  expect(skipped).toBe(0);
  expect(
    sessions.map((one) => [one.prompts.length, one.written.lines, one.habits, one.usage[0]?.model]),
  ).toEqual([
    [1, 2, { interruptions: 0, planned: 0, handsOff: 0, long: 0 }, "Claude Opus 4.5"],
    [2, 2, { interruptions: 1, planned: 1, handsOff: 0, long: 0 }, "Claude Opus 4.5"],
  ]);
});

test("reads a database last written this year or earlier, and reports rows it can't read", async () => {
  const root = folder();
  const path = join(root, "opencode-dev.db");
  const { db, chat, say } = open(path);
  chat("ses_a", 0);
  say("ses_a", 1, user, [text("hi"), { type: "tool", tool: 7 }]);
  say("ses_a", 2, { role: "assistant" }, []);
  say("ses_a", -365 * 86_400, user, [text("last year")]);
  db.run("pragma wal_checkpoint(truncate)");
  db.close();
  // Unmerged changes can be newer than the file they belong to.
  await utimes(path, new Date(2025, 1, 1), new Date(2025, 1, 1));
  const { sessions, skipped } = await read(root);
  expect(sessions.map((one) => one.prompts.length)).toEqual([1]);
  expect(skipped).toBe(2);
});

test("choosing the folder again replaces a database and its unmerged changes", () => {
  const file = (path: string, lastModified: number) => ({
    path,
    file: new File(["x"], path, { lastModified }),
  });
  const rollout = file("sessions/rollout-1.jsonl", 1);
  const before = [file("opencode/opencode.db", 1), file("opencode/opencode.db-wal", 2), rollout];
  const after = file("opencode/opencode.db", 3);
  expect(added(before, [after])).toEqual([rollout, after]);
});

const chatOf = (n: number, name: string) =>
  `.gemini/antigravity/brain/${uuid(n)}/.system_generated/logs/${name}.jsonl`;

test("reads Antigravity's fullest transcript of each chat", async () => {
  let index = 0;
  const step = (second: number, source: string, type: string, extra: Data = {}) => ({
    step_index: index++,
    source,
    type,
    status: "DONE",
    created_at: new Date(at(second)).toISOString(),
    ...extra,
  });
  const rows = [
    step(0, "USER_EXPLICIT", "USER_INPUT", {
      content:
        "<USER_REQUEST>\nfix this shit\n</USER_REQUEST>\n<ADDITIONAL_METADATA>SECRET</ADDITIONAL_METADATA>",
    }),
    step(5, "MODEL", "PLANNER_RESPONSE", {
      content: "ok",
      tool_calls: [
        {
          name: "write_to_file",
          args: {
            TargetFile: '"/work/app/a.go"',
            CodeContent: '"one\\ntwo\\n"',
            Overwrite: "false",
          },
        },
      ],
    }),
    step(10, "MODEL", "GENERIC", { content: "wrote it" }),
    step(12, "MODEL", "PLANNER_RESPONSE", {
      tool_calls: [
        {
          name: "replace_file_content",
          args: {
            TargetFile: "/work/app/a.go",
            TargetContent: "one",
            ReplacementContent: "one\n1",
          },
        },
        { name: "run_command", args: { CommandLine: "go test ./...", WaitMs: 500 } },
      ],
    }),
    step(60, "MODEL", "GENERIC", { content: "SECRET" }),
    step(61, "SYSTEM", "GENERIC", { content: "SECRET" }),
  ];
  const survey = await readLogs(
    await logs({
      [chatOf(1, "transcript_full")]: rows.toReversed(),
      [chatOf(1, "transcript")]: rows.slice(0, 1),
      [chatOf(2, "transcript")]: rows.slice(0, 1),
    }),
    { year: 2026, exclude: [] },
  );
  const sessions = survey.finish();
  expect(survey.linesSkipped).toBe(0);
  expect(sessions.map((one) => [one.source, one.id, one.prompts.length])).toEqual([
    ["antigravity", scrambled(uuid(1)), 1],
    ["antigravity", scrambled(uuid(2)), 1],
  ]);
  expect(sessions[0]).toMatchObject({
    tools: { Edit: 2, Shell: 1 },
    written: { lines: 3, languages: { Go: 3 } },
    spent: { Coding: 12, Testing: 48 },
    spoken: { swears: { shit: 1 } },
    usage: [],
  });
  expect(JSON.stringify(sessions)).not.toContain("SECRET");
});

test("names a model the same way whoever serves it", () => {
  expect(
    [
      "anthropic/claude-opus-4.5",
      "claude-sonnet-4-5-thinking",
      "claude-3.5-sonnet",
      "kimi-k2.5",
      "kimi-k2-thinking",
      "minimax-m2.1-free",
      "z-ai/glm-5.2:free",
      "gemini-3-pro-preview",
      "gemini-3.1-pro-high",
      "deepseek-v3.2",
      "gpt-5.2-codex",
      "acme-secret-9",
    ].map(modelFor),
  ).toEqual([
    "Claude Opus 4.5",
    "Claude Sonnet 4.5",
    "Claude Sonnet 3.5",
    "Kimi 2.5",
    "Kimi 2",
    "MiniMax 2.1",
    "GLM 5.2",
    "Gemini 3 Pro",
    "Gemini 3.1 Pro",
    "DeepSeek 3.2",
    "GPT 5.2 Codex",
    "other",
  ]);
});
