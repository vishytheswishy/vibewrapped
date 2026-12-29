import { describe, expect, test } from "bun:test";
import { demoStory } from "../src/lib/demo.ts";
import type { GitHubYear } from "../src/lib/github.ts";
import { hoursAs, novels, typing } from "../src/lib/human.ts";
import { LEGEND_CONTRIBUTIONS, LEGEND_YEAR, LEGENDS, LINUS, race } from "../src/lib/legends.ts";
import { patchNotes } from "../src/lib/notes.ts";
import { shareBelow, spendOf } from "../src/lib/spend.ts";
import { onlyScenes, scenesIn, tellStory } from "../src/lib/story.ts";
import { comparedToday, TODAY, TODAY_DAYS } from "../src/lib/today.ts";
import { WORDS } from "../src/lib/vocabulary.ts";
import { type SessionSample, upload } from "../src/lib/wire.ts";
import { receiptRows, standing, wordsFor } from "../src/story/words.ts";

let made = 0;
const at = (iso: string) => Date.parse(iso) / 1000;
function sample(from: string, minutes: number, extra: Partial<SessionSample> = {}): SessionSample {
  const start = at(from);
  const end = start + minutes * 60;
  made += 1;
  return {
    source: "claude-code",
    id: made.toString(16).padStart(32, "0"),
    kind: "session",
    start,
    end,
    active: [[start, end]],
    prompts: [start],
    usage: [],
    tools: {},
    spent: {},
    written: { lines: 0, languages: {} },
    commits: { features: 0, fixes: 0, other: 0 },
    habits: { interruptions: 0, planned: 0, handsOff: 0, long: 0 },
    spoken: { words: {}, swears: {} },
    ...extra,
  };
}
const tell = (samples: SessionSample[], timeZone = "UTC", github: GitHubYear | null = null) => {
  const story = tellStory(samples, { year: 2026, timeZone, name: "Someone", github });
  if (!story) throw new Error("No story.");
  return story;
};

test("splits a session at the person's midnight", () => {
  const night = [sample("2026-03-02T07:00:00Z", 120)];
  expect(tell(night, "America/Los_Angeles").days.map((d) => [d.date, d.active])).toEqual([
    ["2026-03-01", 3600],
    ["2026-03-02", 3600],
  ]);
  expect(tell(night).days).toHaveLength(1);
});

test("counts overlapping sessions once in hours, and twice in agent hours", () => {
  const { time, swarm } = tell([
    sample("2026-03-02T10:00:00Z", 60),
    sample("2026-03-02T10:30:00Z", 60),
    sample("2026-03-02T10:30:00Z", 30, { kind: "subagent", prompts: [] }),
  ]);
  expect(time).toMatchObject({ sessions: 2, minutes: 90, agentHours: 2.5 });
  expect(swarm).toEqual({ agents: 1, together: 1, sessions: 2 });
});

test("knows 4 am is later than 11 pm", () => {
  const { night } = tell([
    sample("2026-03-02T23:00:00Z", 1),
    sample("2026-03-04T04:12:00Z", 1),
    sample("2026-03-05T06:00:00Z", 1),
  ]);
  expect(night?.latest).toEqual({ date: "2026-03-04", minute: 252 });
});

test("minutes per app, model and activity each add up to the headline", () => {
  const model = (name: "Claude Opus 5.6" | "GPT 6.3 Astra", output: number) => ({
    day: "2026-03-02",
    model: name,
    input: 0,
    cacheWrite: 0,
    cacheRead: 0,
    output,
  });
  const { time, app, main, spent } = tell([
    sample("2026-03-02T10:00:00Z", 60, {
      usage: [model("Claude Opus 5.6", 300), model("GPT 6.3 Astra", 100)],
      spent: { Research: 1800 },
    }),
    // Half of this hour is shared with the one above.
    sample("2026-03-02T10:30:00Z", 60, {
      source: "codex",
      usage: [model("GPT 6.3 Astra", 10)],
      spent: { Coding: 3600 },
    }),
  ]);
  expect(time?.minutes).toBe(90);
  expect(app?.map((one) => [one.name, one.minutes])).toEqual([
    ["Claude", 45],
    ["Codex", 45],
  ]);
  expect(main?.map((one) => [one.model, one.minutes])).toEqual([
    ["GPT 6.3 Astra", 56.25],
    ["Claude Opus 5.6", 33.75],
  ]);
  // They wrote no code, so coding is writing.
  expect(spent?.map((one) => [one.activity, one.minutes])).toEqual([
    ["Writing", 45],
    ["Research", 22.5],
    ["Chatting", 22.5],
  ]);
});

