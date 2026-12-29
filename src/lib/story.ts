import type { Activity } from "./activities.ts";
import { type Commits, noCommits } from "./commits.ts";
import { DAY, dateOf, dayNumberOf, longestRunOf } from "./days.ts";
import type { GitHubYear } from "./github.ts";
import { books, workWeeksIn } from "./human.ts";
import type { Language } from "./languages.ts";
import { FEWEST_DAYS, LEGEND_CONTRIBUTIONS, race } from "./legends.ts";
import { type Note, patchNotes } from "./notes.ts";
import { contentWord, patternsOf } from "./phrases.ts";
import { type Spend, spendOf } from "./spend.ts";
import { comparedToday, FEWEST_CONTRIBUTIONS, type Today } from "./today.ts";
import { masked, type Swear } from "./vocabulary.ts";
import { type SessionSample, type Source, tokensOf } from "./wire.ts";

export const SCENES = [
  "intro",
  "time",
  "app",
  "main",
  "spent",
  "books",
  "receipt",
  "marathon",
  "night",
  "swarm",
  "phrases",
  "words",
  "streak",
  "fixes",
  "today",
  "notes",
  "cooked",
] as const;
export type SceneId = (typeof SCENES)[number];

export const SCENE_NAMES: Record<SceneId, string> = {
  intro: "Your year",
  time: "Minutes",
  app: "Your top app",
  main: "Your top models",
  spent: "Where the time went",
  books: "Slop produced",
  receipt: "The receipt",
  marathon: "Longest session",
  night: "Latest night",
  swarm: "Most at once",
  phrases: "Your prompt patterns",
  words: "Your top words",
  streak: "GitHub streak",
  fixes: "Bugs vs. features",
  today: "You vs. the metas",
  notes: "Patch notes",
  cooked: "How cooked",
};

export const APPS: Record<Source, string> = {
  "claude-code": "Claude",
  codex: "Codex",
  opencode: "OpenCode",
  antigravity: "Antigravity",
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
  /** Every day from the first session to the last. Empty without any. A day off has no active time. */
  days: Day[];
  intro: { first: string; last: string } | null;
  /**
   * `minutes` is time on the clock with a session running, and every other minute on a card
   * is a share of it. `agentHours` adds up all the agents, so it can exceed the clock.
   */
  time: {
    sessions: number;
    minutes: number;
    agentHours: number;
    activeDays: number;
    prompts: number;
  } | null;
  /** Most minutes first, here and in the next two. */
  app: { app: Source; name: string; minutes: number; share: number }[] | null;
  main: { model: string; minutes: number; share: number }[] | null;
  spent: { activity: Activity | "Writing" | "Chatting"; minutes: number; share: number }[] | null;
  /** Tokens written and read. `cached` is the part of the reading that was a re-read. */
  books: { fresh: number; cached: number; output: number } | null;
  /** Per-app provenance for the owner's page and private player only. */
  coverage: {
    app: Source;
    first: string;
    last: string;
    sessions: number;
    prompts: number;
    tokens: number | null;
    cached: number;
    output: number;
    lines: number;
    inferred: number;
    oldPrompts: number;
  }[];
  /** Chat tokens and lines written, or an estimate of the size of public code on GitHub. */
  receipt: {
    tokens: number | null;
    estimated: boolean;
    shipped: number | null;
    /** Only additions on other people's public PRs reviewed on GitHub. */
    reviewed: number | null;
    inferred?: number;
    commits?: number;
    partial?: boolean;
    reviewsPartial?: boolean;
    spend: Spend | null;
  } | null;
  /** `output` is the tokens written in that one session. */
  marathon: { date: string; active: number; prompts: number; output: number } | null;
  night: { hours: number[]; peakHour: number; latest: { date: string; minute: number } } | null;
  /** `together` is the most subagents ever running at once, `sessions` the most sessions. */
  swarm: { agents: number; together: number; sessions: number } | null;
  phrases: ReturnType<typeof patternsOf>;
  /** Most used first. `favorite` is their most used swear, already masked for print. */
  words: {
    top: { word: string; count: number }[];
    swears: number;
    favorite: string | null;
    prompts: number;
  } | null;
  /** From their GitHub calendar. `off` is days so far this year without a contribution. */
  streak: { days: number; first: string; last: string; off: number; contributions: number } | null;
  /** Commits that built or fixed something. The fuller source wins, since they can overlap. */
  fixes: {
    features: number;
    fixes: number;
    other?: number;
    partial?: boolean;
    source: "chats" | "github";
  } | null;
  /** Against people building with agents this year. It has no part in `cooked`. */
  today: Today | null;
  notes: Note[] | null;
  /**
   * `percent` is GitHub contributions against the median legend's. For someone without them
   * it's agent hours against a full-time job, and `basis` says which.
   */
  cooked: {
    percent: number;
    basis: "github" | "hours";
    language: Language | null;
    /** Up to three habits that stand out, the strongest first. Few show on GitHub alone. */
    types: Type[];
  } | null;
}

