import { afterEach, describe, expect, test } from "bun:test";
import { type Log, read as readLogs } from "../collector/read.ts";
import { linesAdded } from "../collector/survey.ts";
import { activityFor } from "../src/lib/activities.ts";
import { upload } from "../src/lib/wire.ts";
import { claude, codexMeta, codexRow, codexTokens, logs, scrambled, use, uuid } from "./logs.ts";

const read = async (logs: Log[], exclude: string[] = []) => {
  const survey = await readLogs(logs, { year: 2026, exclude });
  return { survey, sessions: survey.finish() };
};
const T = (minute: number, second = 0) =>
  new Date(Date.UTC(2026, 2, 2, 10, minute, second)).toISOString();
const output = (sessions: { usage: { output: number }[] }[]) =>
  sessions.flatMap((one) => one.usage).reduce((sum, row) => sum + row.output, 0);

afterEach(() => {
  process.env.TZ = "UTC";
});

describe("Claude Code", () => {
  test("counts a message once however many rows repeat its usage", async () => {
    const one = claude(1);
    const { sessions } = await read(
      await logs({
        [`claude/projects/a/${uuid(1)}.jsonl`]: [
          one.ask(T(0), "fix it"),
          one.answer(T(1), "m1", 3),
          one.answer(T(1, 5), "m1", 90),
          one.answer(T(1, 9), "m1", 90),
        ],
      }),
    );
    expect(sessions[0]?.usage).toEqual([
      {
        day: "2026-03-02",
        model: "Claude Opus 5.6",
        input: 10,
        cacheWrite: 20,
        cacheRead: 30,
        output: 90,
      },
    ]);
  });

  test("counts a fork's copied rows once, with or without the original", async () => {
    const [first, fork] = [claude(1), claude(2)];
    const from = (n: number) => ({ forkedFrom: { sessionId: uuid(1), messageUuid: `u${n}` } });
    const copied = [
      fork.ask(T(0), "fix it", from(1)),
      fork.answer(T(1), "m1", 50, use("t1", "Read"), from(2)),
    ];
    const own = [fork.ask(T(9), "now this"), fork.answer(T(10), "m2", 7)];
    const original = [first.ask(T(0), "fix it"), first.answer(T(1), "m1", 50, use("t1", "Read"))];
    const both = await read(
      await logs({
        [`claude/projects/a/${uuid(1)}.jsonl`]: original,
        [`claude/projects/a/${uuid(2)}.jsonl`]: [...copied, ...own],
      }),
    );
    expect(output(both.sessions)).toBe(57);
    expect(both.sessions.map((one) => one.prompts.length)).toEqual([1, 1]);
    const orphan = await read(
      await logs({ [`claude/projects/a/${uuid(2)}.jsonl`]: [...copied, ...own] }),
    );
    expect(output(orphan.sessions)).toBe(57);
    expect(orphan.sessions[0]?.tools).toEqual({ Read: 1 });
  });

  test("counts only what a person typed as a prompt", async () => {
    const one = claude(1);
    const { sessions } = await read(
      await logs({
        [`claude/projects/a/${uuid(1)}.jsonl`]: [
          one.ask(T(0), "please fix it, thanks"),
          one.answer(T(1), "m1", 5, use("t1", "Bash", { command: "ls" })),
          one.result(T(2), "t1"),
          one.ask(T(3), "<command-name>/clear</command-name>"),
          one.ask(T(3), "a note", { isMeta: true }),
          one.ask(T(4), "[Request interrupted by user]"),
          one.ask(T(5), [{ type: "text", text: "WHY DID YOU DO THAT" }], {
            permissionMode: "plan",
          }),
        ],
      }),
    );
    expect(sessions[0]?.prompts).toHaveLength(2);
    expect(sessions[0]?.habits).toEqual({ interruptions: 1, planned: 1, handsOff: 0, long: 0 });
  });

  test("knows which prompts went out with approvals off", async () => {
    const one = claude(1);
    const { sessions } = await read(
      await logs({
        [`claude/projects/a/${uuid(1)}.jsonl`]: [
          one.ask(T(0), "careful now", { permissionMode: "default" }),
          one.ask(T(1), "ship it", { permissionMode: "bypassPermissions" }),
          one.ask(T(2), "and again", { permissionMode: "auto" }),
          one.ask(T(3), "wait", { permissionMode: "plan" }),
        ],
      }),
    );
    expect(sessions[0]?.habits).toEqual({ interruptions: 0, planned: 1, handsOff: 2, long: 0 });
  });

  test("a long prompt is 40 typed words, and a paste isn't one", async () => {
    const one = claude(1);
    const { sessions } = await read(
      await logs({
        [`claude/projects/a/${uuid(1)}.jsonl`]: [
          one.ask(T(0), "so ".repeat(40)),
          one.ask(T(1), "so ".repeat(39)),
          one.ask(T(2), `look at this \`\`\`${"log ".repeat(60)}\`\`\``),
          one.ask(T(3), "so ".repeat(400)),
        ],
      }),
    );
    expect(sessions[0]?.habits.long).toBe(1);
  });

  test("counts only listed words, and none from code, paths or pasted text", async () => {
    const one = claude(1);
    const { sessions } = await read(
      await logs({
        [`claude/projects/a/${uuid(1)}.jsonl`]: [
          one.ask(
            T(0),
            "Lets fix acme-corp, fixing `why` in src/why/fix.ts pls. WTF, fucking hell",
          ),
          one.ask(T(1), "[Attached image saved at: /tmp/wait.png] ```\nwhy wait\n``` shipped"),
          one.ask(T(2), `why ${"log line ".repeat(200)}`),
        ],
      }),
    );
    expect(sessions[0]?.spoken).toEqual({
      words: { "let's": 1, fix: 2, please: 1, ship: 1 },
      swears: { wtf: 1, fuck: 1 },
    });
  });

  test("counts prompts sent while the agent was busy, once each", async () => {
    const one = claude(1);
    const busy = (id: string, attachment: Record<string, unknown> = {}) => ({
      ...one.ask(T(2), ""),
      type: "attachment",
      attachment: {
        type: "queued_command",
        commandMode: "prompt",
        source_uuid: id,
        prompt: "please hurry",
        ...attachment,
      },
    });
    const { sessions } = await read(
      await logs({
        [`claude/projects/a/${uuid(1)}.jsonl`]: [
          one.ask(T(0), "go"),
          one.answer(T(1), "m1", 5),
          busy("q1"),
          busy("q1"),
          busy("q2", { prompt: [{ type: "text", text: "and this" }] }),
          busy("q3", { origin: { kind: "peer" } }),
          busy("q4", { commandMode: "task-notification" }),
        ],
      }),
    );
    expect(sessions[0]?.prompts).toHaveLength(3);
    expect(sessions[0]?.spoken.words.please).toBe(1);
  });

  test("leaves out messages other agents sent, and files their sessions as helpers", async () => {
    const [mine, sent] = [claude(1), claude(2)];
    const { sessions } = await read(
      await logs({
        [`claude/projects/a/${uuid(1)}.jsonl`]: [
          mine.ask(T(0), "go"),
          mine.ask(T(1), "Update on pull request #12 (https://github.com/a/b/pull/12): please fix"),
          mine.ask(T(2), '[T3 Code: the agent in T3 thread "x" sent this] thanks'),
          mine.ask(T(3), "Update on pull request 12?"),
        ],
        [`claude/projects/a/${uuid(2)}.jsonl`]: [
          sent.ask(T(0), "Act as the review sub-agent for this task. Read it."),
          sent.answer(T(1), "m1", 5),
        ],
      }),
    );
    expect(sessions.map((s) => [s.kind, s.prompts.length])).toEqual([
      ["session", 2],
      ["subagent", 0],
    ]);
    expect(sessions[0]?.spoken.words).toEqual({ update: 1, pull: 1 });
  });

  test("files a subagent's rows as a subagent, not a session", async () => {
    const one = claude(1);
    const side = { agentId: "abc", isSidechain: true };
    const { sessions } = await read(
      await logs({
        [`claude/projects/a/${uuid(1)}.jsonl`]: [one.ask(T(0), "go"), one.answer(T(1), "m1", 5)],
        [`claude/projects/a/${uuid(1)}/subagents/agent-abc.jsonl`]: [
          one.ask(T(1), "look around", side),
          one.answer(T(2), "m2", 6, undefined, side),
        ],
      }),
    );
    expect(sessions.map((s) => [s.kind, s.prompts.length])).toEqual([
      ["session", 1],
      ["subagent", 0],
    ]);
  });

  test("Claude prefers shell diffs, excludes concurrent edits and keeps no command output", async () => {
    const one = claude(1);
    const diff = {
      files: [
        { filePath: "/secret/a.ts", hunks: [{ lines: [" old", "-before", "+secret", "+new"] }] },
        { filePath: "/secret/b.py", hunks: [{ lines: ["+added"] }] },
      ],
    };
    const write = "cat > secret.ts <<END\na\nb\nc\nd\nEND";
    const run = (id: string, command: string, result: object, failed = false) => [
      one.answer(T(0), id, 2, use(id, "Bash", { command })),
      one.result(T(1), id, { toolUseResult: result }, failed),
    ];
    const { sessions } = await read(
      await logs({
        [`${uuid(1)}.jsonl`]: [
          ...run("a", write, { bashEditDiff: diff }),
          ...run("b", write, { bashEditDiff: { ...diff, shared: true } }),
          ...run("c", write, {}),
          ...run("d", write, { bashEditDiff: diff }, true),
          ...run("e", "git checkout main", { bashEditDiff: diff }),
          ...run("f", "git commit -F secret", {
            stdout: "[main abcdef1] Fix secret\n 1 file changed",
          }),
        ],
      }),
    );
    expect(sessions[0]?.written).toEqual({
      lines: 7,
      inferred: 4,
      languages: { Python: 1, TypeScript: 6 },
    });
    expect(sessions[0]?.commits.fixes).toBe(1);
    expect(JSON.stringify(sessions)).not.toContain("secret");
  });

  test("counts lines and commits only from work that succeeded", async () => {
    const one = claude(1);
    const patch = [{ lines: [" same", "-old", "+new", "+newer"] }];
    const { sessions } = await read(
      await logs({
        [`claude/projects/a/${uuid(1)}.jsonl`]: [
          one.answer(
            T(0),
            "m1",
            1,
            use("w", "Write", { file_path: "/work/a.py", content: "a\nb\nc\n" }),
          ),
          one.result(T(1), "w", { toolUseResult: { type: "create", structuredPatch: [] } }),
          one.answer(
            T(2),
            "m2",
            1,
            use("e", "Edit", { file_path: "/work/b.tsx", old_string: "x", new_string: "x\ny" }),
          ),
          one.result(T(3), "e", { toolUseResult: { structuredPatch: patch } }),
          one.answer(T(4), "m3", 1, use("bad", "Edit", { old_string: "x", new_string: "y\nz" })),
          one.result(T(5), "bad", { toolUseResult: "Error: no match" }, true),
          one.answer(T(6), "m4", 1, use("big", "Write", { content: "z\n".repeat(2001) })),
          one.result(T(7), "big"),
          ...["Add tabs", "Fix tabs"].flatMap((subject, i) => [
            one.answer(
              T(8 + i),
              subject,
              1,
              use(subject, "Bash", { command: `git commit -m "${subject}"` }),
            ),
            one.result(T(8 + i, 5), subject, {}, i === 1),
          ]),
        ],
      }),
    );
    expect(sessions[0]?.written).toEqual({
      lines: 5,
      languages: { Python: 3, TypeScript: 2 },
    });
    expect(sessions[0]?.commits).toEqual({ features: 1, fixes: 0, other: 0 });
  });
});

