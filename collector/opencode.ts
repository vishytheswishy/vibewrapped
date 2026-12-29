import { z } from "zod";
import { activityFor } from "../src/lib/activities.ts";
import { toolFor } from "../src/lib/names.ts";
import type { SessionSample } from "../src/lib/wire.ts";
import { Database, type Pieces } from "./sqlite.ts";
import { isExcluded, linesAdded, plusLines, type Session, type Survey } from "./survey.ts";

const json = z.string().transform((text, context): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    context.addIssue({ code: "custom", message: "This isn't JSON." });
    return z.NEVER;
  }
});

const chat = z.object({
  id: z.string(),
  parent_id: z.string().nullable(),
  directory: z.string().nullable(),
  time_created: z.number(),
});

const tokens = z.object({
  input: z.number(),
  output: z.number(),
  reasoning: z.number().default(0),
  cache: z.object({ read: z.number(), write: z.number() }).default({ read: 0, write: 0 }),
});

const time = z.object({ created: z.number(), completed: z.number().optional() });

/** What a tool was asked and what it says it changed, read only to count. */
const tool = z.object({
  status: z.string(),
  input: z
    .object({
      command: z.string().optional(),
      filePath: z.string().optional(),
      path: z.string().optional(),
      content: z.string().optional(),
    })
    .catch({}),
  content: z.array(z.object({ text: z.string().optional() })).catch([]),
  output: z.string().optional().catch(undefined),
  metadata: z
    .object({
      exists: z.boolean().optional(),
      /** What a shell command ended with. */
      exit: z.number().nullish(),
      diff: z.string().optional(),
      files: z
        .array(
          z.object({
            filePath: z.string().optional(),
            file: z.string().optional(),
            patch: z.string().optional(),
          }),
        )
        .optional(),
    })
    .catch({}),
});

/** A message and its parts before OpenCode 2. */
const message = z.discriminatedUnion("role", [
  z.object({ role: z.literal("user"), time, agent: z.string().optional() }),
  z.object({
    role: z.literal("assistant"),
    time,
    modelID: z.string(),
    tokens: tokens.optional(),
    error: z.object({ name: z.string() }).optional(),
  }),
]);
const span = z.object({ start: z.number(), end: z.number().optional() });
const part = z.union([
  z.object({
    type: z.enum(["text", "reasoning"]),
    text: z.string(),
    synthetic: z.boolean().optional(),
    ignored: z.boolean().optional(),
    time: span.optional(),
  }),
  z.object({
    type: z.literal("tool"),
    tool: z.string(),
    state: tool.extend({ time: span.optional() }),
  }),
]);

/** The same since OpenCode 2, which kept old messages' parts inside them. */
const newPart = z.object({
  type: z.literal("tool"),
  name: z.string(),
  state: tool,
  time: time.extend({ ran: z.number().optional() }),
});
const newMessage = z.union([
  z.object({ type: z.literal("user"), data: z.object({ time, text: z.string() }) }),
  z.object({
    type: z.literal("assistant"),
    data: z.object({
      time,
      agent: z.string().optional(),
      model: z.object({ id: z.string() }),
      tokens: tokens.optional(),
      content: z.array(z.unknown()).default([]),
    }),
  }),
  z.object({
    type: z.literal("idle"),
    data: z.object({ time, outcome: z.string().optional() }),
  }),
]);
const NEW_TYPES = new Set(["user", "assistant", "idle"]);
const kindOf = z.object({ type: z.string() });

const OLD_PARTS = new Set(["text", "reasoning", "tool"]);

/** Lines a finished tool says it added to each file. */
function changes({ status, input, content, metadata }: z.infer<typeof tool>) {
  const path = input.filePath ?? input.path ?? "";
  if (status !== "completed") return [];
  if (metadata.files)
    return metadata.files.map((one) => ({
      path: one.filePath ?? one.file ?? "",
      lines: plusLines(one.patch ?? ""),
    }));
  if (metadata.diff !== undefined) return [{ path, lines: plusLines(metadata.diff) }];
  // Nothing says what an overwritten file held before, so only new ones count.
  const isNew =
    metadata.exists === false || content.some((one) => one.text?.startsWith("Created "));
  return isNew && input.content !== undefined
    ? [{ path, lines: linesAdded("", input.content) }]
    : [];
}

