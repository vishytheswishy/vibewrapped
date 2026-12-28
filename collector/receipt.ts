import { SWEARS, WORDS } from "../src/lib/vocabulary.ts";
import type { SessionSample, Upload } from "../src/lib/wire.ts";

const whole = (n: number) => Math.round(n).toLocaleString("en-US");
const count = (n: number, one: string) => `${whole(n)} ${one}${n === 1 ? "" : "s"}`;
const zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

/** Everything an upload holds, in words, shown before anything is sent. */
export function receipt(sessions: SessionSample[]): string[] {
  const sum = (of: (one: SessionSample) => number) => sessions.reduce((all, s) => all + of(s), 0);
  const only = (kind: SessionSample["kind"]) => sum((one) => (one.kind === kind ? 1 : 0));
  return [
    `${count(only("session"), "session")} and ${count(only("subagent"), "helper agent")}: scrambled IDs and times`,
    `${count(
      sum((one) => one.prompts.length),
      "prompt",
    )}: when, never what`,
    `${whole(sum((one) => one.usage.reduce((all, row) => all + row.output, 0)))} tokens written, by day and public model name`,
    "Tool counts in 12 fixed groups, such as Web and Edit",
    `${count(
      sum((one) => one.written.lines),
      "line",
    )} written and ${count(
      sum((one) => one.written.commits),
      "commit",
    )}: how many, never which`,
    "How many of those lines were in each public programming language",
    "Counts of please, thanks, shouting, interruptions and plan mode",
    `How often you used each of ${WORDS.length} everyday words and ${SWEARS.length} swears. No other word is sent`,
    `Your time zone, ${zone()}`,
  ];
}

/** Splits sessions into uploads small enough for one request each. */
export function uploadsOf(sessions: SessionSample[], year: number): Upload[] {
  const batches: SessionSample[][] = [];
  let size = Infinity;
  for (const session of sessions) {
    const bytes = JSON.stringify(session).length;
    if (size + bytes > 1_500_000 || (batches.at(-1)?.length ?? 0) === 500) {
      batches.push([]);
      size = 0;
    }
    batches.at(-1)?.push(session);
    size += bytes;
  }
  return batches.map((batch) => ({ version: 1, year, timeZone: zone(), sessions: batch }));
}
