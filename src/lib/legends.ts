/**
 * How much well-known engineers shipped by hand, in the year before agents got good.
 *
 * Lines added on default branches of public GitHub repositories, from 2024-11-24 to
 * 2025-11-23, the day before Claude Opus 4.5 came out. Merges are left out, and so is
 * any commit over 2,000 lines, which is nearly always vendored or generated code.
 * `scripts/legends.ts` measures it again. Private work isn't counted, and some of
 * these people had already started using AI, so this is a yardstick and not a ranking.
 */
export const LEGENDS = [
  { name: "Linus Torvalds", login: "torvalds", known: "Linux", lines: 13_533, commits: 161 },
  { name: "Dan Abramov", login: "gaearon", known: "React", lines: 21_678, commits: 454 },
  { name: "Fabien Potencier", login: "fabpot", known: "Symfony", lines: 23_728, commits: 805 },
  { name: "DHH", login: "dhh", known: "Rails", lines: 26_460, commits: 2_669 },
  { name: "Alex Kladov", login: "matklad", known: "rust-analyzer", lines: 37_398, commits: 787 },
  { name: "George Hotz", login: "geohot", known: "tinygrad", lines: 47_333, commits: 1_046 },
  { name: "David Tolnay", login: "dtolnay", known: "serde", lines: 55_707, commits: 2_457 },
  { name: "Rich Harris", login: "Rich-Harris", known: "Svelte", lines: 59_013, commits: 838 },
  { name: "Sindre Sorhus", login: "sindresorhus", known: "npm", lines: 66_645, commits: 744 },
  { name: "Andrew Gallant", login: "burntsushi", known: "ripgrep", lines: 77_273, commits: 849 },
  {
    name: "Georgi Gerganov",
    login: "ggerganov",
    known: "llama.cpp",
    lines: 86_355,
    commits: 1_225,
  },
  { name: "Andrew Kelley", login: "andrewrk", known: "Zig", lines: 99_770, commits: 1_291 },
  { name: "Jarred Sumner", login: "Jarred-Sumner", known: "Bun", lines: 131_983, commits: 1_022 },
  { name: "Simon Willison", login: "simonw", known: "Datasette", lines: 135_063, commits: 1_858 },
  {
    name: "Mitchell Hashimoto",
    login: "mitchellh",
    known: "Ghostty",
    lines: 151_030,
    commits: 2_001,
  },
  { name: "Charlie Marsh", login: "charliermarsh", known: "uv", lines: 179_668, commits: 1_208 },
  { name: "Anthony Fu", login: "antfu", known: "VueUse", lines: 498_019, commits: 2_429 },
] as const;

/** One edit or commit bigger than this is a paste, not writing. Same rule for everyone. */
export const TOO_BIG = 2_000;
/** Fewer days than this would turn one good afternoon into a legendary year. */
export const FEWEST_DAYS = 30;

const middle = Math.floor(LEGENDS.length / 2);
/** Lines the median legend added in a year. */
export const LEGEND_YEAR = LEGENDS.map(({ lines }) => lines).toSorted((a, b) => a - b)[
  middle
] as number;

export interface Race {
  lines: number;
  commits: number;
  /** Days the comparison covers, and what the median legend adds in that many. */
  days: number;
  par: number;
  /** 1 is one median legend. */
  legends: number;
  /** Everyone on the panel over the same number of days, fewest lines first. */
  /** `login` is their GitHub account, where the commits are. */
  field: { name: string; login: string; known: string; lines: number }[];
  beaten: number;
}

export function race(written: { lines: number; commits: number }, span: number): Race | null {
  if (written.lines === 0) return null;
  const days = Math.max(FEWEST_DAYS, span);
  const field = LEGENDS.map(({ name, login, known, lines }) => ({
    name,
    login,
    known,
    lines: Math.round((lines * days) / 365),
  }));
  const par = (LEGEND_YEAR * days) / 365;
  return {
    ...written,
    days,
    par: Math.round(par),
    legends: written.lines / par,
    field,
    beaten: field.filter(({ lines }) => lines < written.lines).length,
  };
}
