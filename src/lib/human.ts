/** Agent numbers, turned into things a person has a feel for. */

const WORDS_PER_TOKEN = 0.75;
const NOVEL = 90_000;
const WAR_AND_PEACE = 587_000;
const TYPING_WPM = 40;
/** 40 hours a week, all 52 weeks. */
const WORK_YEAR = 2_080;
const WORK_WEEK = 40;

const n = (value: number) =>
  value >= 10 ? Math.round(value).toLocaleString("en-US") : String(Number(value.toFixed(1)));
const of = (value: number, one: string, many = `${one}s`) =>
  `${n(value)} ${n(value) === "1" ? one : many}`;

export const workWeeksIn = (hours: number) => hours / WORK_WEEK;
export const workWeeks = (hours: number) => of(workWeeksIn(hours), "full-time work week");
export const engineerYears = (hours: number) => hours / WORK_YEAR;

/** Something long to hold a number of hours up against. */
export function hoursAs(hours: number): string {
  // Launch to landing, 102 h 45 min.
  if (hours >= 206)
    return `Apollo 11 got to the Moon in 103 hours. You could have gone ${of(hours / 102.75, "time")}.`;
  // The extended cuts, 726 minutes.
  if (hours >= 24)
    return `That's every extended Lord of the Rings, ${of(hours / 12.1, "time")} through.`;
  if (hours >= 14) return "That's a flight from New York to Tokyo, with time for customs.";
  if (hours >= 6) return `That's ${of(hours / 0.4, "anime episode")} without touching the remote.`;
  return `That's ${of(hours / 2, "movie")} back to back.`;
}

/** One session or one unattended run, in 24-minute episodes. */
export const episodes = (seconds: number) => of(seconds / 1440, "anime episode");

export const books = (tokens: number) => (tokens * WORDS_PER_TOKEN) / NOVEL;
export const novels = (tokens: number) => of(books(tokens), "novel");
export const warAndPeaces = (tokens: number) =>
  of((tokens * WORDS_PER_TOKEN) / WAR_AND_PEACE, "time");

/** How long a person would take to type it, at 40 words a minute in 8-hour days. */
export function typing(tokens: number): string {
  const hours = (tokens * WORDS_PER_TOKEN) / TYPING_WPM / 60;
  return hours >= WORK_YEAR
    ? of(hours / WORK_YEAR, "year")
    : hours >= WORK_WEEK
      ? of(hours / WORK_WEEK, "week")
      : of(hours / 8, "day");
}

/** Bezos's rule: a team two pizzas can feed, call it eight people. */
export const pizzaTeams = (people: number) => of(people / 8, "two-pizza team");