describe("Codex", () => {
  test("a newer turn can't hide prompts, patches or tokens from before an upgrade", async () => {
    const { sessions } = await read(
      await logs({
        "codex/sessions/rollout-a.jsonl": [
          codexMeta(1),
          codexRow("event_msg", T(0), { type: "task_started" }),
          codexRow("event_msg", T(0), { type: "user_message", message: "ship it" }),
          codexRow("response_item", T(1), {
            type: "custom_tool_call",
            name: "apply_patch",
            input: "*** Begin Patch\n*** Add File: a.rs\n+fn main() {}\n*** End Patch",
          }),
          codexRow("event_msg", T(1), {
            type: "token_count",
            info: { total_token_usage: codexTokens(19), last_token_usage: codexTokens(19) },
          }),
          codexRow("event_msg", T(2), { type: "task_started" }),
          codexRow("event_msg", T(2), { type: "user_message", message: "ship it" }),
          codexRow("event_msg", T(2), {
            type: "item_completed",
            item: { type: "UserMessage", content: [{ text: "ship it" }] },
          }),
          codexRow("event_msg", T(3), {
            type: "item_completed",
            item: { type: "FileChange", status: "completed", changes: {} },
          }),
          codexRow("token_usage_record", T(3), { response_id: "r1", usage: codexTokens(10) }),
        ],
      }),
    );
    expect(sessions[0]?.prompts).toHaveLength(2);
    expect(sessions[0]?.patterns?.hits[0]?.slice(1)).toEqual([2, 2, 2]);
    expect(sessions[0]?.written.lines).toBe(1);
    expect(output(sessions)).toBe(29);
  });

  test("reads mixed-format prompts once even beside newer completed items", async () => {
    const prompt = codexRow("event_msg", T(1), { type: "user_message", message: "ship it!" });
    const done = (item: object) => codexRow("event_msg", T(2), { type: "item_completed", item });
    const { sessions } = await read(
      await logs({
        "codex/sessions/rollout-a.jsonl": [
          codexMeta(1),
          prompt,
          done({
            type: "CommandExecution",
            command: ["sh", "-c", "cat > app.ts <<EOF\nhello\nEOF"],
            exit_code: 0,
          }),
        ],
        "codex/sessions/rollout-b.jsonl": [
          codexMeta(2),
          prompt,
          done({ type: "UserMessage", content: [{ text: "ship it!" }] }),
          done({ type: "Reasoning" }),
        ],
      }),
    );
    expect(sessions.map((s) => s.prompts.length)).toEqual([1, 1]);
    expect(sessions.map((s) => s.patterns?.eligible)).toEqual([1, 1]);
    expect(sessions.reduce((sum, s) => sum + (s.written.inferred ?? 0), 0)).toBe(1);
  });
  test("counts each response once and ignores a running total that includes a parent", async () => {
    const usage = (id: string, out: number) =>
      codexRow("token_usage_record", T(2), { response_id: id, usage: codexTokens(out) });
    const { sessions } = await read(
      await logs({
        "codex/sessions/2026/rollout-a.jsonl": [
          codexMeta(1),
          codexRow("turn_context", T(1), { model: "gpt-6.3-astra" }),
          codexRow("event_msg", T(1), { type: "user_message", message: "go" }),
          usage("r1", 40),
          usage("r1", 40),
          usage("r2", 5),
          codexRow("event_msg", T(3), {
            type: "token_count",
            info: { total_token_usage: codexTokens(9_000), last_token_usage: codexTokens(5) },
          }),
        ],
      }),
    );
    expect(sessions[0]?.usage).toEqual([
      {
        day: "2026-03-02",
        model: "GPT 6.3 Astra",
        input: 80,
        cacheWrite: 0,
        cacheRead: 120,
        output: 45,
      },
    ]);
  });

  test("knows when nobody had to approve anything", async () => {
    const turn = (settings: object, minute: number) => [
      codexRow("turn_context", T(minute), { model: "gpt-6.3-astra", ...settings }),
      codexRow("event_msg", T(minute), { type: "user_message", message: `go ${minute}` }),
    ];
    const { sessions } = await read(
      await logs({
        "codex/sessions/rollout-a.jsonl": [
          codexMeta(1),
          ...turn({}, 1),
          ...turn({ approval_policy: "on-request", approvals_reviewer: "user" }, 2),
          ...turn({ approval_policy: "never" }, 3),
          ...turn({ approval_policy: "on-request", approvals_reviewer: "auto_review" }, 4),
          ...turn({ approval_policy: { granular: { sandbox_approval: false } } }, 5),
          ...turn({ approval_policy: { granular: { sandbox_approval: true } } }, 6),
          ...turn({ approval_policy: { someday: 1 } }, 7),
        ],
      }),
    );
    expect(sessions[0]?.prompts).toHaveLength(7);
    expect(sessions[0]?.habits.handsOff).toBe(3);
  });

  test("falls back to last-turn amounts in older logs, once for each total", async () => {
    const turn = (total: number, last: number) =>
      codexRow("event_msg", T(2), {
        type: "token_count",
        info: { total_token_usage: codexTokens(total), last_token_usage: codexTokens(last) },
      });
    const { sessions } = await read(
      await logs({
        "codex/sessions/rollout-a.jsonl": [
          codexMeta(1),
          codexRow("event_msg", T(1), { type: "user_message", message: "go" }),
          turn(1_010, 10),
          turn(1_010, 10),
          turn(1_030, 20),
        ],
      }),
    );
    expect(output(sessions)).toBe(30);
    expect(sessions[0]?.prompts).toHaveLength(1);
  });

  test("skips the history a subagent copied from its parent", async () => {
    const record = (ordinal: number, id: string, out: number) =>
      codexRow(
        "token_usage_record",
        T(2),
        { response_id: id, usage: codexTokens(out) },
        { ordinal },
      );
    const { sessions } = await read(
      await logs({
        "codex/sessions/rollout-a.jsonl": [
          codexMeta(2, {
            source: { subagent: { thread_spawn: { parent: "x" } } },
            subagent_history_start_ordinal: 10,
          }),
          codexMeta(1),
          record(3, "parent", 500),
          record(11, "own", 8),
        ],
      }),
    );
    expect(sessions.map((one) => [one.kind, output([one])])).toEqual([["subagent", 8]]);
  });

  test("reads a session once when it's both live and archived", async () => {
    const rows = [
      codexMeta(1),
      codexRow("event_msg", T(1), { type: "user_message", message: "go" }),
      codexRow("token_usage_record", T(2), { response_id: "r1", usage: codexTokens(4) }),
    ];
    const { sessions } = await read(
      await logs({
        "codex/sessions/rollout-a.jsonl": rows,
        "codex/archived_sessions/rollout-a.jsonl": rows.slice(0, 2),
      }),
    );
    expect(sessions).toHaveLength(1);
    expect(output(sessions)).toBe(4);
  });

  test("counts lines from finished patches and commits from commands that worked", async () => {
    const item = (extra: Record<string, unknown>) =>
      codexRow("event_msg", T(2), { type: "item_completed", item: extra });
    const patch = (status: string) =>
      item({
        type: "FileChange",
        status,
        changes: {
          "/work/a.ts": { type: "update", unified_diff: "+++ b/a.ts\n@@ -1 +1,2 @@\n-x\n+y\n+z\n" },
          "/work/b.ts": { type: "add", content: "one\ntwo\nthree\n" },
        },
      });
    const { sessions } = await read(
      await logs({
        "codex/sessions/rollout-a.jsonl": [
          codexMeta(1),
          codexRow("token_usage_record", T(1), { response_id: "r1", usage: codexTokens(4) }),
          patch("completed"),
          patch("failed"),
          ...[0, 1].map((exit_code) =>
            item({
              type: "CommandExecution",
              command: ["zsh", "-lc", 'git commit -m "Fix a"'],
              exit_code,
            }),
          ),
        ],
      }),
    );
    expect(sessions[0]?.written).toEqual({
      lines: 5,
      languages: { TypeScript: 5 },
    });
    expect(sessions[0]?.commits).toEqual({ features: 0, fixes: 1, other: 0 });
  });
});

