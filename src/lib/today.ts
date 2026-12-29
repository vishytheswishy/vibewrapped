import type { Language } from "./languages.ts";
import { FEWEST_DAYS } from "./legends.ts";

export const TODAY_FROM = "2026-01-01";
export const TODAY_TO = "2026-12-27";

/**
 * How much well-known engineers are shipping this year, however they write it.
 *
 * The same rules as the legends: lines added on default branches of public GitHub
 * repositories, without merges or commits over 2,000 lines. `language` is where most of
 * those lines went, going by file extension. `scripts/today.ts` measures it again,
 * and `scripts/contributions.ts` measures `contributions`.
 */
export const TODAY: readonly {
  name: string;
  login: string;
  known: string;
  language: Language;
  lines: number;
  commits: number;
  /** The total on their GitHub profile. Private work counts if they chose to show it. */
  contributions: number;
}[] = [
  {
    name: "Peter Steinberger",
    login: "steipete",
    known: "OpenClaw",
    language: "TypeScript",
    lines: 16_266_194,
    commits: 88_816,
    contributions: 839_760,
  },
  {
    name: "Jesse Vincent",
    login: "obra",
    known: "Superpowers",
    language: "Go",
    lines: 5_114_802,
    commits: 26_892,
    contributions: 72_083,
  },
  {
    name: "Garry Tan",
    login: "garrytan",
    known: "gstack",
    language: "TypeScript",
    lines: 4_379_336,
    commits: 21_463,
    contributions: 49_085,
  },
  {
    name: "Theo Browne",
    login: "t3dotgg",
    known: "T3 Code",
    language: "Rust",
    lines: 2_759_910,
    commits: 14_767,
    contributions: 87_602,
  },
  {
    name: "Charlie Marsh",
    login: "charliermarsh",
    known: "uv",
    language: "Rust",
    lines: 2_010_185,
    commits: 13_189,
    contributions: 40_462,
  },
  {
    name: "Armin Ronacher",
    login: "mitsuhiko",
    known: "Flask",
    language: "Rust",
    lines: 1_866_176,
    commits: 9_837,
    contributions: 15_967,
  },
  {
    name: "Mario Zechner",
    login: "badlogic",
    known: "pi",
    language: "TypeScript",
    lines: 1_567_652,
    commits: 9_355,
    contributions: 11_209,
  },
  {
    name: "David Heinemeier Hansson",
    login: "dhh",
    known: "Omarchy",
    language: "Shell",
    lines: 797_929,
    commits: 8_551,
    contributions: 22_632,
  },
  {
    name: "Dax Raad",
    login: "thdxr",
    known: "opencode",
    language: "Rust",
    lines: 709_034,
    commits: 4_287,
    contributions: 12_976,
  },
  {
    name: "Simon Willison",
    login: "simonw",
    known: "Datasette",
    language: "Python",
    lines: 621_362,
    commits: 4_335,
    contributions: 14_056,
  },
  {
    name: "Steve Yegge",
    login: "steveyegge",
    known: "Beads",
    language: "Go",
    lines: 582_099,
    commits: 4_243,
    contributions: 6_476,
  },
  {
    name: "Anthony Fu",
    login: "antfu",
    known: "Slidev",
    language: "TypeScript",
    lines: 476_149,
    commits: 2_296,
    contributions: 4_673,
  },
  {
    name: "Mitchell Hashimoto",
    login: "mitchellh",
    known: "Ghostty",
    language: "Zig",
    lines: 308_596,
    commits: 2_074,
    contributions: 10_653,
  },
  {
    name: "Andrej Karpathy",
    login: "karpathy",
    known: "nanochat",
    language: "Python",
    lines: 15_052,
    commits: 204,
    contributions: 362,
  },
];

export const TODAY_DAYS = (Date.parse(TODAY_TO) - Date.parse(TODAY_FROM)) / 86_400_000 + 1;
/** With fewer than this, someone's work isn't on GitHub, so what their agents did says more. */
export const FEWEST_CONTRIBUTIONS = 100;

export interface Today {
  /** GitHub contributions this year, or lines added in an average day without them. */
  measure: "contributions" | "lines";
  you: { value: number; language: Language | null };
  /** The days your lines cover. */
  days: number;
  /** Everyone measured, highest first. */
  field: { name: string; login: string; known: string; language: Language; value: number }[];
  beaten: number;
}

export function comparedToday(
  written: { lines: number; languages: Partial<Record<Language, number>> },
  span: number,
  contributions: number | null,
): Today | null {
  const github = contributions !== null && contributions >= FEWEST_CONTRIBUTIONS;
  if (!github && written.lines === 0) return null;
  const days = Math.max(FEWEST_DAYS, span);
  const [top] = Object.entries(written.languages).toSorted((a, b) => b[1] - a[1]);
  const value = github ? contributions : written.lines / days;
  const field = TODAY.map((one) => ({
    name: one.name,
    login: one.login,
    known: one.known,
    language: one.language,
    value: github ? one.contributions : one.lines / TODAY_DAYS,
  })).toSorted((a, b) => b.value - a.value);
  return {
    measure: github ? "contributions" : "lines",
    you: { value, language: (top?.[0] as Language | undefined) ?? null },
    days,
    field,
    beaten: field.filter((one) => one.value < value).length,
  };
}
