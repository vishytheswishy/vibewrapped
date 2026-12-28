import { workWeeksIn } from "./human.ts";
import type { Language } from "./languages.ts";
import { FEWEST_DAYS, type Race, race } from "./legends.ts";
import type { Tool } from "./names.ts";
import { type Note, patchNotes } from "./notes.ts";
import { comparedToday, type Today } from "./today.ts";
import { masked, type Swear } from "./vocabulary.ts";
import type { SessionSample } from "./wire.ts";

export const SCENES = [
  "intro",
  "time",
  "main",
  "books",
  "marathon",
  "night",
  "tools",
  "swarm",
  "cook",
  "manners",
  "words",
  "streak",
  "legends",
  "today",
  "notes",
  "cooked",
] as const;
export type SceneId = (typeof SCENES)[number];

export const SCENE_NAMES: Record<SceneId, string> = {
  intro: "Day one",
  time: "Human hours",
  main: "Your main",
  books: "The library",
  marathon: "The long one",
  night: "Go to bed",
  tools: "Tool tier list",
  swarm: "Swarm it",
  cook: "Let it cook",
  manners: "Rage prompting",
  words: "Your vocabulary",
  streak: "Grass not found",
  legends: "You vs. the legends",
  today: "The current meta",
  notes: "Patch notes",
  cooked: "How cooked",
};

export interface Day {
  date: string;
  /** Seconds with at least one session running. Overlapping sessions count once. */
  active: number;
  model: string | null;
}

export interface Story {
  year: number;
  name: string;
  /** Every day from the first session to the last. A day off has no active time. */
  days: Day[];
  intro: { first: string; last: string } | null;
  /** `agentHours` adds up every session and subagent, so it can exceed the clock. */
  time: {
    sessions: number;
    hours: number;
    agentHours: number;
    activeDays: number;
    prompts: number;
  } | null;
  main: { model: string; output: number; share: number }[] | null;
  /** Tokens written and read. `cached` is the part of the reading that was a re-read. */
  books: { fresh: number; cached: number; output: number } | null;
  marathon: { date: string; active: number; prompts: number } | null;
  night: { hours: number[]; peakHour: number; latest: { date: string; minute: number } } | null;
  tools: { tool: Tool; uses: number }[] | null;
  /** `together` is the most subagents ever running at once, `sessions` the most sessions. */
  swarm: { agents: number; together: number; sessions: number } | null;
  /** The longest an agent kept working without a new prompt, in seconds. */
  cook: { seconds: number } | null;
  manners: {
    interruptions: number;
    shouting: number;
    please: number;
    thanks: number;
    planned: number;
    prompts: number;
  } | null;
  /** Most used first. `favorite` is their most used swear, already masked for print. */
  words: {
    top: { word: string; count: number }[];
    swears: number;
    favorite: string | null;
    prompts: number;
  } | null;
  streak: { days: number; first: string; last: string } | null;
  legends: Race | null;
  /** Against people building with agents this year. It has no part in `cooked`. */
  today: Today | null;
  notes: Note[] | null;
  /**
   * `percent` is lines written against the median legend. For someone whose agents don't
   * write code it's agent hours against a full-time job, and `basis` says which.
   */
  cooked: {
    percent: number;
    basis: "lines" | "hours";
    kind: string;
    line: string;
    evidence: { value: string; label: string }[];
  } | null;
}

const DAY = 86_400;
/** Anything shorter is a snack. */
const COOK_SECONDS = 5 * 60;
const LONG_SECONDS = 15 * 60;
/** With fewer lines of code than this, someone isn't here to be ranked against engineers. */
const CODER_LINES = 500;

type Span = readonly [number, number];

/** Turns epoch seconds into seconds on the wall clock of `timeZone`. */
function wallClock(timeZone: string): (epoch: number) => number {
  const format = new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "longOffset" });
  const offsets = new Map<number, number>();
  return (epoch) => {
    // Zones only change their offset on a quarter hour.
    const quarter = Math.floor(epoch / 900);
    let offset = offsets.get(quarter);
    if (offset === undefined) {
      const name = format
        .formatToParts(new Date(quarter * 900_000))
        .find((part) => part.type === "timeZoneName")?.value;
      const match = /GMT([+-])(\d\d):(\d\d)/.exec(name ?? "");
      offset = match
        ? (match[1] === "-" ? -1 : 1) * (Number(match[2]) * 3600 + Number(match[3]) * 60)
        : 0;
      offsets.set(quarter, offset);
    }
    return epoch + offset;
  };
}

const dateOf = (dayNumber: number) => new Date(dayNumber * DAY * 1000).toISOString().slice(0, 10);
const dayNumberOf = (date: string) => Date.parse(`${date}T00:00:00Z`) / 1000 / DAY;
const sum = (numbers: number[]) => numbers.reduce((a, b) => a + b, 0);