test("reads languages from an older Codex patch, one file at a time", async () => {
  const input = [
    "*** Begin Patch",
    "*** Add File: /work/a.rs",
    "+one",
    "+two",
    "*** Update File: /work/notes.md",
    "@@",
    "-old",
    "+new",
    "*** End Patch",
  ].join("\n");
  const { sessions } = await read(
    await logs({
      "codex/sessions/rollout-a.jsonl": [
        codexMeta(1),
        codexRow("response_item", T(1), { type: "custom_tool_call", name: "apply_patch", input }),
        codexRow("event_msg", T(2), { type: "user_message", message: "go" }),
      ],
    }),
  );
  expect(sessions[0]?.written).toEqual({ lines: 3, languages: { Rust: 2 } });
});

test("tells new lines from moved ones", () => {
  expect(linesAdded("a\nb", "b\na\nc")).toBe(1);
  expect(linesAdded("a\na", "a\na\na")).toBe(1);
});

test("tells what a command is for, going by what runs and not by what it says", () => {
  for (const [command, activity] of [
    ["cd a && git -C b commit -m x", "Shipping"],
    ["git commit -qF - <<'EOF'\nran the tests\nEOF", "Shipping"],
    ["cat > a.ts <<'EOF'\ngit push\nEOF", "Coding"],
    ["sed -i '' 's/a/b/' a.ts", "Coding"],
    ["uv run --project api pytest -n auto 2>&1 | tail -5", "Testing"],
    ["cd web && bun run typecheck", "Testing"],
    ["curl -s https://example.com", "Research"],
    ['rg "git push" src 2>/dev/null', "Reading"],
    ["git log --oneline | head", "Reading"],
    ["./start.sh", "Running things"],
  ] as const)
    expect([command, activityFor("Shell", command)]).toEqual([command, activity]);
});

