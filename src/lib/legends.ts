/**
 * How much well-known engineers shipped by hand, in the year before agents got good.
 *
 * Lines added on default branches of public GitHub repositories, from 2024-11-24 to
 * 2025-11-23, the day before Claude Opus 4.5 came out. Merges are left out, and so is
 * any commit over 2,000 lines, which is nearly always vendored or generated code.
 * `scripts/legends.ts` measures it again. Private work isn't in the lines, and some of
 * these people had already started using AI, so this is a yardstick and not a ranking.
 *
 * `contributions` is the total on their GitHub profile for the same days, which counts
 * private work for people who show it. `scripts/contributions.ts` measures it again.
 */
export const LEGENDS = [
  {
    name: "Linus Torvalds",
    login: "torvalds",
    known: "Linux",
    lines: 13_533,
    commits: 161,
    contributions: 2_809,
  },
  {
    name: "Dan Abramov",
    login: "gaearon",
    known: "React",
    lines: 21_678,
    commits: 454,
    contributions: 1_188,
  },
  {
    name: "Fabien Potencier",
    login: "fabpot",
    known: "Symfony",
    lines: 23_728,
    commits: 805,
    contributions: 5_051,
  },
  {
    name: "DHH",
    login: "dhh",
    known: "Rails",
    lines: 26_460,
    commits: 2_669,
    contributions: 10_309,
  },
  {
    name: "Alex Kladov",
    login: "matklad",
    known: "rust-analyzer",
    lines: 37_398,
    commits: 787,
    contributions: 3_653,
  },
  {
    name: "George Hotz",
    login: "geohot",
    known: "tinygrad",
    lines: 47_333,
    commits: 1_046,
    contributions: 2_535,
  },
  {
    name: "David Tolnay",
    login: "dtolnay",
    known: "serde",
    lines: 55_707,
    commits: 2_457,
    contributions: 5_327,
  },
  {
    name: "Rich Harris",
    login: "Rich-Harris",
    known: "Svelte",
    lines: 59_013,
    commits: 838,
    contributions: 2_996,
  },
  {
    name: "Sindre Sorhus",
    login: "sindresorhus",
    known: "npm",
    lines: 66_645,
    commits: 744,
    contributions: 2_688,
  },
  {
    name: "Andrew Gallant",
    login: "burntsushi",
    known: "ripgrep",
    lines: 77_273,
    commits: 849,
    contributions: 1_784,
  },
  {
    name: "Georgi Gerganov",
    login: "ggerganov",
    known: "llama.cpp",
    lines: 86_355,
    commits: 1_225,
    contributions: 3_960,
  },
  {
    name: "Andrew Kelley",
    login: "andrewrk",
    known: "Zig",
    lines: 99_770,
    commits: 1_291,
    contributions: 1_908,
  },
  {
    name: "Jarred Sumner",
    login: "Jarred-Sumner",
    known: "Bun",
    lines: 131_983,
    commits: 1_022,
    contributions: 5_688,
  },
  {
    name: "Simon Willison",
    login: "simonw",
    known: "Datasette",
    lines: 135_063,
    commits: 1_858,
    contributions: 7_152,
  },
  {
    name: "Mitchell Hashimoto",
    login: "mitchellh",
    known: "Ghostty",
    lines: 151_030,
    commits: 2_001,
    contributions: 5_824,
  },
  {
    name: "Charlie Marsh",
    login: "charliermarsh",
    known: "uv",
    lines: 179_668,
    commits: 1_208,
    contributions: 10_786,
  },
  {
    name: "Anthony Fu",
    login: "antfu",
    known: "VueUse",
    lines: 498_019,
    commits: 2_429,
    contributions: 4_555,
  },
] as const;

export const LEGENDS_FROM = "2024-11-24";
export const LEGENDS_TO = "2025-11-23";

/** One edit or commit bigger than this is a paste, not writing. Same rule for everyone. */
export const TOO_BIG = 2_000;
/** Fewer days than this would turn one good afternoon into a legendary year. */
export const FEWEST_DAYS = 30;

const middleOf = (values: number[]) =>
  values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)] as number;
/** What the median legend did in a year: lines added, and GitHub contributions. */
export const LEGEND_YEAR = middleOf(LEGENDS.map(({ lines }) => lines));
export const LEGEND_CONTRIBUTIONS = middleOf(LEGENDS.map(({ contributions }) => contributions));

/** Someone everyone's heard of, so the percentage has something to stand next to. */
export const LINUS = Math.round((LEGENDS[0].contributions / LEGEND_CONTRIBUTIONS) * 100);

/** How many median legends it takes to write this many lines in this many days. */
export function race(lines: number, span: number): number | null {
  return lines > 0 ? lines / ((LEGEND_YEAR * Math.max(FEWEST_DAYS, span)) / 365) : null;
}
