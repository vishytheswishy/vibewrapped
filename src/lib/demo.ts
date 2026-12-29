import type { Activity } from "./activities.ts";
import { noCommits } from "./commits.ts";
import type { Tool } from "./names.ts";
import { PHRASES } from "./phrases.ts";
import { type Story, tellStory } from "./story.ts";
import type { SessionSample } from "./wire.ts";

/** A repeatable stand-in for chance, so the demo is the same on every visit. */
export function dice(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

const MODELS: [until: number, model: string][] = [
  [48, "Claude Opus 4.5"],
  [110, "Claude Opus 4.7"],
  [165, "GPT 5.5"],
  [230, "Claude Opus 5.5"],
  [290, "GPT 6.3 Astra"],
  [366, "Claude Opus 5.6"],
];
const SIDE = ["Claude Sonnet 5.5", "GPT 6.1 Sol", "Gemini 4 Argon", "Claude Haiku 5.5"];

/** An invented year for someone who doesn't exist. */
export function demoSamples(): SessionSample[] {
  const roll = dice(1859);
  const between = (low: number, high: number) => low + roll() * (high - low);
  const samples: SessionSample[] = [];
  let id = 0;
  const nextId = () => (++id).toString(16).padStart(32, "0");
  const newYear = Date.UTC(2026, 0, 1) / 1000;

  for (let day = 11; day < 357; day += 1) {
    const weekday = (day + 4) % 7;
    const crunch = (day > 96 && day < 131) || (day > 292 && day < 322);
    const holiday = (day > 182 && day < 196) || (day > 243 && day < 249);
    if (holiday || (!crunch && roll() < (weekday === 0 || weekday === 6 ? 0.72 : 0.13))) continue;
    const main = MODELS.find(([until]) => day < until)?.[1] ?? "other";
    const sessions = Math.ceil(between(1, crunch ? 8 : 4));
    for (let s = 0; s < sessions; s += 1) {
      const late = roll() < (crunch ? 0.42 : 0.2);
      const hour = late ? between(21, 27.4) : between(9, 18);
      const start = Math.round(newYear + day * 86_400 + hour * 3600);
      const marathon = day === 118 && s === 0;
      const length = Math.round(marathon ? 11.6 * 3600 : between(420, crunch ? 9_800 : 5_600));
      const prompts = Array.from({ length: Math.ceil(length / between(260, 900)) }, (_, i) =>
        Math.round(start + (i === 0 ? 0 : roll() * length)),
      ).toSorted((a, b) => a - b);
      const plans = roll() < 0.4;
      const model = roll() < 0.16 ? (SIDE[Math.floor(roll() * SIDE.length)] ?? main) : main;
      const output = Math.round(length * between(70, 190));
      const usage = [
        {
          day: new Date((newYear + day * 86_400) * 1000).toISOString().slice(0, 10),
          model,
          input: Math.round(output * between(0.3, 1.2)),
          cacheWrite: Math.round(output * between(4, 9)),
          cacheRead: Math.round(output * between(70, 160) * (length > 7200 ? 2.4 : 1)),
          output,
        },
      ];
      const said = (rate: number) => Math.round(prompts.length * rate);
      const shipIt = said(model.startsWith("GPT") ? 0.08 : 0.17);
      const many = (rate: number) => Math.round((length / 60) * rate * between(0.5, 1.5));
      const tools: Partial<Record<Tool, number>> = {
        Shell: many(1.1),
        Read: many(0.8),
        Edit: many(0.62),
        Search: many(0.34),
        Web: many(0.06),
        MCP: many(0.11),
        Planning: many(0.04),
      };
      const slice = (share: number) => Math.round(length * share * between(0.6, 1.2));
      const spent: Partial<Record<Activity, number>> = {
        Coding: slice(0.36),
        Testing: slice(0.17),
        Research: slice(0.11),
        Reading: slice(0.1),
        Productivity: slice(0.07),
        Shipping: slice(0.04),
      };
      const lines = Math.round((tools.Edit ?? 0) * between(4, 13));
      samples.push({
        source: model.startsWith("GPT") ? "codex" : "claude-code",
        id: nextId(),
        kind: "session",
        start,
        end: start + length,
        active: [[start, start + length]],
        prompts,
        usage,
        tools,
        spent,
        written: {
          lines,
          languages: { TypeScript: Math.round(lines * 0.7), Rust: Math.round(lines * 0.1) },
        },
        commits: { features: many(0.012), fixes: many(0.019), other: many(0.01) },
        habits: {
          interruptions: prompts.filter(() => roll() < (plans ? 0.02 : 0.05) * (late ? 1.7 : 1))
            .length,
          planned: plans ? Math.ceil(prompts.length * 0.2) : 0,
          handsOff: Math.floor(prompts.length * (late ? 1 : 0.9)),
          long: said(0.05),
        },
        patterns: {
          eligible: prompts.length,
          short: said(0.24),
          questions: said(0.31),
          hits: [
            [PHRASES.indexOf("ship it"), shipIt, said(0.06), said(0.04)],
            [PHRASES.indexOf("can you"), said(0.18), said(0.16), 0],
            [PHRASES.indexOf("try again"), said(0.07), said(0.04), 0],
            [PHRASES.indexOf("looks good"), said(0.05), said(0.05), 0],
          ].filter(([, hits]) => hits) as [number, number, number, number][],
        },
        spoken: {
          words: {
            "let's": said(0.28),
            please: said(0.19),
            fix: said(0.35),
            why: said(0.12),
            ship: shipIt + said(0.03),
            try: said(0.09),
            again: said(0.1),
            look: said(0.07),
            good: said(0.09),
            wait: said(0.06),
            clean: said(0.05),
          },
          swears: { shit: said(late ? 0.05 : 0.01), wtf: said(0.02) },
        },
      });
      const zerg = day === 304 && s === 0;
      const helpers = zerg ? 96 : roll() < 0.3 ? Math.ceil(between(1, crunch ? 6 : 3)) : 0;
      for (let h = 0; h < helpers; h += 1) {
        const from = Math.round(start + roll() * (zerg ? 500 : length * 0.6));
        const to = Math.round(from + between(zerg ? 500 : 90, 900));
        samples.push({
          source: "claude-code",
          id: nextId(),
          kind: "subagent",
          start: from,
          end: to,
          active: [[from, to]],
          prompts: [],
          usage: [],
          written: { lines: 0, languages: {} },
          tools: { Read: Math.round(between(4, 30)), Search: Math.round(between(2, 18)) },
          spent: {},
          commits: noCommits(),
          habits: { interruptions: 0, planned: 0, handsOff: 0, long: 0 },
          spoken: { words: {}, swears: {} },
        });
      }
    }
  }
  return samples;
}

export const demoStory = (): Story =>
  tellStory(demoSamples(), {
    year: 2026,
    timeZone: "UTC",
    name: "Demo Goblin",
    github: {
      contributions: 6_120,
      streak: { days: 34, first: "2026-10-20", last: "2026-11-22" },
      daysOff: 88,
      features: 0,
      fixes: 0,
      lines: null,
    },
  }) as Story;