test("times each activity, and leaves out long pauses", async () => {
  const one = claude(1);
  const { sessions } = await read(
    await logs({
      [`claude/projects/a/${uuid(1)}.jsonl`]: [
        one.ask(T(0), "go"),
        // A minute to write the search, and two more to hear back.
        one.answer(T(1), "m1", 5, use("t1", "WebSearch")),
        one.result(T(3), "t1"),
        // Working out the next step is part of it. The answer at the end is just talk.
        one.answer(T(3, 30), "m3", 5),
        one.answer(T(4), "m4", 5, use("t2", "Bash", { command: "bun test" })),
        one.result(T(5), "t2"),
        one.answer(T(6), "m5", 5),
        // Nobody was here for the next half hour, and then it talked for a minute.
        one.ask(T(33), "still there?"),
        one.answer(T(34), "m2", 5),
      ],
      "codex/sessions/rollout-a.jsonl": [
        codexMeta(2),
        codexRow("event_msg", T(1), {
          type: "item_completed",
          item: { type: "UserMessage", content: [{ type: "text", text: "go" }] },
        }),
        codexRow("event_msg", T(3), {
          type: "item_completed",
          item: { type: "FileChange", status: "completed", changes: {} },
        }),
      ],
    }),
  );
  expect(sessions.map((s) => s.spent)).toEqual([{ Research: 180, Testing: 120 }, { Coding: 120 }]);
});