const profile: GitHubYear = {
  contributions: 2_000,
  streak: { days: 9, first: "2026-04-01", last: "2026-04-09" },
  daysOff: 120,
  features: 30,
  fixes: 45,
  lines: { shipped: 16_000, reviewed: 700 },
};

describe("a year on GitHub alone", () => {
  test("is a story, on a phone or anywhere else", () => {
    const story = tell([], "UTC", profile);
    expect(scenesIn(story)).toEqual(["receipt", "streak", "fixes", "today", "cooked"]);
    expect(story.receipt).toEqual({
      tokens: 160_000,
      estimated: true,
      shipped: 16_000,
      reviewed: 700,
      spend: null,
    });
    expect(wordsFor("receipt", story).fine).toStartWith("This is an estimate");
    expect(wordsFor("streak", story)).toMatchObject({
      big: "9",
      unit: "days in a row",
    });
    expect(wordsFor("fixes", story)).toMatchObject({
      big: "45",
      unit: "vs. 30 feature commits",
    });
    expect(story.cooked?.types.map(({ kind }) => kind)).toEqual(["Debugger"]);
    const quiet = tell([], "UTC", { ...profile, features: 0, fixes: 0 });
    expect(wordsFor("cooked", quiet).human).toContain("Add them from your computer");
  });
  test("isn't one when there's nothing there", () => {
    const about = { year: 2026, timeZone: "UTC", name: "Ann" };
    expect(tellStory([], { ...about, github: null })).toBeNull();
    expect(tellStory([], { ...about, github: { ...profile, contributions: 3 } })).toBeNull();
  });
  test("reviewing public PRs doesn't require a public commit", () => {
    const story = tell([], "UTC", { ...profile, lines: { shipped: null, reviewed: 1520 } });
    expect(story.receipt?.tokens).toBeNull();
    expect(wordsFor("receipt", story).unit).toBe("lines added");
  });
});

test("bugs and features come from whichever place saw more commits, never both", () => {
  const commits = (features: number, fixes: number) =>
    sample("2026-03-02T10:00:00Z", 60, {
      written: { lines: 900, languages: { Rust: 900 } },
      commits: { features, fixes, other: 5 },
    });
  expect(tell([commits(5, 5)]).fixes).toBeNull();
  expect(tell([commits(5, 5)], "UTC", profile).fixes?.source).toBe("github");
  expect(tell([commits(50, 40)], "UTC", profile).fixes).toEqual({
    features: 50,
    fixes: 40,
    other: 5,
    source: "chats",
  });
});

