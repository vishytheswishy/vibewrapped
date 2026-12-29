/**
 * Prints each engineer's GitHub contributions for `src/lib/today.ts` and `src/lib/legends.ts`,
 * counted the way their profile counts them. Needs GH_TOKEN.
 */
import { z } from "zod";
import { LEGENDS, LEGENDS_FROM, LEGENDS_TO } from "../src/lib/legends.ts";
import { TODAY, TODAY_FROM, TODAY_TO } from "../src/lib/today.ts";
import { ask } from "./github.ts";

const DAY = 86_400_000;
const year = z.object({
  user: z.object({
    contributionsCollection: z.object({
      contributionCalendar: z.object({ totalContributions: z.int() }),
    }),
  }),
});

/** GitHub gives up on a busy account's whole year, so a range that fails is asked for in halves. */
async function contributions(login: string, from: number, to: number): Promise<number> {
  const at = (day: number, clock: string) =>
    `${new Date(day).toISOString().slice(0, 10)}T${clock}Z`;
  try {
    const { user } = await ask(
      `{user(login:"${login}"){contributionsCollection(from:"${at(from, "00:00:00")}",to:"${at(to, "23:59:59")}"){contributionCalendar{totalContributions}}}}`,
      year,
      2,
    );
    return user.contributionsCollection.contributionCalendar.totalContributions;
  } catch (error) {
    if (from === to) throw error;
    const middle = from + Math.floor((to - from) / DAY / 2) * DAY;
    return (
      (await contributions(login, from, middle)) + (await contributions(login, middle + DAY, to))
    );
  }
}

for (const [who, from, to] of [
  [TODAY, TODAY_FROM, TODAY_TO],
  [LEGENDS, LEGENDS_FROM, LEGENDS_TO],
] as const)
  for (const { login } of who)
    console.log(from, login, await contributions(login, Date.parse(from), Date.parse(to)));