test("splits usage by the computer's own calendar day", async () => {
  process.env.TZ = "America/Los_Angeles";
  const one = claude(1);
  const { sessions } = await read(
    await logs({
      [`claude/projects/a/${uuid(1)}.jsonl`]: [
        one.answer("2026-03-02T07:59:00.000Z", "m1", 1),
        one.answer("2026-03-02T08:01:00.000Z", "m2", 2),
      ],
    }),
  );
  expect(sessions[0]?.usage.map((row) => [row.day, row.output])).toEqual([
    ["2026-03-01", 1],
    ["2026-03-02", 2],
  ]);
});

test("leaves out other years and excluded folders, and reports rows it can't read", async () => {
  const one = claude(1);
  const folders = await logs({
    [`claude/projects/a/${uuid(1)}.jsonl`]: [
      one.ask("2025-12-30T10:00:00.000Z", "last year"),
      one.ask(T(0), "secret client work", { cwd: "/work/client/api" }),
      one.ask(T(1), "ok"),
      { type: "user", timestamp: "yesterday" },
      { type: "a-new-kind-of-row", anything: true },
    ],
  });
  const { survey, sessions } = await read(folders, ["/work/client"]);
  expect(sessions[0]?.prompts).toHaveLength(1);
  expect(survey.linesSkipped).toBe(1);
});

