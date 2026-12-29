import { ACTIVITIES } from "../src/lib/activities.ts";
import { ACTIVE_PHRASES } from "../src/lib/phrases.ts";
import { SWEARS, WORDS } from "../src/lib/vocabulary.ts";
import { type SessionSample, tokensOf, type Upload } from "../src/lib/wire.ts";

const whole = (n: number) => Math.round(n).toLocaleString("en-US");
const count = (n: number, one: string) => `${whole(n)} ${one}${n === 1 ? "" : "s"}`;
const zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

/** Everything an upload holds, in words, shown before anything is sent. */
export function receipt(sessions: SessionSample[]): string[] {
  const sum = (of: (one: SessionSample) => number) => sessions.reduce((all, s) => all + of(s), 0);
  const only = (kind: SessionSample["kind"]) => sum((one) => (one.kind === kind ? 1 : 0));
  const usage = sessions.flatMap((s) => s.usage);
  const output = usage.reduce((total, row) => total + row.output, 0);
  return [
    `${count(only("session"), "session")} and ${count(only("subagent"), "helper agent")}: scrambled IDs and times`,
    `${count(
      sum((one) => one.prompts.length),
      "prompt",
    )}: when, never what`,
    usage.length
      ? `${count(tokensOf(usage), "token")} logged, including ${whole(output)} written. Input, output, cache reads and writes by day and public model name.`
      : "These chats have no token records.",
    "How often it used each of 12 fixed groups of tools, such as Web and Edit",
    `How long it spent on each of ${ACTIVITIES.length} activities, such as Coding and Research`,
    `${count(
      sum((one) => one.written.lines),
      "line",
    )} written: how many, never which`,
    "How many of those lines were in each public programming language",
    `${count(
      sum(({ commits }) => commits.features + commits.fixes + commits.other),
      "commit",
    )}: how many built something and how many fixed something`,
    "How many times you cut in, used plan mode, had approvals off or wrote a long prompt",
    `Counts for ${WORDS.length} everyday words, ${SWEARS.length} swears and ${ACTIVE_PHRASES.size} fixed phrases, including how often a phrase opened a prompt or stood alone`,
    "How many prompts had three words or fewer, or contained a question mark",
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
