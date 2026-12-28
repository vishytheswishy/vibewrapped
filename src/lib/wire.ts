import { z } from "zod";
import { ACTIVITIES } from "./activities.ts";
import { LANGUAGES } from "./languages.ts";
import { MODEL_LABEL, TOOLS } from "./names.ts";
import { SWEARS, WORDS } from "./vocabulary.ts";

/**
 * Everything the collector sends. Every object is strict, and no field can hold
 * free text: a field that isn't here is rejected, not stored.
 */

export const SOURCES = ["claude-code", "codex", "opencode", "antigravity"] as const;
export type Source = (typeof SOURCES)[number];

const count = z.int().min(0).max(1e13);
const second = z.int().min(1_577_836_800).max(4_102_444_800);

/** Runtimes list different aliases, so ask whether the zone works, not whether it's listed. */
function isTimeZone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

export const sessionSample = z.strictObject({
  source: z.enum(SOURCES),
  /** The agent's own random session ID, or a hash for a subagent. */
  id: z.string().regex(/^(?:[0-9a-f]{32}|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/),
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
  }),
  habits: z.strictObject({
    interruptions: count,
    planned: count,
  }),
  /** How often the person used each word on a fixed public list. No other word is sent. */
  spoken: z.strictObject({
    words: z.partialRecord(z.enum(WORDS), count),
    swears: z.partialRecord(z.enum(SWEARS), count),
  }),
});
export type SessionSample = z.infer<typeof sessionSample>;

export const upload = z.strictObject({
  version: z.literal(1),
  year: z.int().min(2023).max(2100),
  timeZone: z.string().max(64).refine(isTimeZone),
  sessions: z.array(sessionSample).max(500),
});
export type Upload = z.infer<typeof upload>;
