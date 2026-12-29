import { z } from "zod";
import { activityFor } from "../src/lib/activities.ts";
import { toolFor } from "../src/lib/names.ts";
import { linesWith } from "./lines.ts";
import {
  isExcluded,
  linesAdded,
  plusLines,
  type Session,
  type Survey,
  type Tokens,
} from "./survey.ts";

const tokens = z.number().nullish();

/** Only read to count lines and languages, and to tell a test from a commit. A tool with other inputs reads as empty. */
const input = z
  .object({
    old_string: z.string(),
    new_string: z.string(),
    new_source: z.string(),
    content: z.string(),
    command: z.string(),
    file_path: z.string(),
    notebook_path: z.string(),
    edits: z.array(z.object({ old_string: z.string(), new_string: z.string() })),
  })
  .partial()
  .catch({});

const hunks = z.array(z.object({ lines: z.array(z.string()) }));

/** What a tool did. Only read to count lines and commits. */
const outcome = z
  .object({
    structuredPatch: hunks.optional().catch(undefined),
    stdout: z.string().optional().catch(undefined),
    /** What a shell command changed. Older versions don't say. */
    bashEditDiff: z
      .object({
        files: z.array(z.object({ filePath: z.string(), hunks })),
        /** Another agent was changing the same files, so it might be theirs. */
        shared: z.boolean().optional(),
      })
      .optional()
      .catch(undefined),
  })
  .nullish()
  .catch(null);

const row = z.object({
  type: z.enum(["user", "assistant"]),
  timestamp: z.iso.datetime(),
  sessionId: z.guid(),
  agentId: z.string().nullish(),
  cwd: z.string().optional(),
  isSidechain: z.boolean().optional(),
  isMeta: z.boolean().optional(),
  isCompactSummary: z.boolean().optional(),
  permissionMode: z.string().nullish(),
  promptSource: z.string().nullish(),
  /** Set on every row a forked session copied from the one it came from. */
  forkedFrom: z.object({ sessionId: z.string(), messageUuid: z.string() }).nullish(),
  toolUseResult: outcome,
  message: z.object({
    id: z.string().optional(),
    model: z.string().optional(),
    content: z.union([
      z.string(),
      z.array(
        z.object({
          type: z.string(),
          id: z.string().optional(),
          name: z.string().optional(),
          text: z.string().optional(),
          input: input.optional(),
          tool_use_id: z.string().optional(),
          is_error: z.boolean().nullish(),
        }),
      ),
    ]),
    usage: z
      .object({
        input_tokens: tokens,
        cache_creation_input_tokens: tokens,
        cache_read_input_tokens: tokens,
        output_tokens: tokens,
      })
      .optional(),
  }),
});
type Row = z.infer<typeof row>;

/** A prompt sent while the agent was busy is kept only like this, never as a user row. */
const queued = row
  .pick({ timestamp: true, sessionId: true, agentId: true, cwd: true, forkedFrom: true })
  .extend({
    type: z.literal("attachment"),
    attachment: z.object({
      type: z.literal("queued_command"),
      commandMode: z.literal("prompt"),
      source_uuid: z.string(),
      /** Set when another agent or a finished task sent it. */
      origin: z.never().optional(),
      isMeta: z.literal(false).optional(),
      prompt: z.union([z.string(), z.array(z.object({ text: z.string().optional() }))]),
    }),
  });

const MARKERS = ['"type":"user"', '"type":"assistant"', '"type":"queued_command"'];
const INTERRUPTED = "[Request interrupted by user";
/** Modes where edits land without a person saying yes to each one. */
const HANDS_OFF = new Set(["bypassPermissions", "dontAsk", "auto", "acceptEdits"]);
/** Slash-command echoes and notices Claude Code writes as if the person had sent them. */
const NOT_TYPED =
  /^\s*(?:<(?:command-|local-command|task-notification|scheduled-task|bash-)|Caveat: The messages below|This session is being continued)/;

/** What a tool call will have done, if it works. */
interface Plan {
  lines: number;
  path: string;
  command: string;
}

function planOf(name: string, asked: z.infer<typeof input>): Plan {
  const { old_string = "", new_string, new_source, content, edits = [] } = asked;
  const pairs =
    name === "Edit"
      ? [{ old_string, new_string: new_string ?? old_string }]
      : name === "MultiEdit"
        ? edits
        : name === "Write" || name === "NotebookEdit"
          ? [{ old_string: "", new_string: content ?? new_source ?? "" }]
          : [];
  return {
    lines: pairs.reduce((sum, one) => sum + linesAdded(one.old_string, one.new_string), 0),
    path: asked.file_path ?? asked.notebook_path ?? "",
    command: asked.command ?? "",
  };
}

const added = (patch: z.infer<typeof hunks>) =>
  plusLines(patch.flatMap((hunk) => hunk.lines).join("\n"));

function promptText(entry: Row): string | undefined {
  const { content } = entry.message;
  if (typeof content === "string") return content;
  if (content.some((block) => block.type === "tool_result")) return undefined;
  return content.map((block) => block.text ?? "").join("\n");
}

export class ClaudeReader {
  /** The highest usage seen per message, since every block repeats it. */
  readonly #spent = new Map<string, Tokens>();
  readonly #tools = new Set<string>();
  /** Edits and commands still waiting to hear whether they worked. */
  readonly #pending = new Map<string, Plan>();
  readonly #copies = new Set<string>();
  readonly #queued = new Set<string>();
  /** Each session's latest mode, since a queued prompt doesn't say. */
  readonly #modes = new Map<string, string>();
  readonly #sessionIds: Set<string>;

  constructor(
    readonly survey: Survey,
    sessionIds: string[],
  ) {
    this.#sessionIds = new Set(sessionIds);
  }