export function union(spans: Span[]): [number, number][] {
  const out: [number, number][] = [];
  for (const [from, to] of spans.toSorted((a, b) => a[0] - b[0])) {
    const last = out.at(-1);
    if (last && from <= last[1]) last[1] = Math.max(last[1], to);
    else out.push([from, to]);
  }
  return out;
}

export function mostAtOnce(spans: Span[]): number {
  const edges = spans
    .flatMap(([from, to]) => [[from, 1] as const, [to, -1] as const])
    .toSorted((a, b) => a[0] - b[0] || a[1] - b[1]);
  let now = 0;
  let most = 0;
  for (const [, step] of edges) {
    now += step;
    most = Math.max(most, now);
  }
  return most;
}

function longestRunOf(dates: number[]): { days: number; first: number; last: number } | null {
  let best: { days: number; first: number; last: number } | null = null;
  let first = Number.NaN;
  let previous = Number.NaN;
  for (const day of dates) {
    if (day !== previous + 1) first = day;
    previous = day;
    if (!best || day - first + 1 > best.days) best = { days: day - first + 1, first, last: day };
  }
  return best;
}

/** The longest the agent kept working in one session with no new prompt. */
function longestAlone(sessions: SessionSample[]): number {
  let longest = 0;
  for (const session of sessions) {
    let next = 0;
    for (const [from, to] of session.active) {
      let since = from;
      while (next < session.prompts.length && (session.prompts[next] ?? 0) <= to) {
        const at = session.prompts[next] ?? 0;
        next += 1;
        if (at < from) continue;
        longest = Math.max(longest, at - since);
        since = at;
      }
      longest = Math.max(longest, to - since);
    }
  }
  return longest;
}