export interface Type {
  kind: string;
  line: string;
  /** How it reads when it isn't the strongest: "with …" in second place, "tends to …" in third. */
  traits: string;
  tends: string;
  evidence: { value: string; label: string }[];
}

const LONG_SECONDS = 15 * 60;
/** With fewer lines of code than this, someone isn't here to be ranked against engineers. */
const CODER_LINES = 500;
/** With fewer commits than this, a split between bugs and features says nothing. */
const FEWEST_COMMITS = 20;
/** About what a line of code comes to. */
const TOKENS_A_LINE = 10;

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

/** Seconds of wall clock for each session. Sessions running side by side split a moment evenly. */
function sharesOf(sessions: SessionSample[]): number[] {
  const shares = sessions.map(() => 0);
  const edges = sessions
    .flatMap(({ active }, i) =>
      active.flatMap(([from, to]) => [
        { at: from, i, opens: true },
        { at: to, i, opens: false },
      ]),
    )
    .toSorted((a, b) => a.at - b.at);
  const open = new Set<number>();
  let last = 0;
  for (const { at, i, opens } of edges) {
    for (const one of open) shares[one] = (shares[one] ?? 0) + (at - last) / open.size;
    last = at;
    if (opens) open.add(i);
    else open.delete(i);
  }
  return shares;
}

/** Splits an amount in proportion to each part. */
const split = <T>(amount: number, parts: [T, number][]): [T, number][] => {
  const whole = sum(parts.map(([, part]) => part));
  return whole > 0 ? parts.map(([name, part]) => [name, (amount * part) / whole]) : [];
};