interface Chat {
  id: string;
  kind: SessionSample["kind"];
  began: number;
}

/** Reads the database OpenCode keeps its chats in. */
export class OpenCodeReader {
  readonly #seen = new Set<string>();

  constructor(readonly survey: Survey) {}

  async read(
    file: Pieces,
    log: Pieces | undefined,
    onRead: (bytes: number) => void,
  ): Promise<void> {
    const database = await Database.open(file, log, onRead);
    // An upgrade copies every chat into new tables and leaves the old ones behind.
    await this.#new(database, await this.#chats(database, "session_v2"));
    await this.#old(database, await this.#chats(database, "session"));
  }

  /** The chats in a table that haven't been read yet. */
  async #chats(database: Database, table: "session" | "session_v2"): Promise<Map<string, Chat>> {
    const chats = new Map<string, Chat>();
    const columns = ["id", "parent_id", "directory", "time_created"] as const;
    for await (const row of database.rows(table, [...columns])) {
      const { data } = chat.safeParse(row);
      if (!data) {
        this.survey.linesSkipped += 1;
        continue;
      }
      if (this.#seen.has(data.id)) continue;
      this.#seen.add(data.id);
      if (isExcluded(data.directory ?? undefined, this.survey.options.exclude)) continue;
      chats.set(data.id, {
        id: data.id,
        kind: data.parent_id ? "subagent" : "session",
        began: data.time_created,
      });
    }
    return chats;
  }