describe("the receipt", () => {
  const usage = [
    {
      day: "2026-03-02",
      model: "Claude Opus 5.6" as const,
      input: 1_000_000,
      cacheWrite: 1_000_000,
      cacheRead: 10_000_000,
      output: 1_000_000,
    },
  ];
  test("reports PR additions only from GitHub, regardless of agent approvals", () => {
    const one = (lines: number, handsOff: number, extra: Partial<SessionSample> = {}) =>
      sample("2026-03-02T10:00:00Z", 60, {
        usage,
        written: { lines, languages: { Rust: lines } },
        habits: { interruptions: 0, planned: 0, handsOff, long: 0 },
        ...extra,
      });
    const sessions = [one(900, 1), one(100, 0), one(500, 0, { kind: "subagent", prompts: [] })];
    expect(tell(sessions).receipt).toMatchObject({
      tokens: 39_000_000,
      shipped: 1_500,
      reviewed: null,
    });
    expect(tell(sessions, "UTC", profile).receipt).toMatchObject({
      tokens: 39_000_000,
      shipped: 1_500,
      reviewed: 700,
    });
  });
  test("never estimates for someone whose chats are there", () => {
    const { receipt } = tell([sample("2026-03-02T10:00:00Z", 60, { usage })], "UTC", profile);
    expect(receipt).toMatchObject({ tokens: 13_000_000, estimated: false, shipped: null });
  });
  test("tracks coverage by app and separates no usage data from zero", () => {
    const story = tell(
      [
        sample("2026-03-02T10:00:00Z", 60, { usage }),
        sample("2026-03-02T10:10:00Z", 10, {
          kind: "subagent",
          prompts: [],
          usage,
          written: { lines: 6, inferred: 5, languages: {} },
        }),
        sample("2026-03-02T10:20:00Z", 10, { kind: "background", prompts: [], usage }),
        sample("2026-03-03T07:45:00Z", 30, { source: "antigravity" }),
      ],
      "America/Los_Angeles",
    );
    expect(story.receipt).toMatchObject({
      tokens: 39_000_000,
      estimated: false,
      shipped: 6,
      inferred: 5,
    });
    expect(story.coverage).toMatchObject([
      {
        app: "antigravity",
        first: "2026-03-02",
        last: "2026-03-03",
        tokens: null,
        sessions: 1,
        prompts: 1,
      },
      { app: "claude-code", oldPrompts: 1, tokens: 39_000_000, sessions: 1, prompts: 1, lines: 6 },
    ]);
    const linesOnly = tell(
      [sample("2026-03-02T10:00:00Z", 10, { written: { lines: 5, languages: {} } })],
      "UTC",
      profile,
    );
    expect(linesOnly.receipt?.tokens).toBeNull();
    expect(wordsFor("receipt", linesOnly).unit).toBe("lines");
  });
  test("marks partial GitHub results without applying them to measured tokens", () => {
    const github = {
      ...profile,
      lines: { shipped: 5000, reviewed: 123, partial: true, reviewsPartial: true },
    };
    const only = tell([], "UTC", github).receipt;
    const both = tell([sample("2026-03-02T10:00:00Z", 60, { usage })], "UTC", github).receipt;
    if (!only || !both) throw new Error("No receipt");
    expect(receiptRows(only).map((r) => r.value)).toEqual(["50,000+", "5,000+", "123+"]);
    expect(receiptRows(both).map((r) => r.value)).toEqual(["13M", "123+"]);
  });
  test("someone who doesn't code only spent tokens", () => {
    const { receipt } = tell([sample("2026-03-02T10:00:00Z", 60, { usage })]);
    expect(receipt).toEqual({
      tokens: 13_000_000,
      estimated: false,
      shipped: null,
      reviewed: null,
      spend: null,
    });
  });
  test("prices tokens at list price, and ranks an average month", () => {
    // $4 in, $5 to the cache, $2 back from it and $20 out.
    expect(spendOf(usage, 30)?.dollars).toBeCloseTo(31);
    expect(spendOf(usage, 6)).toBeNull();
    expect(spendOf([], 30)).toBeNull();
    expect(shareBelow(1)).toBe(0.1);
    expect(shareBelow(1_680.45)).toBeCloseTo(0.5);
    expect(shareBelow(1e6)).toBe(0.99);
    expect(standing({ dollars: 1, below: 0.9 })).toStartWith("Top 10% for spending on Viberank");
    expect(standing({ dollars: 1, below: 0.2 })).toStartWith("Cheaper than 80% on Viberank");
  });
});

describe("you against the metas", () => {
  const written = (lines: number) => ({ lines, languages: { Rust: 10, TypeScript: lines } });
  test("uses GitHub's own count for everyone when there is one", () => {
    const github = comparedToday(written(9e9), 100, 5_000);
    expect(github).toMatchObject({ measure: "contributions", you: { value: 5_000 } });
    expect(github?.field.map((one) => one.value)).toEqual(
      TODAY.map((one) => one.contributions).toSorted((a, b) => b - a),
    );
    const story = tell([sample("2026-03-02T10:00:00Z", 60)]);
    expect(wordsFor("today", { ...story, today: github }).human).toBe(
      "Ahead of Anthony Fu. Mogged by Steve Yegge.",
    );
  });
  test("compares an average day of lines without it", () => {
    expect(comparedToday(written(0), 100, null)).toBeNull();
    expect(comparedToday(written(0), 100, 12)).toBeNull();
    // One day is held to a month here too.
    expect(comparedToday(written(3000), 1, null)?.you).toEqual({
      language: "TypeScript",
      value: 100,
    });
    expect(comparedToday(written(1), 100, null)?.beaten).toBe(0);
    const all = comparedToday(written(1e9), 100, null);
    expect(all?.beaten).toBe(TODAY.length);
    expect(all?.field[0]?.value).toBe((TODAY[0]?.lines ?? 0) / TODAY_DAYS);
    const story = tell([sample("2026-03-02T10:00:00Z", 60)]);
    expect(wordsFor("today", { ...story, today: all }).human).toContain("mogged all 14");
  });
});

