import { describe, expect, test } from "bun:test";
import { demoStory } from "../src/lib/demo.ts";
import { hoursAs, novels, typing } from "../src/lib/human.ts";
import { LEGEND_YEAR, LEGENDS, race } from "../src/lib/legends.ts";
import { patchNotes } from "../src/lib/notes.ts";
import { onlyScenes, scenesIn, tellStory } from "../src/lib/story.ts";
import { comparedToday, TODAY } from "../src/lib/today.ts";
import { WORDS } from "../src/lib/vocabulary.ts";
import { type SessionSample, upload } from "../src/lib/wire.ts";
import { wordsFor } from "../src/story/words.ts";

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
    written: { lines: 0, commits: 0, languages: {} },
    habits: { please: 0, thanks: 0, shouting: 0, interruptions: 0, planned: 0 },
    spoken: { words: {}, swears: {} },
    ...extra,
  };
}
const tell = (samples: SessionSample[], timeZone = "UTC") => {
  const story = tellStory(samples, { year: 2026, timeZone, name: "Someone" });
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
  expect(time).toMatchObject({ sessions: 2, hours: 1.5, agentHours: 2.5 });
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

test("the current meta compares an average day, and names who is just ahead and behind", () => {
  expect(TODAY.map(({ lines }) => lines)).toEqual(
    TODAY.map(({ lines }) => lines).toSorted((a, b) => b - a),
  );
  const pace = (lines: number, days = 100) =>
    comparedToday({ lines, commits: 50, languages: { Rust: 10, TypeScript: lines } }, days);
  expect(pace(0)).toBeNull();
  // One day is held to a month here too.
  expect(pace(3000, 1)?.you).toEqual({ language: "TypeScript", lines: 100, commits: 50 / 30 });
  expect(pace(1)?.beaten).toBe(0);
  expect(pace(1e9)?.beaten).toBe(TODAY.length);

  const middle = (TODAY[0] as (typeof TODAY)[number]).lines / 361 - 0.01;
  const story = tell([sample("2026-03-02T10:00:00Z", 60)]);
  const told = {
    ...story,
    today: comparedToday({ lines: middle * 100, commits: 1, languages: {} }, 100),
  };
  expect(wordsFor("today", told).human).toContain(
    TODAY[1] ? `faster than ${TODAY[1].name}` : "ahead of you",
  );
});

describe("how cooked", () => {
  test("100% is what the median legend adds in the same number of days", () => {
    expect(LEGENDS.map((one) => one.lines)).toEqual(
      LEGENDS.map((one) => one.lines).toSorted((a, b) => a - b),
    );
    expect(race({ lines: LEGEND_YEAR, commits: 0 }, 365)).toMatchObject({ legends: 1, beaten: 8 });
    expect(race({ lines: LEGEND_YEAR / 5, commits: 0 }, 73)?.legends).toBeCloseTo(1);
  });
  test("one good day is held to a month", () => {
    expect(race({ lines: 1000, commits: 0 }, 1)?.days).toBe(30);
  });
  test("someone who doesn't code is held to a full-time job, not to engineers", () => {
    const story = tell([
      sample("2026-03-02T10:00:00Z", 60, {
        // A report in Word or Markdown has lines, but it isn't code.
        written: { lines: 900, commits: 0, languages: { HTML: 40 } },
      }),
      sample("2026-03-02T10:00:00Z", 120, { kind: "subagent", prompts: [] }),
    ]);
    expect([story.legends, story.today]).toEqual([null, null]);
    // Three agent hours against 40 a week for 30 days.
    expect(story.cooked).toMatchObject({ basis: "hours", percent: 2 });
    for (const scene of scenesIn(story)) {
      const { fine: _fine, ...card } = wordsFor(scene, story);
      expect(Object.values(card).join(" ")).not.toMatch(/engineer|code|debug|repo|commit/i);
    }
  });
});

test("adds up words and swears, and prints swears masked", () => {
  const told = tellStory(
    [
      sample("2026-03-02T10:00:00Z", 9, {
        spoken: { words: { fix: 2, why: 1 }, swears: { shit: 1 } },
      }),
      sample("2026-03-03T10:00:00Z", 9, { spoken: { words: { why: 3 }, swears: { fuck: 2 } } }),
    ],
    { year: 2026, timeZone: "UTC", name: "Ann" },
  );
  expect(told?.words).toEqual({
    top: [
      { word: "why", count: 4 },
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
  expect(novels(120_000)).toBe("1 novel");
  expect(novels(1_200_000)).toBe("10 novels");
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
        habits: { please: 0, thanks: 0, shouting: 0, interruptions, planned },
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
    expect(titles).not.toContain("Goblin hours debuff");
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
    { id: "acme-project" },
    { tools: { mcp__acme__run: 1 } },
    { written: { lines: 1, commits: 1, languages: {}, files: ["a.ts"] } },
    { written: { lines: 1, commits: 1, languages: { AcmeScript: 1 } } },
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