test("nothing secret in any free-text field reaches the upload", async () => {
  const S = "sk-SECRET-acme-corp";
  const one = claude(1);
  const { sessions } = await read(
    await logs({
      [`claude/projects/${S}/${uuid(1)}.jsonl`]: [
        one.ask(T(0), `deploy with ${S}`, { cwd: `/work/${S}`, gitBranch: S, slug: S, version: S }),
        one.answer(
          T(1),
          S,
          5,
          use(S, `mcp__${S}__run`, { command: `git commit -m ${S}`, content: S }),
          {
            requestId: S,
          },
        ),
        one.result(T(2), S, {
          toolUseResult: { stdout: S, structuredPatch: [{ lines: [`+${S}`] }] },
        }),
        one.answer(T(3), "m2", 5, use("t2", S, { file_path: S, new_string: S })),
        {
          ...one.answer(T(4), "m3", 5),
          message: { ...one.answer(T(4), "m3", 5).message, model: `internal-${S}` },
        },
      ],
      "codex/sessions/rollout-a.jsonl": [
        codexMeta(2, { cwd: `/work/${S}`, git: { branch: S, repository_url: S }, originator: S }),
        codexRow("turn_context", T(1), { model: S, cwd: S }),
        codexRow("event_msg", T(1), { type: "user_message", message: S }),
        codexRow("response_item", T(1), { type: "function_call", name: S, arguments: S }),
        codexRow("event_msg", T(2), {
          type: "item_completed",
          item: { type: S, command: [S], changes: { [S]: { type: "add", content: S } } },
        }),
        codexRow("event_msg", T(2), {
          type: "item_completed",
          item: {
            type: "FileChange",
            status: "completed",
            changes: { [S]: { type: "add", content: S } },
          },
        }),
        codexRow("token_usage_record", T(3), { response_id: S, usage: codexTokens(4) }),
      ],
    }),
  );
  const body = { version: 1, year: 2026, timeZone: "UTC", sessions };
  expect(sessions).toHaveLength(2);
  expect(upload.parse(body).sessions).toHaveLength(2);
  expect(JSON.stringify(body)).not.toMatch(/secret|acme|sk-/i);
  expect(sessions.flatMap((s) => s.usage.map((row) => row.model))).toContain("other");
});

