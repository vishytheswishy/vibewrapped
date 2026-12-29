/** Days as whole numbers since 1970, so the next day is always one more. */
export const DAY = 86_400;

export const dateOf = (dayNumber: number) =>
  new Date(dayNumber * DAY * 1000).toISOString().slice(0, 10);
export const dayNumberOf = (date: string) => Date.parse(`${date}T00:00:00Z`) / 1000 / DAY;

/** The longest stretch without a day off. Takes the days in order. */
export function longestRunOf(days: number[]): { days: number; first: number; last: number } | null {
  let best: { days: number; first: number; last: number } | null = null;
  let first = Number.NaN;
  let previous = Number.NaN;
  for (const day of days) {
    if (day !== previous + 1) first = day;
    previous = day;
    if (!best || day - first + 1 > best.days) best = { days: day - first + 1, first, last: day };
  }
  return best;
}