  /** The session a message counts towards. A fork starts with copies of older messages. */
  #session(chat: Chat | undefined, ms: number): Session | undefined {
    return chat && ms >= chat.began && this.survey.inYear(ms)
      ? this.survey.session("opencode", chat.id, chat.kind)
      : undefined;
  }

  #answer(
    session: Session,
    model: string,
    { created, completed }: z.infer<typeof time>,
    used: z.infer<typeof tokens> | undefined,
  ): void {
    if (completed !== undefined) session.touch(completed);
    if (!used) return;
    const { input, output, reasoning, cache } = used;
    if (input + output + reasoning + cache.read + cache.write === 0) return;
    session.spend(created, model, {
      input,
      cacheWrite: cache.write,
      cacheRead: cache.read,
      output: output + reasoning,
    });
  }

  #tool(
    session: Session,
    name: string,
    state: z.infer<typeof tool>,
    start: number | undefined,
    end: number | undefined,
  ): void {
    session.tool(name);
    if (start !== undefined) session.starts(start, activityFor(toolFor(name), state.input.command));
    if (end !== undefined) session.ends(end);
    if (state.status !== "completed" || state.metadata.exit) return;
    if (state.input.command) {
      const output = state.output ?? state.content.map((part) => part.text ?? "").join("\n");
      const hasDiff = state.metadata.files !== undefined || state.metadata.diff !== undefined;
      session.shell(state.input.command, output, hasDiff ? changes(state) : undefined);
    } else {
      for (const { lines, path } of changes(state)) session.wrote(lines, path);
    }
  }

  async #old(database: Database, chats: Map<string, Chat>): Promise<void> {
    if (chats.size === 0) return;
    const answers = new Map<string, Session>();
    const asked = new Map<
      string,
      { session: Session; ms: number; planned: boolean; said: string[] }
    >();
    for await (const row of database.rows("message", ["id", "session_id", "data"])) {
      const chat = chats.get(String(row.session_id));
      if (!chat) continue;
      const { data } = json.pipe(message).safeParse(row.data);
      if (!data) {
        this.survey.linesSkipped += 1;
        continue;
      }
      const ms = data.time.created;
      const session = this.#session(chat, ms);
      if (!session) continue;
      session.touch(ms);
      if (data.role === "user")
        asked.set(String(row.id), { session, ms, planned: data.agent === "plan", said: [] });
      else {
        answers.set(String(row.id), session);
        this.#answer(session, data.modelID, data.time, data.tokens);
        if (data.error?.name === "MessageAbortedError") session.interrupt();
      }
    }
    for await (const row of database.rows("part", ["message_id", "data"])) {
      const id = String(row.message_id);
      const question = asked.get(id);
      const session = question?.session ?? answers.get(id);
      if (!session) continue;
      const raw = json.safeParse(row.data).data;
      const { data } = part.safeParse(raw);
      if (!data) {
        const { data: kind } = kindOf.safeParse(raw);
        if (!kind || OLD_PARTS.has(kind.type)) this.survey.linesSkipped += 1;
      } else if (data.type === "tool") {
        const { state } = data;
        const { start, end } = state.time ?? {};
        this.#tool(session, data.tool, state, start, end);
      } else if (question) {
        if (data.type === "text" && !data.synthetic && !data.ignored) question.said.push(data.text);
      } else {
        if (data.time) session.touch(data.time.start);
        if (data.time?.end !== undefined) session.touch(data.time.end);
      }
    }
    for (const { session, ms, planned, said } of asked.values())
      this.#prompt(session, ms, said.join("\n"), planned);
  }

  /** A subagent's questions come from another agent, and some of a person's hold no words. */
  #prompt(session: Session, ms: number, said: string, planned: boolean): void {
    if (session.kind === "session" && said.trim()) session.prompt(ms, said, { planned });
  }

  async #new(database: Database, chats: Map<string, Chat>): Promise<void> {
    if (chats.size === 0) return;
    const answers = new Map<string, Session>();
    // Only the answer says whether a question was asked in plan mode.
    const waiting = new Map<Session, { ms: number; said: string }[]>();
    const answered = (session: Session, planned: boolean) => {
      for (const { ms, said } of waiting.get(session) ?? [])
        this.#prompt(session, ms, said, planned);
      waiting.delete(session);
    };
    const columns = ["id", "session_id", "type", "data"] as const;
    for await (const row of database.rows("session_message", [...columns])) {
      const chat = chats.get(String(row.session_id));
      if (!chat || !NEW_TYPES.has(String(row.type))) continue;
      const { data: entry } = newMessage.safeParse({
        type: row.type,
        data: json.safeParse(row.data).data,
      });
      if (!entry) {
        this.survey.linesSkipped += 1;
        continue;
      }
      const ms = entry.data.time.created;
      const session = this.#session(chat, ms);
      if (!session) continue;
      session.touch(ms);
      if (entry.type === "user") {
        const asked = waiting.get(session) ?? [];
        waiting.set(session, [...asked, { ms, said: entry.data.text }]);
      } else if (entry.type === "idle") {
        if (entry.data.outcome === "interrupted") session.interrupt();
      } else {
        answers.set(String(row.id), session);
        answered(session, entry.data.agent === "plan");
        this.#answer(session, entry.data.model.id, entry.data.time, entry.data.tokens);
        for (const one of entry.data.content) this.#newPart(session, one);
      }
    }
    for (const session of [...waiting.keys()]) answered(session, false);
    for await (const row of database.rows("session_part", ["message_id", "type", "data"])) {
      const session = answers.get(String(row.message_id));
      if (session && row.type === "tool") this.#newPart(session, json.safeParse(row.data).data);
    }
  }

  #newPart(session: Session, raw: unknown): void {
    if (kindOf.safeParse(raw).data?.type !== "tool") return;
    const { data } = newPart.safeParse(raw);
    if (!data) {
      this.survey.linesSkipped += 1;
      return;
    }
    const { state, time } = data;
    this.#tool(session, data.name, state, time.ran ?? time.created, time.completed);
  }
}
