import {
  engineerYears,
  episodes,
  hoursAs,
  novels,
  pizzaTeams,
  typing,
  warAndPeaces,
  workWeeks,
} from "../lib/human.ts";
import { clockTime, type SceneId, type Story } from "../lib/story.ts";
import { SWEARS, WORDS } from "../lib/vocabulary.ts";

export const n = (value: number) => Math.round(value).toLocaleString("en-US");
export const short = (value: number) =>
  new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(value);
export const percent = (value: number) =>
  value > 0 && value < 0.01 ? "under 1%" : `${Math.round(value * 100)}%`;
export const count = (value: number, one: string, many = `${one}s`) =>
  `${n(value)} ${value === 1 ? one : many}`;
export const date = (day: string) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString("en-US", {
    timeZone: "UTC",
    month: "long",
    day: "numeric",
  });
export function length(seconds: number): string {
  const minutes = Math.max(1, Math.round(seconds / 60));
  const [h, m] = [Math.floor(minutes / 60), minutes % 60];
  return h === 0 ? `${m} min` : m === 0 ? `${h} h` : `${h} h ${m} min`;
}

export const TIERS = ["S", "A", "B", "C", "D", "F"] as const;

/** One story card, in the order it lands: a setup, the number, then what it means. */
export interface Card {
  setup: string;
  big: string;
  unit: string;
  /** The human comparison. The punchline. */
  human: string;
  fine?: string;
}

const isLate = (minute: number) => minute >= 22 * 60 || minute < 5 * 60;
const times = (value: number) => (value >= 10 ? n(value) : String(Number(value.toFixed(1))));

