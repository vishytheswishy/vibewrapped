import type { Language } from "./languages.ts";
import { FEWEST_DAYS } from "./legends.ts";

export const TODAY_FROM = "2026-01-01";
export const TODAY_TO = "2026-12-27";

/**
 * How much well-known engineers are shipping this year, however they write it.
 *
 * The same rules as the legends: lines added on default branches of public GitHub
 * repositories, without merges or commits over 2,000 lines. `language` is where most of
 * those lines went, going by file extension. `scripts/today.ts` measures it again.
 */
export const TODAY: readonly {
  name: string;
  login: string;
  known: string;
  language: Language;
  lines: number;
  commits: number;
}[] = [
  {
    name: "Peter Steinberger",
    login: "steipete",
    known: "OpenClaw",
    language: "TypeScript",
    lines: 16_266_194,
    commits: 88_816,
  },
  {
    name: "Jesse Vincent",
    login: "obra",
    known: "Superpowers",
    language: "Go",
    lines: 5_114_802,
    commits: 26_892,
  },
  {
    name: "Garry Tan",
    login: "garrytan",
    known: "gstack",
    language: "TypeScript",
    lines: 4_379_336,
    commits: 21_463,
  },
  {
    name: "Theo Browne",
    login: "t3dotgg",
    known: "T3 Code",
    language: "Rust",
    lines: 2_759_910,
    commits: 14_767,
  },
  {
    name: "Charlie Marsh",
    login: "charliermarsh",
    known: "uv",
    language: "Rust",
    lines: 2_010_185,
    commits: 13_189,
  },
  {
    name: "Armin Ronacher",
    login: "mitsuhiko",
    known: "Flask",
    language: "Rust",
    lines: 1_866_176,
    commits: 9_837,
  },
  {
    name: "Mario Zechner",
    login: "badlogic",
    known: "pi",
    language: "TypeScript",
    lines: 1_567_652,
    commits: 9_355,
  },
  {
    name: "David Heinemeier Hansson",
    login: "dhh",
    known: "Omarchy",
    language: "Shell",
    lines: 797_929,
    commits: 8_551,
  },
  {
    name: "Dax Raad",
    login: "thdxr",
    known: "opencode",
    language: "Rust",
    lines: 709_034,
    commits: 4_287,
  },
  {
    name: "Simon Willison",
    login: "simonw",
    known: "Datasette",
    language: "Python",
    lines: 621_362,
    commits: 4_335,
  },
  {
    name: "Steve Yegge",
    login: "steveyegge",
    known: "Beads",
    language: "Go",
    lines: 582_099,
    commits: 4_243,
  },
  {
    name: "Anthony Fu",
    login: "antfu",
    known: "Slidev",
    language: "TypeScript",
    lines: 476_149,
    commits: 2_296,
  },
  {
    name: "Mitchell Hashimoto",
    login: "mitchellh",
    known: "Ghostty",
    language: "Zig",
    lines: 308_596,
    commits: 2_074,
  },
  {
    name: "Andrej Karpathy",
    login: "karpathy",
    known: "nanochat",
    language: "Python",
    lines: 15_052,
    commits: 204,
  },
];

const TODAY_DAYS = (Date.parse(TODAY_TO) - Date.parse(TODAY_FROM)) / 86_400_000 + 1;

interface Pace {
  /** Where most of their code went. Nobody's is null unless it was all prose and data. */
  language: Language | null;
  /** Lines added and commits made in an average day, days off included. */
  lines: number;
  commits: number;
}

export interface Today {
  you: Pace;
  /** The days your average covers. */
  days: number;
  /** Everyone measured, most lines a day first. */
  field: (Pace & { name: string; login: string; known: string })[];
  beaten: number;
}

export function comparedToday(
  written: { lines: number; commits: number; languages: Partial<Record<Language, number>> },
  span: number,
): Today | null {
  if (written.lines === 0) return null;
  const days = Math.max(FEWEST_DAYS, span);
  const [top] = Object.entries(written.languages).toSorted((a, b) => b[1] - a[1]);
  const you = {
    language: (top?.[0] as Language | undefined) ?? null,
    lines: written.lines / days,
    commits: written.commits / days,
  };
  const field = TODAY.map(({ name, login, known, language, lines, commits }) => ({
    name,
    login,
    known,
    language,
    lines: lines / TODAY_DAYS,
    commits: commits / TODAY_DAYS,
  }));
  return { you, days, field, beaten: field.filter((one) => one.lines < you.lines).length };
}