/** Adds up seconds under the same name, most first, as minutes and a share of the total. */
function minutesBy<T>(rows: [T, number][]): { name: T; minutes: number; share: number }[] {
  const all = new Map<T, number>();
  for (const [name, seconds] of rows) all.set(name, (all.get(name) ?? 0) + seconds);
  const whole = sum([...all.values()]);
  return [...all]
    .filter(([, seconds]) => seconds >= 60)
    .map(([name, seconds]) => ({ name, minutes: seconds / 60, share: seconds / whole }))
    .toSorted((a, b) => b.minutes - a.minutes);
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

interface Habits {
  nightShare: number;
  interruptions: number;
  /** Prompts sent with approvals off. */
  handsOff: number;
  /** Lines written against the median legend, or null when they don't write code. */
  legends: number | null;
  /** Prompts of 40 words or more. */
  long: number;
  streak: number;
}

/** Below this a habit isn't strong enough to name someone after. */
const STANDS_OUT = 0.35;
const MOST_TYPES = 3;

type Scored = Type & { score: number };

const strongestOf = (kinds: Scored[]): Type[] =>
  kinds
    .filter(({ score }) => score > STANDS_OUT)
    .toSorted((a, b) => b.score - a.score)
    .slice(0, MOST_TYPES)
    .map(({ score: _score, ...type }) => type);

/** The one habit commits alone can show. */
function debuggerOf(fixes: Story["fixes"]): Scored[] {
  if (!fixes) return [];
  const share = fixes.fixes / (fixes.fixes + fixes.features);
  return [
    {
      // More bugs than features is already strong.
      score: (share - 0.3) / 0.3,
      kind: "Debugger",
      line: "Shipped the bug. Shipped the fix. Counted both.",
      traits: "Debugger traits",
      tends: "debug in prod",
      evidence: [
        { value: n(fixes.fixes), label: `${plural(fixes.fixes, "bug")} fixed` },
        { value: n(fixes.features), label: `${plural(fixes.features, "feature")} built` },
      ],
    },
  ];
}

/** Names the habits that stand out most. Each score is 1 when the habit is already strong. */
function classify(
  story: Story,
  { nightShare, interruptions, handsOff, long, legends, streak }: Habits,
): Type[] {
  const { time, marathon, night, swarm, books: slop } = story;
  if (!time) return [];
  const span = story.days.length;
  const longest = (marathon?.active ?? 0) / 3600;
  const hours = { value: n(time.minutes / 60), label: "hours with an agent running" };
  const yapping = long / Math.max(1, time.prompts);
  const steering = interruptions / Math.max(1, time.prompts);
  const written = slop?.output ?? 0;
  const swears = (story.words?.swears ?? 0) / Math.max(1, time.prompts);
  const favorite = story.app?.[0]?.name ?? "Claude";
  const unchecked = Math.min(1, handsOff / Math.max(1, time.prompts));
  const kinds: Scored[] = [
    ...debuggerOf(story.fixes),
    {
      // A legend's worth of code, with approvals off and nobody hitting stop.
      score: (legends ?? 0) * unchecked * Math.max(0, 1 - steering / 0.12),
      kind: "Slop Cannon",
      line: "Approvals off. The enter key did overtime.",
      traits: "Slop Cannon traits",
      tends: "ship slop",
      evidence: [
        { value: percent(unchecked), label: "of prompts sent with approvals off" },
        { value: percent(steering), label: "of prompts where you hit stop" },
      ],
    },
    {
      // Ten books a day.
      score: books(written / time.activeDays) / 10,
      kind: "Tokenmaxxer",
      line: "Burned a library's worth of tokens. Read the last message.",
      traits: "Tokenmaxxer traits",
      tends: "tokenmax",
      evidence: [
        { value: n(books(written)), label: "books’ worth of output" },
        { value: n(books(written / time.activeDays)), label: "on an average active day" },
      ],
    },
    {
      score: nightShare / 0.35,
      kind: "Clinically Awake",
      line: "One more prompt, says person on their ninth last prompt.",
      traits: "no known bedtime",
      tends: "skip sleep",
      evidence: [
        { value: percent(nightShare), label: "of prompts sent from 10 pm to 5 am" },
        { value: night ? clockTime(night.latest.minute) : "–", label: "latest prompt of a night" },
      ],
    },
    {
      score: Math.max((swarm?.agents ?? 0) / time.sessions / 3, (swarm?.together ?? 0) / 60),
      kind: "Agentmaxxer",
      line: "Has a whole org chart. Couldn't name one thing it did.",
      traits: "Agentmaxxer traits",
      tends: "agentmax",
      evidence: [
        { value: n(swarm?.agents ?? 0), label: "subagents sent out" },
        { value: n(swarm?.together ?? 0), label: "of them at once, at worst" },
      ],
    },
    {
      score: longest / 12,
      kind: "Dangerously Locked In",
      line: "Sat down for one quick thing. Was not seen again.",
      traits: "a locking-in problem",
      tends: "lock in",
      evidence: [
        { value: `${n(longest)} h`, label: "in one session" },
        { value: n(marathon?.prompts ?? 0), label: "prompts to finish it" },
      ],
    },
    {
      score: (steering + swears) / 0.12,
      kind: `${favorite} Abooser`,
      line: "Hits stop. Swears at it. Asks it for a favor.",
      traits: `${favorite} Abooser traits`,
      tends: `aboose ${favorite}`,
      evidence: [
        { value: n(interruptions), label: "interruptions" },
        { value: n(story.words?.swears ?? 0), label: "swears" },
      ],
    },
    {
      score: span >= 21 ? time.activeDays / span / 0.85 : 0,
      kind: "Allergic to Grass",
      line: "Hasn't touched grass in a while. Grass is doing great.",
      traits: "a grass allergy",
      tends: "avoid grass",
      evidence: [
        { value: percent(time.activeDays / span), label: "of days had a session" },
        { value: n(streak), label: `${plural(streak, "day")} in a row` },
      ],
    },
    {
      score: yapping / 0.25,
      kind: "Yapmaxxer",
      line: "The prompt has chapters. The agent skimmed it.",
      traits: "Yapmaxxer traits",
      tends: "yapmax",
      evidence: [
        { value: percent(yapping), label: "of prompts ran 40 words or more" },
        { value: n(long), label: `long ${plural(long, "prompt")}` },
      ],
    },
  ];
  const strongest = strongestOf(kinds);
  if (strongest.length > 0) return strongest;
  return [
    {
      kind: "Certified Larper",
      line: "Says “agentic” in meetings. The logs say otherwise.",
      traits: "",
      tends: "",
      evidence: [
        { value: n(time.sessions), label: plural(time.sessions, "session") },
        { value: n(time.activeDays), label: `active ${plural(time.activeDays, "day")}` },
        hours,
      ],
    },
  ];
}

export function clockTime(minute: number): string {
  const hour = Math.floor(minute / 60) % 24;
  return `${hour % 12 || 12}:${String(minute % 60).padStart(2, "0")} ${hour < 12 ? "am" : "pm"}`;
}

function coverageOf(samples: SessionSample[], local: (at: number) => number): Story["coverage"] {
  const date = (at: number) => dateOf(Math.floor(local(at) / DAY));
  return [...new Set(samples.map((s) => s.source))].sort().map((app) => {
    const all = samples.filter((s) => s.source === app);
    const chats = all.filter((s) => s.kind === "session");
    const work = all.filter((s) => s.kind !== "background");
    const usage = all.flatMap((s) => s.usage);
    return {
      app,
      first: date(Math.min(...all.map((s) => s.start))),
      last: date(Math.max(...all.map((s) => s.end))),
      sessions: chats.length,
      prompts: sum(chats.map((s) => s.prompts.length)),
      tokens: usage.length ? tokensOf(usage) : null,
      cached: sum(usage.map((u) => u.cacheRead)),
      output: sum(usage.map((u) => u.output)),
      lines: sum(work.map((s) => s.written.lines)),
      inferred: sum(work.map((s) => s.written.inferred ?? 0)),
      oldPrompts: sum(chats.map((s) => (s.patterns ? 0 : s.prompts.length))),
    };
  });
}

/** Bugs and features from whichever place saw more of them. */
function fixesOf(chats: Commits, github: GitHubYear | null): Story["fixes"] {
  const [most] = [
    { ...chats, source: "chats" as const },
    {
      features: github?.features ?? 0,
      fixes: github?.fixes ?? 0,
      other: github?.other,
      partial: github?.lines?.partial,
      source: "github" as const,
    },
  ].toSorted((a, b) => b.features + b.fixes - (a.features + a.fixes));
  return most && most.features + most.fixes >= FEWEST_COMMITS ? most : null;
}

/** The scenes GitHub can tell by itself, on any device. */
function githubScenes(github: GitHubYear) {
  const { contributions, streak, daysOff, lines } = github;
  return {
    receipt:
      lines && (lines.shipped || lines.reviewed)
        ? {
            ...lines,
            tokens: lines.shipped ? lines.shipped * TOKENS_A_LINE : null,
            estimated: true,
            spend: null,
          }
        : null,
    streak: streak && { ...streak, off: daysOff, contributions },
    percent: Math.round((contributions / LEGEND_CONTRIBUTIONS) * 100),
  };
}

const NOTHING = Object.fromEntries(SCENES.map((scene) => [scene, null])) as {
  [Id in SceneId]: null;
};

export function tellStory(
  samples: SessionSample[],
  {
    year,
    timeZone,
    name,
    github: profile,
  }: { year: number; timeZone: string; name: string; github: GitHubYear | null },
): Story | null {
  // An empty profile means the work happens somewhere else.
  const github = profile && profile.contributions >= FEWEST_CONTRIBUTIONS ? profile : null;
  const onGitHub = github && githubScenes(github);
  const sessions = samples.filter((sample) => sample.kind === "session");
  const subagents = samples.filter((sample) => sample.kind === "subagent");
  if (sessions.length === 0) {
    if (!onGitHub) return null;
    const fixes = fixesOf(noCommits(), github);
    return {
      ...NOTHING,
      year,
      name,
      days: [],
      coverage: [],
      receipt: onGitHub.receipt,
      streak: onGitHub.streak,
      fixes,
      today: comparedToday({ lines: 0, languages: {} }, 0, github.contributions),
      cooked: {
        percent: onGitHub.percent,
        basis: "github",
        language: null,
        types: strongestOf(debuggerOf(fixes)),
      },
    };
  }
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

  const outputByDay = new Map<number, Map<string, number>>();
  const usage = samples.flatMap((sample) => sample.usage);
  for (const row of usage) {
    const day = dayNumberOf(row.day);
    const models = outputByDay.get(day) ?? new Map<string, number>();
    models.set(row.model, (models.get(row.model) ?? 0) + row.output);
    outputByDay.set(day, models);
  }
  const output = sum(usage.map((row) => row.output));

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

  const top = ranked(sessions.map((session) => session.spoken.words)).filter(([word]) =>
    contentWord(word),
  );
  const swears = ranked(sessions.map((session) => session.spoken.swears));
  const seam = longestRunOf(activeDays);
  const peak = mostAtOnce(sessions.flatMap((session) => session.active));

  const notes = patchNotes(samples, {
    hourOf: (at) => Math.floor((local(at) % DAY) / 3600),
    streak: seam?.days ?? 0,
  });

  const work = samples.filter((sample) => sample.kind !== "background");
  const written = work.map((sample) => sample.written);
  const languages: Partial<Record<Language, number>> = {};
  for (const [language, lines] of written.flatMap((one) => Object.entries(one.languages)))
    languages[language as Language] = (languages[language as Language] ?? 0) + lines;
  const lines = sum(written.map((one) => one.lines));
  const inferred = sum(written.map((one) => one.inferred ?? 0));
  const codes = sum(Object.values(languages)) >= CODER_LINES;
  const legends = codes ? race(lines, days.length) : null;
  const today = comparedToday(
    { lines: codes ? lines : 0, languages },
    days.length,
    github?.contributions ?? null,
  );

  const shares = sharesOf(sessions);
  const each = <T>(parts: (one: SessionSample) => [T, number][]) =>
    minutesBy(sessions.flatMap((one, i) => split(shares[i] ?? 0, parts(one))));
  const apps = each((one) => [[one.source, 1]]);
  const models = each((one) => one.usage.map((row) => [row.model, row.output]));
  const activities = each<Activity | "Writing" | "Chatting">((one) => {
    const parts = Object.entries(one.spent).map(
      ([name, seconds]): [Activity | "Writing", number] => [
        name === "Coding" && !codes ? "Writing" : (name as Activity),
        seconds,
      ],
    );
    const active = sum(one.active.map(([from, to]) => to - from));
    return [...parts, ["Chatting", Math.max(0, active - sum(parts.map(([, s]) => s)))]];
  });

  const commits = noCommits();
  for (const one of work)
    for (const kind of ["features", "fixes", "other"] as const) commits[kind] += one.commits[kind];
  const commitCount = commits.features + commits.fixes + commits.other;
  const [fresh, cached] = [
    sum(usage.map((row) => row.input + row.cacheWrite)),
    sum(usage.map((row) => row.cacheRead)),
  ];

  const agentHours =
    sum([...sessions, ...subagents].flatMap((one) => one.active.map(([a, b]) => b - a))) / 3600;

  const story: Story = {
    year,
    name,
    days,
    coverage: coverageOf(samples, local),
    intro: { first: dateOf(firstDay), last: dateOf(lastDay) },
    time: {
      sessions: sessions.length,
      minutes: sum([...activeByDay.values()]) / 60,
      agentHours,
      activeDays: activeDays.length,
      prompts: prompts.length,
    },
    app:
      apps.length > 0
        ? apps.map(({ name: app, ...rest }) => ({ app, name: APPS[app], ...rest }))
        : null,
    main: models.length > 0 ? models.map(({ name: model, ...rest }) => ({ model, ...rest })) : null,
    spent:
      activities.length > 0
        ? activities.map(({ name: activity, ...rest }) => ({ activity, ...rest }))
        : null,
    marathon:
      longest.active >= LONG_SECONDS
        ? {
            date: dateOf(Math.floor(local(longest.session.start) / DAY)),
            active: longest.active,
            prompts: longest.session.prompts.length,
            output: sum(longest.session.usage.map((row) => row.output)),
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
    swarm:
      subagents.length > 0 || peak > 1
        ? {
            agents: subagents.length,
            together: mostAtOnce(subagents.flatMap((agent) => agent.active)),
            sessions: peak,
          }
        : null,
    phrases: patternsOf(sessions),
    words:
      top.length > 0 || swears.length > 0
        ? {
            top: top.slice(0, 8).map(([word, count]) => ({ word, count })),
            swears: sum(swears.map(([, count]) => count)),
            favorite: swears[0] ? masked(swears[0][0] as Swear) : null,
            prompts: prompts.length,
          }
        : null,
    books: output > 0 ? { fresh, cached, output } : null,
    receipt:
      fresh + cached + output > 0 || lines > 0 || commitCount > 0 || profile?.lines?.reviewed
        ? {
            tokens: usage.length ? tokensOf(usage) : null,
            estimated: false,
            shipped: lines || null,
            reviewed: profile?.lines?.reviewed ?? null,
            reviewsPartial: profile?.lines?.reviewsPartial,
            ...(inferred && { inferred }),
            ...((lines || commitCount) && { commits: commitCount }),
            spend: spendOf(usage, days.length),
          }
        : null,
    streak: onGitHub?.streak ?? null,
    fixes: fixesOf(commits, profile),
    today,
    notes: notes.length > 0 ? notes : null,
    cooked: null,
  };
  const nightly = sum([...hours.slice(22), ...hours.slice(0, 5)]);
  const types = classify(story, {
    nightShare: nightly / Math.max(1, prompts.length),
    interruptions: sum(sessions.map((session) => session.habits.interruptions)),
    handsOff: sum(sessions.map((session) => session.habits.handsOff)),
    long: sum(sessions.map((session) => session.habits.long)),
    legends,
    streak: seam?.days ?? 0,
  });
  const record = Math.max(FEWEST_DAYS, days.length);
  return {
    ...story,
    cooked: {
      types,
      basis: onGitHub ? "github" : "hours",
      language: (ranked([languages])[0]?.[0] as Language | undefined) ?? null,
      percent: onGitHub?.percent ?? Math.round((workWeeksIn(agentHours) / (record / 7)) * 100),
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
  const phrases =
    story.phrases && scenes.includes("phrases")
      ? { ...story.phrases, byApp: scenes.includes("app") ? story.phrases.byApp : [] }
      : null;
  return { ...story, ...hidden, days, coverage: [], phrases };
}

export const scenesIn = (story: Story): SceneId[] =>
  SCENES.filter((scene) => story[scene] !== null);
