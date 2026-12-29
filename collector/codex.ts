import { z } from "zod";
import { activityFor } from "../src/lib/activities.ts";
import { toolFor } from "../src/lib/names.ts";
import { linesWith } from "./lines.ts";
import { isExcluded, linesAdded, plusLines, type Survey, type Tokens } from "./survey.ts";

const usage = z.object({
  input_tokens: z.number(),
  cached_input_tokens: z.number().optional(),
  cache_write_input_tokens: z.number().optional(),
  output_tokens: z.number(),
});

const meta = z.object({
  id: z.guid(),
  cwd: z.string().optional(),
  source: z.unknown().optional(),
  /** Rows before this one were copied from the parent session. */
  subagent_history_start_ordinal: z.number().nullish(),
});

const text = z.array(z.object({ text: z.string().optional() }));

const change = z.object({
  type: z.string(),
  unified_diff: z.string().optional(),
  content: z.string().optional(),
});

/** A finished patch, read only to count lines and languages. */
const patched = z.object({
  type: z.literal("FileChange"),
  status: z.literal("completed"),
  changes: z.record(z.string(), change),
});

/** Read only to tell a test from a commit, and a fix from a feature. */
const ran = z.object({
  /** The command is the last part, after the shell. */
  command: z.array(z.string()).transform((parts) => parts.at(-1) ?? ""),
  exit_code: z.number().nullish(),
  aggregated_output: z.string().nullish(),
});

const linesIn = ({ type, unified_diff, content }: z.infer<typeof change>) =>
  unified_diff !== undefined
    ? plusLines(unified_diff)
    : type === "add"
      ? linesAdded("", content ?? "")
      : 0;

const payload = z.union([
  z.object({
    type: z.literal("item_completed"),
    item: z.looseObject({ type: z.string(), content: z.unknown().optional() }),
  }),
  z.object({
    type: z.literal("token_count"),
    info: z.object({ total_token_usage: usage, last_token_usage: usage }).nullish(),
  }),
  z.object({ type: z.literal("user_message"), message: z.string() }),
  z.object({
    type: z.enum(["function_call", "custom_tool_call"]),
    name: z.string(),
    input: z.string().optional(),
  }),
  z.object({ type: z.enum(["turn_aborted", "task_started", "task_complete", "agent_message"]) }),
]);

/** Whether a person has to say yes before Codex steps outside its sandbox. */
const approvals = z
  .object({
    approval_policy: z.union([
      z.string(),
      z.object({ granular: z.object({ sandbox_approval: z.boolean() }) }),
    ]),
    approvals_reviewer: z.string(),
  })
  .partial()
  .catch({})
  .transform(
    ({ approval_policy: policy, approvals_reviewer: reviewer }) =>
      policy === "never" ||
      (typeof policy === "object" && !policy.granular.sandbox_approval) ||
      reviewer === "auto_review",
  );

const row = z.union([
  z.object({ type: z.literal("session_meta"), timestamp: z.iso.datetime(), payload: meta }),
  z.object({
    type: z.literal("turn_context"),
    timestamp: z.iso.datetime(),
    ordinal: z.number().optional(),
    payload: z.looseObject({ model: z.string().optional(), cwd: z.string().optional() }),
  }),
  z.object({
    type: z.literal("token_usage_record"),
    timestamp: z.iso.datetime(),
    ordinal: z.number().optional(),
    payload: z.object({ response_id: z.string(), usage }),
  }),
  z.object({
    type: z.enum(["event_msg", "response_item"]),
    timestamp: z.iso.datetime(),
    ordinal: z.number().optional(),
    payload,
  }),
]);

const envelope = z.object({ type: z.string(), payload: z.object({ type: z.string() }).optional() });

const MARKERS = [
  "session_meta",
  "turn_context",
  "token_usage_record",
  "item_completed",
  "token_count",
  "user_message",
  "function_call",
  "custom_tool_call",
  "turn_aborted",
  "task_started",
  "task_complete",
].map((name) => `"type":"${name}"`);
const READ_TYPES = new Set(["session_meta", "turn_context", "token_usage_record"]);
const READ_PAYLOADS = new Set([
  "item_completed",
  "token_count",
  "user_message",
  "function_call",
  "custom_tool_call",
]);
/** Finished items that are the agent talking, not using a tool. */
const NOT_TOOLS = new Set([
  "UserMessage",
  "AgentMessage",
  "Reasoning",
  "ContextCompaction",
  "Plan",
]);

const split = (u: z.infer<typeof usage>): Tokens => {
  // Codex counts cached tokens inside input_tokens; Claude Code doesn't.
  const cacheRead = u.cached_input_tokens ?? 0;
  const cacheWrite = u.cache_write_input_tokens ?? 0;
  return {
    input: Math.max(0, u.input_tokens - cacheRead - cacheWrite),
    cacheWrite,
    cacheRead,
    output: u.output_tokens,
  };
};

const kinds = z.union([
  z
    .object({ subagent: z.object({ thread_spawn: z.unknown() }) })
    .transform(() => "subagent" as const),
  z.object({ subagent: z.unknown() }).transform(() => "background" as const),
  z.unknown().transform(() => "session" as const),
]);

export class CodexReader {
  readonly #sessions = new Set<string>();
  readonly #responses = new Set<string>();