/** Adds up the same names across sessions, most first. */
function ranked(counts: Partial<Record<string, number>>[]): [string, number][] {
  const all = new Map<string, number>();
  for (const [name, count] of counts.flatMap((one) => Object.entries(one)))
    all.set(name, (all.get(name) ?? 0) + (count ?? 0));
  return [...all].toSorted((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

const n = (value: number) => Math.round(value).toLocaleString("en-US");
const percent = (value: number) => `${Math.round(value * 100)}%`;
const plural = (count: number, one: string, many = `${one}s`) => (count === 1 ? one : many);

/** Names the habit that stands out most. Each score is 1 when the habit is already strong. */
function classify(
  story: Story,
  nightShare: number,
): Omit<NonNullable<Story["cooked"]>, "percent" | "basis"> | null {
  const { time, marathon, night, swarm, manners, streak } = story;
  if (!time) return null;
  const span = story.days.length;
  const longest = (marathon?.active ?? 0) / 3600;
  const hours = { value: n(time.hours), label: "hours with an agent running" };
  const daily = time.prompts / time.activeDays;
  const steering = (manners?.interruptions ?? 0) / Math.max(1, time.prompts);
  const kinds = [
    {
      score: nightShare / 0.35,
      kind: "Goblin Hours",
      line: "Does the real work after everyone sensible has gone to bed.",
      evidence: [
        { value: percent(nightShare), label: "of prompts sent from 10 pm to 5 am" },
        { value: night ? clockTime(night.latest.minute) : "–", label: "latest prompt of a night" },
        hours,
      ],
    },
    {
      score: Math.max((swarm?.agents ?? 0) / time.sessions / 3, (swarm?.together ?? 0) / 30),
      kind: "Zerg Commander",
      line: "Never sends one agent where forty will do.",
      evidence: [
        { value: n(swarm?.agents ?? 0), label: "subagents sent out" },
        { value: n(swarm?.together ?? 0), label: "of them at once, at worst" },
        hours,
      ],
    },
    {
      score: longest / 12,
      kind: "Megacook",
      line: "Puts one thing on the stove and will not leave the kitchen.",
      evidence: [
        { value: `${n(longest)} h`, label: "in one session" },
        { value: n(marathon?.prompts ?? 0), label: "prompts to finish it" },
        hours,
      ],
    },
    {
      score: steering / 0.12,
      kind: "Rage Prompter",
      line: "Watches every token, and slams the brakes the second it drifts.",
      evidence: [
        { value: n(manners?.interruptions ?? 0), label: "interruptions" },
        { value: percent(steering), label: "of prompts, cut short" },
        hours,
      ],
    },
    {
      score: span >= 21 ? time.activeDays / span / 0.85 : 0,
      kind: "Grass Avoider",
      line: "No single dramatic day. Just no days off.",
      evidence: [
        { value: percent(time.activeDays / span), label: "of days had a session" },
        { value: n(streak?.days ?? 0), label: `${plural(streak?.days ?? 0, "day")} in a row` },
        hours,
      ],
    },
    {
      score: daily / 60,
      kind: "Generational Prompter",
      line: "Does none of the work. Writes to the thing that does the work, constantly.",
      evidence: [
        { value: n(time.prompts), label: plural(time.prompts, "prompt") },
        { value: n(daily), label: "on an average active day" },
        hours,
      ],
    },
    {
      score: 0.35,
      kind: "Side Quester",
      line: "A bit of everything. The main quest is still waiting where you left it.",
      evidence: [
        { value: n(time.sessions), label: plural(time.sessions, "session") },
        { value: n(time.activeDays), label: `active ${plural(time.activeDays, "day")}` },
        hours,
      ],
    },
  ];
  const { score: _score, ...winner } = kinds.reduce((a, b) => (b.score > a.score ? b : a));
  return winner;
}

export function clockTime(minute: number): string {
  const hour = Math.floor(minute / 60) % 24;
  return `${hour % 12 || 12}:${String(minute % 60).padStart(2, "0")} ${hour < 12 ? "am" : "pm"}`;
}

export function tellStory(
  samples: SessionSample[],
  { year, timeZone, name }: { year: number; timeZone: string; name: string },
): Story | null {
  const sessions = samples.filter((sample) => sample.kind === "session");
  const subagents = samples.filter((sample) => sample.kind === "subagent");
  if (sessions.length === 0) return null;
  const local = wallClock(timeZone);

  const activeByDay = new Map<number, number>();
  const running = union(sessions.flatMap((session) => session.active));
  for (const [from, to] of running) {
    let at = from;
    while (at < to) {
      const clock = local(at);
      const day = Math.floor(clock / DAY);
      const stop = Math.min(to, at + (day + 1) * DAY - clock);
      activeByDay.set(day, (activeByDay.get(day) ?? 0) + stop - at);
      at = stop;
    }
  }
  // A session too short to measure still happened.
  for (const at of sessions.flatMap((session) => [session.start, ...session.prompts])) {
    const day = Math.floor(local(at) / DAY);
    if (!activeByDay.has(day)) activeByDay.set(day, 60);
  }

  const outputByModel = new Map<string, number>();
  const outputByDay = new Map<number, Map<string, number>>();
  const usage = samples.flatMap((sample) => sample.usage);
  for (const row of usage) {
    outputByModel.set(row.model, (outputByModel.get(row.model) ?? 0) + row.output);
    const day = dayNumberOf(row.day);
    const models = outputByDay.get(day) ?? new Map<string, number>();
    models.set(row.model, (models.get(row.model) ?? 0) + row.output);
    outputByDay.set(day, models);
  }
  const output = sum([...outputByModel.values()]);

  const activeDays = [...activeByDay.keys()].toSorted((a, b) => a - b);
  const firstDay = activeDays[0] ?? 0;
  const lastDay = activeDays.at(-1) ?? firstDay;
  const days = Array.from({ length: lastDay - firstDay + 1 }, (_, i): Day => {
    const day = firstDay + i;
    const active = activeByDay.get(day) ?? 0;
    const top = [...(outputByDay.get(day) ?? [])].toSorted((a, b) => b[1] - a[1])[0];
    return { date: dateOf(day), active, model: active > 0 ? (top?.[0] ?? "other") : null };
  });

  const prompts = sessions.flatMap((session) => session.prompts.map(local));
  const hours = Array.from({ length: 24 }, () => 0);
  for (const at of prompts) {
    const hour = Math.floor((at % DAY) / 3600);
    hours[hour] = (hours[hour] ?? 0) + 1;
  }
  // A night runs until 5 am, so 4 am is later than 11 pm.
  const intoNight = (at: number) => (at - 5 * 3600 + DAY) % DAY;
  const latest = prompts.reduce<number | null>(
    (best, at) => (best === null || intoNight(at) > intoNight(best) ? at : best),
    null,
  );

  const longest = sessions
    .map((session) => ({ session, active: sum(session.active.map(([from, to]) => to - from)) }))
    .reduce((a, b) => (b.active > a.active ? b : a));

  const uses = new Map<Tool, number>();
  for (const sample of samples)
    for (const [tool, count] of Object.entries(sample.tools))
      uses.set(tool as Tool, (uses.get(tool as Tool) ?? 0) + (count ?? 0));
  const fossils = [...uses]
    .filter(([tool]) => tool !== "Other")
    .map(([tool, count]) => ({ tool, uses: count }))
    .toSorted((a, b) => b.uses - a.uses)
    .slice(0, 6);

  const habit = (key: keyof SessionSample["habits"]) =>
    sum(sessions.map((session) => session.habits[key]));
  const top = ranked(sessions.map((session) => session.spoken.words));
  const swears = ranked(sessions.map((session) => session.spoken.swears));
  const seam = longestRunOf(activeDays);
  const peak = mostAtOnce(sessions.flatMap((session) => session.active));

  const alone = longestAlone(sessions);

  const notes = patchNotes(samples, {
    hourOf: (at) => Math.floor((local(at) % DAY) / 3600),
    streak: seam?.days ?? 0,
  });

  const written = samples.map((sample) => sample.written);
  const languages: Partial<Record<Language, number>> = {};
  for (const [language, lines] of written.flatMap((one) => Object.entries(one.languages)))
    languages[language as Language] = (languages[language as Language] ?? 0) + lines;
  const total = {
    lines: sum(written.map((one) => one.lines)),
    commits: sum(written.map((one) => one.commits)),
  };
  const codes = sum(Object.values(languages)) >= CODER_LINES;
  const legends = codes ? race(total, days.length) : null;
  const agentHours =
    sum([...sessions, ...subagents].flatMap((one) => one.active.map(([a, b]) => b - a))) / 3600;

  const story: Story = {
    year,
    name,
    days,
    intro: { first: dateOf(firstDay), last: dateOf(lastDay) },
    time: {
      sessions: sessions.length,
      hours: sum([...activeByDay.values()]) / 3600,
      agentHours,
      activeDays: activeDays.length,
      prompts: prompts.length,
    },
    main:
      output > 0
        ? [...outputByModel]
            .map(([model, tokens]) => ({ model, output: tokens, share: tokens / output }))
            .filter((row) => row.output > 0)
            .toSorted((a, b) => b.output - a.output)
        : null,
    marathon:
      longest.active >= LONG_SECONDS
        ? {
            date: dateOf(Math.floor(local(longest.session.start) / DAY)),
            active: longest.active,
            prompts: longest.session.prompts.length,
          }
        : null,
    night:
      latest === null
        ? null
        : {
            hours,
            peakHour: hours.indexOf(Math.max(...hours)),
            latest: {
              date: dateOf(Math.floor(latest / DAY)),
              minute: Math.floor((latest % DAY) / 60),
            },
          },
    tools: fossils.length > 0 ? fossils : null,
    swarm:
      subagents.length > 0 || peak > 1
        ? {
            agents: subagents.length,
            together: mostAtOnce(subagents.flatMap((agent) => agent.active)),
            sessions: peak,
          }
        : null,
    cook: alone >= COOK_SECONDS ? { seconds: alone } : null,
    manners:
      prompts.length > 0
        ? {
            interruptions: habit("interruptions"),
            shouting: habit("shouting"),
            please: habit("please"),
            thanks: habit("thanks"),
            planned: habit("planned"),
            prompts: prompts.length,
          }
        : null,
    words:
      top.length > 0 || swears.length > 0
        ? {
            top: top.slice(0, 8).map(([word, count]) => ({ word, count })),
            swears: sum(swears.map(([, count]) => count)),
            favorite: swears[0] ? masked(swears[0][0] as Swear) : null,
            prompts: prompts.length,
          }
        : null,
    streak:
      seam && seam.days > 1
        ? { days: seam.days, first: dateOf(seam.first), last: dateOf(seam.last) }
        : null,
    books:
      output > 0
        ? {
            fresh: sum(usage.map((row) => row.input + row.cacheWrite)),
            cached: sum(usage.map((row) => row.cacheRead)),
            output,
          }
        : null,
    legends,
    today: codes ? comparedToday({ ...total, languages }, days.length) : null,
    notes: notes.length > 0 ? notes : null,
    cooked: null,
  };
  const night = sum([...hours.slice(22), ...hours.slice(0, 5)]) / Math.max(1, prompts.length);
  const type = classify(story, night);
  return {
    ...story,
    cooked: type && {
      ...type,
      basis: legends ? "lines" : "hours",
      percent: Math.round(
        (legends?.legends ?? workWeeksIn(agentHours) / (Math.max(FEWEST_DAYS, days.length) / 7)) *
          100,
      ),
    },
  };
}

/** What a shared link may show: the days, plus the scenes its owner picked. */
export function onlyScenes(story: Story, scenes: readonly SceneId[]): Story {
  const hidden = Object.fromEntries(
    SCENES.filter((scene) => !scenes.includes(scene)).map((scene) => [scene, null]),
  );
  // Each day carries its main model, which would give their main away.
  const days = scenes.includes("main")
    ? story.days
    : story.days.map((day) => ({ ...day, model: null }));
  return { ...story, ...hidden, days };
}

export const scenesIn = (story: Story): SceneId[] =>
  SCENES.filter((scene) => story[scene] !== null);