  async read(chunks: AsyncIterable<Uint8Array>): Promise<void> {
    for await (const line of linesWith(chunks, MARKERS)) {
      let json: unknown;
      try {
        json = JSON.parse(line);
      } catch {
        this.survey.linesSkipped += 1;
        continue;
      }
      const parsed = row.safeParse(json);
      if (parsed.success) this.#take(parsed.data);
      else if (this.#takeQueued(json)) continue;
      else if (looksLikeTurn(json)) this.survey.linesSkipped += 1;
    }
  }

  #takeQueued(json: unknown): boolean {
    const { data: entry } = queued.safeParse(json);
    if (!entry) return false;
    const { source_uuid: id, prompt } = entry.attachment;
    const ms = Date.parse(entry.timestamp);
    if (entry.agentId || this.#queued.has(id) || !this.#counts(ms, entry)) return true;
    this.#queued.add(id);
    const text =
      typeof prompt === "string" ? prompt : prompt.map((block) => block.text ?? "").join("\n");
    if (!NOT_TYPED.test(text))
      this.survey
        .session("claude-code", entry.sessionId.toLowerCase(), "session")
        .prompt(ms, text, {
          handsOff: HANDS_OFF.has(this.#modes.get(entry.sessionId) ?? ""),
        });
    return true;
  }

  #counts(ms: number, { cwd, forkedFrom }: Pick<Row, "cwd" | "forkedFrom">): boolean {
    if (!this.survey.inYear(ms) || isExcluded(cwd, this.survey.options.exclude)) return false;
    if (!forkedFrom) return true;
    // The original is still here and counts these rows itself.
    if (this.#sessionIds.has(forkedFrom.sessionId)) return false;
    if (this.#copies.has(forkedFrom.messageUuid)) return false;
    this.#copies.add(forkedFrom.messageUuid);
    return true;
  }

  #take(entry: Row): void {
    const ms = Date.parse(entry.timestamp);
    if (!this.#counts(ms, entry)) return;
    const session = entry.agentId
      ? this.survey.session("claude-code", `${entry.sessionId}/${entry.agentId}`, "subagent")
      : this.survey.session("claude-code", entry.sessionId.toLowerCase(), "session");
    session.touch(ms);
    if (entry.type === "assistant") this.#answer(session, ms, entry);
    else this.#ask(session, ms, entry);
  }

  #answer(session: Session, ms: number, { message }: Row): void {
    if (typeof message.content !== "string") {
      for (const block of message.content) {
        if (block.type !== "tool_use" || !block.name || !block.id) continue;
        if (this.#tools.has(block.id)) continue;
        this.#tools.add(block.id);
        session.tool(block.name);
        session.starts(ms, activityFor(toolFor(block.name), block.input?.command));
        const plan = planOf(block.name, block.input ?? {});
        if (plan.lines > 0 || plan.command) this.#pending.set(block.id, plan);
      }
    }
    if (!message.usage || !message.id || !message.model || message.model === "<synthetic>") return;
    const now: Tokens = {
      input: message.usage.input_tokens ?? 0,
      cacheWrite: message.usage.cache_creation_input_tokens ?? 0,
      cacheRead: message.usage.cache_read_input_tokens ?? 0,
      output: message.usage.output_tokens ?? 0,
    };
    const before = this.#spent.get(message.id) ?? {
      input: 0,
      cacheWrite: 0,
      cacheRead: 0,
      output: 0,
    };
    const top: Tokens = {
      input: Math.max(now.input, before.input),
      cacheWrite: Math.max(now.cacheWrite, before.cacheWrite),
      cacheRead: Math.max(now.cacheRead, before.cacheRead),
      output: Math.max(now.output, before.output),
    };
    this.#spent.set(message.id, top);
    session.spend(ms, message.model, {
      input: top.input - before.input,
      cacheWrite: top.cacheWrite - before.cacheWrite,
      cacheRead: top.cacheRead - before.cacheRead,
      output: top.output - before.output,
    });
  }

  #settle(session: Session, ms: number, entry: Row): void {
    if (typeof entry.message.content === "string") return;
    for (const { tool_use_id: id, is_error: failed } of entry.message.content) {
      if (id === undefined) continue;
      session.ends(ms);
      const plan = this.#pending.get(id);
      if (!plan) continue;
      this.#pending.delete(id);
      if (failed) continue;
      const result = entry.toolUseResult;
      if (plan.command) {
        const diff = result?.bashEditDiff;
        const changes = diff?.shared
          ? []
          : diff?.files.map((file) => ({ path: file.filePath, lines: added(file.hunks) }));
        session.shell(plan.command, result?.stdout, changes);
      } else {
        const patch = result?.structuredPatch;
        session.wrote(patch?.length ? added(patch) : plan.lines, plan.path);
      }
    }
  }

  #ask(session: Session, ms: number, entry: Row): void {
    this.#settle(session, ms, entry);
    if (entry.isSidechain || entry.isMeta || entry.isCompactSummary) return;
    if (entry.promptSource === "system") return;
    if (entry.permissionMode) this.#modes.set(entry.sessionId, entry.permissionMode);
    const text = promptText(entry);
    if (text === undefined || NOT_TYPED.test(text)) return;
    if (text.startsWith(INTERRUPTED)) session.interrupt();
    else
      session.prompt(ms, text, {
        planned: entry.permissionMode === "plan",
        handsOff: HANDS_OFF.has(entry.permissionMode ?? ""),
      });
  }
}

/** Tool output can quote a log line; only a real turn we failed to read is worth reporting. */
function looksLikeTurn(json: unknown): boolean {
  return z.object({ type: z.enum(["user", "assistant"]) }).safeParse(json).success;
}