  constructor(readonly survey: Survey) {}

  async read(chunks: AsyncIterable<Uint8Array>): Promise<void> {
    let head: z.infer<typeof meta> | undefined;
    let excluded = false;
    let model = "unknown";
    let handsOff = false;
    let runningTotal = -1;
    let sawRecord = false;
    let sawUserItem = false;
    let sawToolItem = false;
    // A chat may span an upgrade. Within each turn, prefer completed items and
    // response usage to their older echoes, independently for each kind of record.
    const olderUsage: [number, string, Tokens][] = [];
    const olderTools: [number, string][] = [];
    const olderPatches: string[] = [];
    const olderPrompts: [number, string, boolean][] = [];
    const finishTurn = () => {
      if (head && (olderUsage.length || olderTools.length || olderPrompts.length)) {
        const session = this.survey.session(
          "codex",
          head.id.toLowerCase(),
          kinds.parse(head.source),
        );
        if (!sawRecord)
          for (const [ms, name, tokens] of olderUsage) session.spend(ms, name, tokens);
        if (!sawToolItem) {
          for (const [ms, name] of olderTools) {
            session.tool(name);
            session.ends(ms, activityFor(toolFor(name)));
          }
          for (const patch of olderPatches)
            for (const part of patch.split(/^\*\*\* (?:Add|Update) File: /m).slice(1))
              session.wrote(plusLines(part), part.slice(0, part.indexOf("\n")).trim());
        }
        if (!sawUserItem && session.kind === "session") {
          for (const [ms, words, off] of olderPrompts) session.prompt(ms, words, { handsOff: off });
        }
      }
      olderUsage.length = olderTools.length = olderPatches.length = olderPrompts.length = 0;
      sawRecord = sawToolItem = sawUserItem = false;
    };

    for await (const line of linesWith(chunks, MARKERS)) {
      let json: unknown;
      try {
        json = JSON.parse(line);
      } catch {
        this.survey.linesSkipped += 1;
        continue;
      }
      const parsed = row.safeParse(json);
      if (!parsed.success) {
        const kind = envelope.safeParse(json);
        const known =
          kind.success &&
          (READ_TYPES.has(kind.data.type) || READ_PAYLOADS.has(kind.data.payload?.type ?? ""));
        if (known) this.survey.linesSkipped += 1;
        continue;
      }
      const entry = parsed.data;
      if (entry.type === "session_meta") {
        // A copied history brings its parent's header along; the first one is ours.
        if (head) continue;
        head = entry.payload;
        // The same session can sit in both the live and the archive folder.
        if (this.#sessions.has(head.id)) return;
        this.#sessions.add(head.id);
        excluded = isExcluded(head.cwd, this.survey.options.exclude);
        continue;
      }
      if (!head) continue;
      if ((entry.ordinal ?? Infinity) < (head.subagent_history_start_ordinal ?? 0)) continue;
      if (entry.type === "turn_context") {
        model = entry.payload.model ?? model;
        handsOff = approvals.parse(entry.payload);
        excluded = isExcluded(entry.payload.cwd ?? head.cwd, this.survey.options.exclude);
        continue;
      }
      const ms = Date.parse(entry.timestamp);
      if (excluded || !this.survey.inYear(ms)) continue;
      const session = this.survey.session("codex", head.id.toLowerCase(), kinds.parse(head.source));
      session.touch(ms);
      if (entry.type === "token_usage_record") {
        sawRecord = true;
        if (this.#responses.has(entry.payload.response_id)) continue;
        this.#responses.add(entry.payload.response_id);
        session.spend(ms, model, split(entry.payload.usage));
        continue;
      }
      const event = entry.payload;
      switch (event.type) {
        case "task_started":
          finishTurn();
          break;
        case "item_completed":
          if (event.item.type === "UserMessage") {
            sawUserItem = true;
            const said = text.safeParse(event.item.content);
            if (session.kind === "session") {
              const words = said.success ? said.data.map((part) => part.text ?? "").join("\n") : "";
              session.prompt(ms, words, { handsOff });
            }
          } else if (!NOT_TOOLS.has(event.item.type)) {
            sawToolItem = true;
            session.tool(event.item.type);
            const { data: run } = ran.safeParse(event.item);
            session.ends(ms, activityFor(toolFor(event.item.type), run?.command));
            if (run?.exit_code === 0) session.shell(run.command, run.aggregated_output ?? "");
            const { data: patch } = patched.safeParse(event.item);
            for (const [path, one] of Object.entries(patch?.changes ?? {}))
              session.wrote(linesIn(one), path);
          }
          break;
        case "token_count": {
          // The running total includes the parent's when a session is a fork, so add
          // up turns instead. A repeated total is the same turn reported again.
          const total = event.info?.total_token_usage.output_tokens;
          if (!event.info || total === runningTotal) break;
          runningTotal = total ?? runningTotal;
          olderUsage.push([ms, model, split(event.info.last_token_usage)]);
          break;
        }
        case "user_message":
          olderPrompts.push([ms, event.message, handsOff]);
          break;
        case "function_call":
        case "custom_tool_call":
          olderTools.push([ms, event.name]);
          if (event.name === "apply_patch" && event.input) olderPatches.push(event.input);
          break;
        case "turn_aborted":
          session.interrupt();
          break;
      }
    }

    finishTurn();
  }
}
