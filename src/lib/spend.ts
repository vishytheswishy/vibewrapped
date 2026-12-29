import type { SessionSample } from "./wire.ts";

/**
 * What each model's maker charges per million tokens, in US dollars: input, writing to the
 * cache, reading from it, and output. From LiteLLM's public price list on 2026-12-28.
 */
const PRICES: Record<string, readonly [number, number, number, number]> = {
  "Claude Fable 5.2": [8, 10, 0.2, 40],
  "Claude Fable 5.1": [10, 12.5, 0.25, 50],
  "Claude Fable 5": [10, 12.5, 1, 50],
  "Claude Opus 5.6": [4, 5, 0.2, 20],
  "Claude Opus 5.5": [4, 5, 0.2, 20],
  "Claude Opus 5": [5, 6.25, 0.5, 25],
  "Claude Opus 4.8": [5, 6.25, 0.5, 25],
  "Claude Opus 4.7": [5, 6.25, 0.5, 25],
  "Claude Opus 4.6": [5, 6.25, 0.5, 25],
  "Claude Opus 4.5": [5, 6.25, 0.5, 25],
  "Claude Sonnet 5.6": [2, 2.5, 0.1, 10],
  "Claude Sonnet 5.5": [2, 2.5, 0.1, 10],
  "Claude Sonnet 5": [2, 2.5, 0.2, 10],
  "Claude Sonnet 4.6": [3, 3.75, 0.3, 15],
  "Claude Sonnet 4.5": [3, 3.75, 0.3, 15],
  "Claude Haiku 5.5": [0.1, 0.125, 0.01, 0.5],
  "Claude Haiku 4.5": [1, 1.25, 0.1, 5],
  "GPT 6.3 Astra": [8, 10, 0.4, 40],
  "GPT 6.2 Astra": [8, 10, 0.4, 40],
  "GPT 6 Astra": [10, 12.5, 1, 50],
  "GPT 6.2 Sol": [2, 2.5, 0.1, 10],
  "GPT 6.1 Sol": [2, 2.5, 0.1, 10],
  "GPT 6 Sol": [2, 2.5, 0.2, 10],
  "GPT 5.5": [5, 5, 0.5, 30],
  "GPT 5.4": [2.5, 2.5, 0.25, 15],
  "GPT 5.3 Codex": [1.75, 1.75, 0.175, 14],
  "GPT 5.2 Codex": [1.75, 1.75, 0.175, 14],
  "GPT 5.1": [1.25, 1.25, 0.125, 10],
  "GPT 5": [1.25, 1.25, 0.125, 10],
};

/**
 * What developers' agents cost in 30 days at those prices, by the share of people below it.
 * Viberank's public figures for 1,473 people who track their use, read on 2026-12-28:
 * https://www.viberank.app/data (CC BY 4.0). It's one figure across every app.
 */
export const TRACKERS = 1_473;
const MONTHS = [
  [0.1, 188.94],
  [0.25, 585.16],
  [0.5, 1_680.45],
  [0.75, 4_440.97],
  [0.9, 10_968.52],
  [0.99, 52_402.22],
] as const;
const [LOWEST, HIGHEST] = [MONTHS[0], MONTHS[MONTHS.length - 1] as (typeof MONTHS)[5]];
/** Viberank leaves out anyone with less than a week, so a wild weekend isn't a wild month. */
const FEWEST_DAYS = 7;

/** The share of people whose agents cost less than this in 30 days. */
export function shareBelow(month: number): number {
  if (month <= LOWEST[1]) return LOWEST[0];
  if (month >= HIGHEST[1]) return HIGHEST[0];
  const above = MONTHS.findIndex(([, cost]) => cost > month);
  const [[low, from], [high, to]] = [MONTHS[above - 1] ?? LOWEST, MONTHS[above] ?? HIGHEST];
  // Spending spreads out like a multiplication, so read between two points on a log scale.
  return low + ((high - low) * Math.log(month / from)) / Math.log(to / from);
}

export interface Spend {
  /** US dollars at list prices. A subscription costs its owner far less. */
  dollars: number;
  /** The share of people who track their spending whose agents cost less. */
  below: number;
}

/** Null when it covers too few days, or no model has a known price. */
export function spendOf(usage: SessionSample["usage"], days: number): Spend | null {
  let dollars = 0;
  for (const { model, input, cacheWrite, cacheRead, output } of usage) {
    const price = PRICES[model];
    if (!price) continue;
    const [fresh, write, read, written] = price;
    dollars += (input * fresh + cacheWrite * write + cacheRead * read + output * written) / 1e6;
  }
  if (dollars === 0 || days < FEWEST_DAYS) return null;
  return { dollars, below: shareBelow((dollars / days) * 30) };
}