describe("Claude Cowork", () => {
  const folder = `Claude/local-agent-mode-sessions/${uuid(8)}/${uuid(9)}/local_${uuid(7)}`;
  const one = claude(1);
  const rows = [
    one.ask(T(0), "please sort my receipts"),
    one.answer(T(1), "m1", 40, use("t1", "WebSearch")),
  ];

  test("reads its sessions, and not the audit log that repeats them", async () => {
    const { survey, sessions } = await read(
      await logs({
        [`${folder}/.claude/projects/-sessions-a/${uuid(1)}.jsonl`]: rows,
        [`${folder}/audit.jsonl`]: rows,
      }),
    );
    expect(survey.filesRead).toBe(1);
    expect(sessions).toHaveLength(1);
    expect(sessions[0]).toMatchObject({ id: scrambled(uuid(1)), tools: { Web: 1 } });
    expect(sessions[0]?.prompts).toHaveLength(1);
  });

  test("doesn't count a scheduled task as something the person typed", async () => {
    const { sessions } = await read(
      await logs({
        [`${folder}/.claude/projects/-sessions-a/${uuid(1)}.jsonl`]: [
          one.ask(T(0), '<scheduled-task name="tidy">Tidy my inbox</scheduled-task>'),
          one.answer(T(1), "m1", 40),
        ],
      }),
    );
    expect(sessions[0]?.prompts).toEqual([]);
  });
});