describe("how cooked", () => {
  test("100% is what the median legend adds in the same number of days", () => {
    expect(LEGENDS.map((one) => one.lines)).toEqual(
      LEGENDS.map((one) => one.lines).toSorted((a, b) => a - b),
    );
    expect(race(LEGEND_YEAR, 365)).toBe(1);
    expect(race(LEGEND_YEAR / 5, 73)).toBeCloseTo(1);
  });
  test("on GitHub, 100% is what the median legend did there", () => {
    const counts = LEGENDS.map((one) => one.contributions).toSorted((a, b) => a - b);
    expect(LEGEND_CONTRIBUTIONS).toBe(counts[8] ?? 0);
    const story = tell([sample("2026-03-02T10:00:00Z", 60)], "UTC", {
      ...profile,
      contributions: LEGEND_CONTRIBUTIONS,
    });
    expect(story.cooked).toMatchObject({ basis: "github", percent: 100 });
    expect(wordsFor("cooked", story).setup).toBe(`Linus Torvalds: ${LINUS}% cooked. You:`);
  });
  test("one good day is held to a month", () => {
    expect(race(1000, 1)).toBe(race(1000, 30));
  });
  test("someone who doesn't code is held to a full-time job, not to engineers", () => {
    const story = tell([
      sample("2026-03-02T10:00:00Z", 60, {
        // A report in Word or Markdown has lines, but it isn't code.
        written: { lines: 900, languages: { HTML: 40 } },
      }),
      sample("2026-03-02T10:00:00Z", 120, { kind: "subagent", prompts: [] }),
    ]);
    expect(story.today).toBeNull();
    // Three agent hours against 40 a week for 30 days.
    expect(story.cooked).toMatchObject({ basis: "hours", percent: 2 });
    for (const scene of scenesIn(story)) {
      const { fine: _fine, ...card } = wordsFor(scene, story);
      expect(Object.values(card).join(" ")).not.toMatch(/engineer|code|debug|repo|commit/i);
    }
  });
});

describe("types", () => {
  const story = ({ handsOff = 0, interruptions = 0, long = 0, lines = 50_000 }) => {
    const day = sample("2026-03-02T10:00:00Z", 60, {
      prompts: Array.from({ length: 20 }, (_, i) => at("2026-03-02T10:00:00Z") + i),
      habits: { interruptions, planned: 0, handsOff, long },
      written: { lines, languages: { Rust: lines } },
    });
    return tell([day]);
  };
  const types = (habits: Parameters<typeof story>[0]) =>
    story(habits).cooked?.types.map(({ kind }) => kind);

  test("a Slop Cannon ships a lot of code that nobody had to approve", () => {
    expect(types({ handsOff: 20 })).toEqual(["Slop Cannon"]);
    expect(types({ handsOff: 0 })).not.toContain("Slop Cannon");
    // Someone who keeps stopping it is reading along.
    expect(types({ handsOff: 20, interruptions: 10 })).toEqual(["Claude Abooser"]);
  });
  test("someone can be three at once, strongest first", () => {
    const told = story({ handsOff: 20, interruptions: 1, long: 2 });
    expect(told.cooked?.types.map(({ kind }) => kind)).toEqual([
      "Slop Cannon",
      "Claude Abooser",
      "Yapmaxxer",
    ]);
    expect(wordsFor("cooked", told).human).toBe(
      "Slop Cannon. Approvals off. The enter key did overtime. With Claude Abooser traits. Tends to yapmax.",
    );
  });
  test("a habit has to stand out, or there's only the Larper", () => {
    expect(types({ lines: 10, long: 1 })).toEqual(["Certified Larper"]);
  });
});

test("the demo is a Slop Cannon, and two more", () => {
  const { cooked } = demoStory();
  expect(cooked).toMatchObject({ basis: "github", percent: 155, language: "TypeScript" });
  expect(cooked?.types.map(({ kind }) => kind)).toEqual([
    "Slop Cannon",
    "Agentmaxxer",
    "Tokenmaxxer",
  ]);
});

