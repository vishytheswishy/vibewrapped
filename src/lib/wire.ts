import { z } from "zod";
import { ACTIVITIES } from "./activities.ts";
import { LANGUAGES } from "./languages.ts";
import { MODEL_LABEL, TOOLS } from "./names.ts";
import { PHRASES } from "./phrases.ts";
import { SWEARS, WORDS } from "./vocabulary.ts";

/**
 * Everything the collector sends. Every object is strict, and no field can hold
 * free text: a field that isn't here is rejected, not stored.
 */

export const SOURCES = ["claude-code", "codex", "opencode", "antigravity"] as const;
export type Source = (typeof SOURCES)[number];

const count = z.int().min(0).max(1e13);
const second = z.int().min(1_577_836_800).max(4_102_444_800);

const patterns = z
  .strictObject({
    eligible: count,
    short: count,
    questions: count,
    /** Public phrase ID, prompts containing it, starting with it, and nothing but it. */
    hits: z
      .array(
        z.tuple([
          z
            .int()
            .min(0)
            .max(PHRASES.length - 1),
          count,
          count,
          count,
        ]),
      )
      .max(PHRASES.length),
  })
  .refine(
    ({ eligible, short, questions, hits }) =>
      short <= eligible &&
      questions <= eligible &&
      new Set(hits.map(([id]) => id)).size === hits.length &&
      hits.every(
        ([, n, starts, whole]) => n > 0 && whole <= starts && starts <= n && n <= eligible,
      ),
  );
export type Patterns = z.infer<typeof patterns>;

/** Runtimes list different aliases, so ask whether the zone works, not whether it's listed. */
function isTimeZone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

export const sessionSample = z
  .strictObject({
    source: z.enum(SOURCES),
    /** A hash of the app's own ID, so the same chat never counts twice. */
    id: z.string().regex(/^[0-9a-f]{32}$/),
    /** "background" is the agent's own housekeeping: its tokens count and nothing else does. */
    kind: z.enum(["session", "subagent", "background"]),
    start: second,
    end: second,
    /** Stretches with no gap over five minutes, as [start, end] in seconds. */
    active: z.array(z.tuple([second, second])).max(20_000),
    /** When the person sent a prompt. Never what it said. */
    prompts: z.array(second).max(20_000),
    usage: z
      .array(
        z.strictObject({
          day: z.iso.date(),
          model: z.string().regex(MODEL_LABEL),
          input: count,
          cacheWrite: count,
          cacheRead: count,
          output: count,
        }),
      )
      .max(5_000),
    tools: z.partialRecord(z.enum(TOOLS), count),
    /** Seconds of the active time that went to each activity. The rest was talking. */
    spent: z.partialRecord(z.enum(ACTIVITIES), count),
    /** Lines the agent added. Never which lines or files. */
    written: z.strictObject({
      lines: count,
      languages: z.partialRecord(z.enum(LANGUAGES), count),
      /** Included in lines. The shell wrote these without reporting an exact diff. */
      inferred: count.optional(),
    }),
    /** Commits the agent made, by what their first words say they did. Never the message. */
    commits: z.strictObject({ features: count, fixes: count, other: count }),
    habits: z.strictObject({
      interruptions: count,
      planned: count,
      /** Prompts sent with approvals off, so the agent never had to ask a person. */
      handsOff: count,
      /** Prompts of 40 words or more. Pasted ones don't count. */
      long: count,
    }),
    /** How often the person used each word on a fixed public list. No other word is sent. */
    spoken: z.strictObject({
      words: z.partialRecord(z.enum(WORDS), count),
      swears: z.partialRecord(z.enum(SWEARS), count),
    }),
    /** Older saves lack word order. Only a fresh count can supply it. */
    patterns: patterns.optional(),
  })
  .refine(
    ({ patterns, prompts, written }) =>
      (patterns?.eligible ?? 0) <= prompts.length && (written.inferred ?? 0) <= written.lines,
  );
export type SessionSample = z.infer<typeof sessionSample>;

/** All providers have already separated cached reads and writes from fresh input. */
export const tokensOf = (usage: SessionSample["usage"]) =>
  usage.reduce((sum, u) => sum + u.input + u.cacheWrite + u.cacheRead + u.output, 0);

export const upload = z.strictObject({
  version: z.literal(1),
  year: z.int().min(2023).max(2100),
  timeZone: z.string().max(64).refine(isTimeZone),
  sessions: z.array(sessionSample).max(500),
});
export type Upload = z.infer<typeof upload>;

/** What the counter tells the page that's waiting for it. */
export const step = z.discriminatedUnion("state", [
  z.strictObject({ state: z.literal("started") }),
  z.strictObject({ state: z.literal("done"), found: z.int().min(0).max(1e6) }),
]);
export type Step = z.infer<typeof step>;

/** What the site answers: whose page the numbers go to, and which year to count. */
export const opened = z.object({ name: z.string(), year: z.int() });
export type Opened = z.infer<typeof opened>;

export const progress = z.discriminatedUnion("state", [
  z.object({ state: z.enum(["waiting", "counting"]) }),
  z.object({ state: z.literal("done"), found: z.int() }),
]);
export type Progress = z.infer<typeof progress>;

export const refusal = z.object({ message: z.string() });
