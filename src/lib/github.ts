import { z } from "zod";
import { commitKind, noCommits } from "./commits.ts";
import { dateOf, dayNumberOf, longestRunOf } from "./days.ts";
import { YEAR } from "./site.ts";

/** Someone's year as GitHub counts it. Nothing on their own computer can change these. */
export interface GitHubYear {
  /** The total on their profile, private work included. */
  contributions: number;
  streak: { days: number; first: string; last: string } | null;
  /** Days so far this year without a contribution. */
  daysOff: number;
  /** Public commits only. GitHub never shows us a private one's message. */
  features: number;
  fixes: number;
}

/** Sign-in waits for this, so it gives up quickly. */
const PATIENCE_MS = 5_000;
/** GitHub's search never goes past its first 1,000 results. */
const PAGE = 100;
const MOST_PAGES = 10;

const answer = z.object({
  data: z.object({
    viewer: z.object({
      login: z.string(),
      contributionsCollection: z.object({
        contributionCalendar: z.object({
          totalContributions: z.int(),
          weeks: z.array(
            z.object({
              contributionDays: z.array(
                z.object({ date: z.iso.date(), contributionCount: z.int() }),
              ),
            }),
          ),
        }),
      }),
    }),
  }),
});

const found = z.object({
  total_count: z.int(),
  items: z.array(z.object({ commit: z.object({ message: z.string() }) })),
});

/** Reads each public commit's message once, to count what kind it was. */
async function publicCommits(login: string, headers: HeadersInit, signal: AbortSignal) {
  const page = async (number: number) => {
    const query = new URLSearchParams({
      q: `author:${login} author-date:${YEAR}-01-01..${YEAR}-12-31`,
      per_page: String(PAGE),
      page: String(number),
    });
    const response = await fetch(`https://api.github.com/search/commits?${query}`, {
      headers,
      signal,
    });
    return found.parse(await response.json());
  };
  const first = await page(1);
  const pages = Math.min(MOST_PAGES, Math.ceil(first.total_count / PAGE));
  const rest = await Promise.all(
    Array.from({ length: Math.max(0, pages - 1) }, (_, i) => page(i + 2)),
  );
  const kinds = noCommits();
  for (const { commit } of [first, ...rest].flatMap(({ items }) => items))
    kinds[commitKind(commit.message.split("\n")[0] ?? "")] += 1;
  return kinds;
}

/** Someone's username and year on GitHub, read with the key their sign-in just gave us. */
export async function githubYear(
  token: string,
): Promise<{ login: string; github: GitHubYear } | null> {
  const range = `from:"${YEAR}-01-01T00:00:00Z",to:"${YEAR}-12-31T23:59:59Z"`;
  const headers = { authorization: `Bearer ${token}`, "user-agent": "vibewrapped" };
  const signal = AbortSignal.timeout(PATIENCE_MS);
  try {
    const response = await fetch("https://api.github.com/graphql", {
      method: "POST",
      headers,
      body: JSON.stringify({
        query: `{viewer{login contributionsCollection(${range}){contributionCalendar{totalContributions weeks{contributionDays{date contributionCount}}}}}}`,
      }),
      signal,
    });
    const { login, contributionsCollection } = answer.parse(await response.json()).data.viewer;
    const { totalContributions, weeks } = contributionsCollection.contributionCalendar;
    // Whole weeks come back, so the ends of the list can be in another year or still to come.
    const today = new Date().toISOString().slice(0, 10);
    const days = weeks
      .flatMap((week) => week.contributionDays)
      .filter(({ date }) => date.startsWith(`${YEAR}-`) && date <= today);
    const active = days
      .filter((day) => day.contributionCount > 0)
      .map((day) => dayNumberOf(day.date));
    const run = longestRunOf(active);
    // The calendar is worth having even when the search is too slow.
    const commits = await publicCommits(login, headers, signal).catch(noCommits);
    return {
      login,
      github: {
        contributions: totalContributions,
        streak: run && { days: run.days, first: dateOf(run.first), last: dateOf(run.last) },
        daysOff: days.length - active.length,
        features: commits.features,
        fixes: commits.fixes,
      },
    };
  } catch {
    return null;
  }
}