test("adds up words and swears, and prints swears masked", () => {
  const told = tellStory(
    [
      sample("2026-03-02T10:00:00Z", 9, {
        spoken: { words: { fix: 2, ship: 1, why: 20, just: 9 }, swears: { shit: 1 } },
      }),
      sample("2026-03-03T10:00:00Z", 9, {
        spoken: { words: { ship: 3, want: 18 }, swears: { fuck: 2 } },
      }),
    ],
    { year: 2026, timeZone: "UTC", name: "Ann", github: null },
  );
  expect(told?.words).toEqual({
    top: [
      { word: "ship", count: 4 },
      { word: "fix", count: 2 },
    ],
    swears: 3,
    favorite: "f**k",
    prompts: 2,
  });
});

test("the word list holds each word once, and each fits on a card", () => {
  expect(new Set(WORDS).size).toBe(WORDS.length);
  expect(WORDS.filter((word) => word.length > 12)).toEqual([]);
});

test("puts numbers in human terms", () => {
  expect(novels(120_000)).toBe("1 book");
  expect(novels(1_200_000)).toBe("10 books");
  expect(typing(3_200 * 40)).toBe("1 week");
  expect(hoursAs(1)).toContain("0.5 movies");
  expect(hoursAs(411)).toContain("4 times");
});

describe("patch notes", () => {
  const about = { hourOf: () => 12, streak: 0 };
  const many = (count: number, planned: number, interruptions: number) =>
    Array.from({ length: count }, () =>
      sample("2026-03-02T10:00:00Z", 50, {
        prompts: Array.from({ length: 10 }, (_, i) => at("2026-03-02T10:00:00Z") + i),
        habits: { interruptions, planned, handsOff: 0, long: 0 },
      }),
    );
  test("says nothing from a handful of sessions", () => {
    expect(patchNotes(many(4, 0, 3), about)).toEqual([]);
  });
  test("suggests planning when unplanned sessions get cut off more", () => {
    const [note] = patchNotes([...many(6, 1, 0), ...many(6, 0, 2)], about).filter(
      (one) => one.kind === "nerf",
    );
    expect(note?.title).toBe("No plan, just vibes");
    expect(note?.evidence).toContain("20%");
  });
  test("says nothing about a difference that could be chance", () => {
    const night = many(6, 0, 0).map((one) => ({ ...one, start: at("2026-03-02T23:00:00Z") }));
    const [first] = night;
    if (first) first.habits = { ...first.habits, interruptions: 2 };
    const clock = { ...about, hourOf: (time: number) => new Date(time * 1000).getUTCHours() };
    const titles = patchNotes([...night, ...many(20, 0, 0)], clock).map((one) => one.title);
    expect(titles).not.toContain("Cortisol debuff");
  });
  test("doesn't when they don't", () => {
    const titles = patchNotes([...many(6, 1, 1), ...many(6, 0, 1)], about).map((one) => one.title);
    expect(titles).not.toContain("No plan, just vibes");
  });
});

test("a shared story holds only the picked scenes, and no hint of the main model", () => {
  const story = demoStory();
  const shared = onlyScenes(story, ["time"]);
  expect(scenesIn(shared)).toEqual(["time"]);
  expect(shared.days.every((day) => day.model === null)).toBe(true);
  expect(scenesIn(story).map((scene) => wordsFor(scene, story).big)).not.toContain("");
});

test("the server refuses fields and names it doesn't know", () => {
  const body = {
    version: 1,
    year: 2026,
    timeZone: "UTC",
    sessions: [sample("2026-03-02T10:00:00Z", 1)],
  };
  const [one] = body.sessions;
  expect(upload.safeParse(body).success).toBe(true);
  for (const extra of [
    { spoken: { words: { acme: 1 }, swears: {} } },
    { cwd: "/work/acme" },
    { spent: { acme: 60 } },
    { id: "acme-project" },
    { tools: { mcp__acme__run: 1 } },
    { written: { lines: 1, languages: {}, files: ["a.ts"] } },
    { written: { lines: 1, languages: {}, inferred: 2 } },
    { written: { lines: 1, languages: { AcmeScript: 1 } } },
    {
      usage: [
        {
          day: "2026-03-02",
          model: "acme-internal",
          input: 0,
          cacheWrite: 0,
          cacheRead: 0,
          output: 1,
        },
      ],
    },
  ])
    expect(upload.safeParse({ ...body, sessions: [{ ...one, ...extra }] }).success).toBe(false);
  expect(upload.safeParse({ ...body, host: "macbook" }).success).toBe(false);
});