const TELL: { [Id in SceneId]: (told: NonNullable<Story[Id]>, story: Story) => Card } = {
  intro: ({ first }, { year }) => ({
    setup: "First session on record",
    big: date(first),
    unit: `${year}`,
    human: "And so the grind began.",
    fine: "Oldest session found. Apps delete old logs, so your origin story may be lost media.",
  }),
  time: ({ hours, agentHours, sessions, prompts }) => ({
    setup: "Your agents clocked in for",
    big: n(hours),
    unit: hours === 1 ? "hour" : "hours",
    human: `That's ${workWeeks(hours).replace("full-time", "full‑time")}.`,
    fine: `${count(sessions, "session")}, ${count(prompts, "prompt")}. Add up everything that ran side by side and it's ${n(agentHours)} hours, or ${times(engineerYears(agentHours))} years of a full-time job.`,
  }),
  main: ([top, second]) => ({
    setup: "Your main character.",
    big: top?.model ?? "other",
    unit: `wrote ${percent(top?.share ?? 0)} of everything`,
    human: second
      ? `${second.model.length > 26 ? "Your runner-up" : second.model} got ${percent(second.share)} and has questions.`
      : "No side model. Honestly? Loyal.",
  }),
  books: ({ output, fresh, cached }) => ({
    setup: "Your agents wrote the equivalent of",
    big: novels(output),
    unit: `${short(output)} tokens`,
    human: `By hand? ${typing(output)} of full-time typing.`,
    fine: `To write it they read ${short(fresh + cached)} tokens. That's War and Peace ${warAndPeaces(fresh + cached)}, and ${percent(cached / Math.max(1, fresh + cached))} of it was the same pages again.`,
  }),
  marathon: ({ active, prompts, date: day }) => ({
    setup: `${date(day)}. One session.`,
    big: length(active),
    unit: `${count(prompts, "prompt")}`,
    human: active >= 21600 ? `${episodes(active)}. No skips.` : hoursAs(active / 3600),
  }),
  night: ({ latest, peakHour }) => ({
    setup: isLate(latest.minute) ? "“One more prompt.”" : "Last prompt of the night",
    big: clockTime(latest.minute),
    unit: `on ${date(latest.date)}`,
    human: isLate(latest.minute)
      ? "Bakers were up. You were still prompting."
      : "In bed at a normal hour. Suspicious.",
    fine: `Your busiest hour starts at ${clockTime(peakHour * 60)}.`,
  }),
  tools: ([top]) => ({
    setup: "Your tool tier list",
    big: top?.tool ?? "Nothing",
    unit: `${n(top?.uses ?? 0)} uses`,
    human: "The rankings are final. Cope.",
  }),
  swarm: ({ agents, together, sessions }) =>
    together > 1
      ? {
          setup: "“Chat, do we zerg this?”",
          big: n(together),
          unit: "subagents at the same time",
          human: `${pizzaTeams(together)}. Zero pizza.`,
          fine: `${n(agents)} subagents over the year. Most sessions open at once: ${n(sessions)}.`,
        }
      : {
          setup: "At your most unhinged, you ran",
          big: count(sessions, "session"),
          unit: "at the same time",
          human: "That's a standup where everyone is you.",
          fine: agents > 0 ? `${count(agents, "subagent")} over the year.` : undefined,
        },
  cook: ({ seconds }) => ({
    setup: "You let it cook.",
    big: length(seconds),
    unit: "without a single prompt",
    human: `${episodes(seconds)}. Openings included.`,
  }),
  manners: ({ interruptions, please, thanks, shouting, prompts }) => ({
    setup: "You cut your agent off",
    big: n(interruptions),
    unit: interruptions === 1 ? "time" : "times",
    human: `${percent(interruptions / Math.max(1, prompts))} of prompts. HR would like a word.`,
    fine: `You also said please ${n(please)} times, thanks ${n(thanks)} times, and typed in ALL CAPS ${n(shouting)} times.`,
  }),
  words: ({ top, swears, favorite, prompts }) => ({
    setup: top[0] ? "The word you typed most" : "Your vocabulary",
    big: top[0]?.word ?? n(swears),
    unit: top[0] ? count(top[0].count, "time") : swears === 1 ? "swear" : "swears",
    human:
      swears === 0
        ? "Not one swear. HR sent a fruit basket."
        : `${top[0] ? `Plus ${n(swears)} ${swears === 1 ? "swear" : "swears"}, m` : "M"}ostly “${favorite}”.`,
    fine: `Counted on your computer across ${n(prompts)} prompts, from a fixed list of ${WORDS.length} everyday words and ${SWEARS.length} swears. No other word was sent. Prompts over 1,000 characters are left out, because those are mostly pasted.`,
  }),
  streak: ({ days, first, last }) => ({
    setup: "Your longest streak",
    big: count(days, "day"),
    unit: "in a row",
    human: days >= 21 ? `Grass was right there.` : "A respectable run. The grass misses you.",
    fine: `${date(first)} to ${date(last)}.`,
  }),
  legends: ({ lines, legends, beaten, field, days, commits }) => ({
    setup: `${n(lines)} lines. The output of`,
    big: `${times(legends)}×`,
    unit: "a famous engineer",
    human:
      beaten > 0
        ? `You out-typed ${n(beaten)} of ${field.length} legends.`
        : "The legends hold. For now.",
    fine: `We compared your agents’ ${n(lines)} lines in ${n(days)} days with the median of ${field.length} engineers’ public GitHub additions over the same span, scaled from the year before Opus 4.5. Your agents made ${count(commits, "commit")}. Files they wrote through the shell aren’t counted. Line count measures volume, not quality.`,
  }),
  today: ({ you, days, field, beaten }) => {
    // The two people your pace falls between. The field starts with the fastest.
    const [ahead, behind] = [field[field.length - beaten - 1], field[field.length - beaten]];
    return {
      setup: "This year’s meta. You average",
      big: n(you.lines),
      unit: `lines a day${you.language ? `, mostly ${you.language}` : ""}`,
      human:
        ahead && behind
          ? `Slower than ${ahead.name}, faster than ${behind.name}.`
          : behind
            ? `Faster than all ${field.length}. Go outside.`
            : `All ${field.length} are ahead of you. Good. Rest.`,
      fine: `Yours is every line your agents wrote with their edit tools over ${n(days)} days, so files written through the shell are missing. Theirs is public GitHub commits from January 1 to December 27, 2026, however they wrote them, days off included. We exclude merges and changes over 2,000 lines. Private work is missing from theirs, so this is a yardstick, not a ranking. It has no part in how cooked you are.`,
    };
  },
  notes: (notes) => ({
    setup: "Before next season",
    big: "Patch notes",
    unit: count(notes.length, "balance change"),
    human: "Based on your sessions. Patterns, not proof.",
  }),
  cooked: ({ percent: cooked, basis, kind, line }) => ({
    setup: "You are",
    big: `${n(cooked)}%`,
    unit: "cooked",
    human: `${kind}. ${line}`,
    fine:
      basis === "lines"
        ? "100% matches the median public GitHub additions of our engineer panel, scaled to your time on record (at least 30 days). The baseline is the year before Opus 4.5. We exclude merges and changes over 2,000 lines. This measures volume, not quality."
        : "100% is a full-time job: 40 hours a week over your time on record (at least 30 days). Every agent’s hours count, so running several at once adds up. This measures time, not quality.",
  }),
};

export function wordsFor(scene: SceneId, story: Story): Card {
  const told = story[scene];
  if (told === null) throw new Error(`There is no ${scene} in this story.`);
  return (TELL[scene] as (told: unknown, story: Story) => Card)(told, story);
}
