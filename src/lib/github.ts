import { z } from "zod";
import { commitKind, noCommits } from "./commits.ts";
import { dateOf, dayNumberOf, longestRunOf } from "./days.ts";
import { TOO_BIG } from "./legends.ts";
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
  /**
   * Lines added in public commits, and in other people's public pull requests they reviewed.
   * Null when GitHub was too slow to say.
   */
  lines: { shipped: number; reviewed: number } | null;
}

/** Sign-in waits for this, so it gives up quickly. */
const PATIENCE_MS = 8_000;
/** GitHub's search never goes past its first 1,000 results. */
const PAGE = 100;
const MOST_PAGES = 10;
/** Their busiest public repositories, and the latest commits in each. */
const MOST_REPOSITORIES = 25;
const MOST_COMMITS = 100;

const answer = z.object({
  data: z.object({
    viewer: z.object({
      id: z.string(),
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

const shippedIn = z.object({
  data: z.object({
    viewer: z.object({
      contributionsCollection: z.object({
        commitContributionsByRepository: z.array(
          z.object({
            repository: z.object({
              isPrivate: z.boolean(),
              defaultBranchRef: z
                .object({
                  target: z.object({
                    history: z.object({
                      nodes: z.array(
                        z.object({
                          oid: z.string(),
                          additions: z.int(),
                          parents: z.object({ totalCount: z.int() }),
                        }),
                      ),
                    }),
                  }),
                })
                .nullable(),
            }),
          }),
        ),
      }),
    }),
  }),
});

const reviewedIn = z.object({
  data: z.object({
    viewer: z.object({
      contributionsCollection: z.object({
        pullRequestReviewContributions: z.object({
          nodes: z.array(
            z.object({
              pullRequest: z.object({
                id: z.string(),
                additions: z.int(),
                author: z.object({ login: z.string() }).nullable(),
                repository: z.object({ isPrivate: z.boolean() }),
              }),
            }),
          ),
        }),
      }),
    }),
  }),
});

const RANGE = `from:"${YEAR}-01-01T00:00:00Z",to:"${YEAR}-12-31T23:59:59Z"`;

async function graphql(query: string, headers: HeadersInit, signal: AbortSignal) {
  const response = await fetch("https://api.github.com/graphql", {
    method: "POST",
    headers,
    body: JSON.stringify({ query }),
    signal,
  });
  return response.json();
}

/** Counts lines in public work. Merges and huge changes don't count: nobody typed those. */
async function publicLines(
  { id, login }: { id: string; login: string },
  headers: HeadersInit,
  signal: AbortSignal,
): Promise<GitHubYear["lines"]> {
  const ask = (part: string) =>
    graphql(`{viewer{contributionsCollection(${RANGE}){${part}}}}`, headers, signal);
  const history = `history(first:${MOST_COMMITS},since:"${YEAR}-01-01T00:00:00Z",until:"${YEAR}-12-31T23:59:59Z",author:{id:${JSON.stringify(id)}}){nodes{oid additions parents{totalCount}}}`;
  const [shipped, reviewed] = await Promise.all([
    ask(
      `commitContributionsByRepository(maxRepositories:${MOST_REPOSITORIES}){repository{isPrivate defaultBranchRef{target{...on Commit{${history}}}}}}`,
    ),
    ask(
      "pullRequestReviewContributions(first:100){nodes{pullRequest{id additions author{login} repository{isPrivate}}}}",
    ),
  ]);
  // A fork holds the same commits again, and a pull request can be reviewed twice.
  const commits = new Map(
    shippedIn
      .parse(shipped)
      .data.viewer.contributionsCollection.commitContributionsByRepository.filter(
        ({ repository }) => !repository.isPrivate,
      )
      .flatMap(({ repository }) => repository.defaultBranchRef?.target.history.nodes ?? [])
      .filter(({ parents, additions }) => parents.totalCount < 2 && additions <= TOO_BIG)
      .map(({ oid, additions }) => [oid, additions]),
  );
  const reviews = new Map(
    reviewedIn
      .parse(reviewed)
      .data.viewer.contributionsCollection.pullRequestReviewContributions.nodes.map(
        ({ pullRequest }) => pullRequest,
      )
      .filter(({ author, repository }) => author?.login !== login && !repository.isPrivate)
      .filter(({ additions }) => additions <= TOO_BIG)
      .map((one) => [one.id, one.additions]),
  );
  const total = (counts: Map<string, number>) => [...counts.values()].reduce((a, b) => a + b, 0);
  return { shipped: total(commits), reviewed: total(reviews) };
}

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
  const headers = { authorization: `Bearer ${token}`, "user-agent": "vibewrapped" };
  const signal = AbortSignal.timeout(PATIENCE_MS);
  try {
    const { id, login, contributionsCollection } = answer.parse(
      await graphql(
        `{viewer{id login contributionsCollection(${RANGE}){contributionCalendar{totalContributions weeks{contributionDays{date contributionCount}}}}}}`,
        headers,
        signal,
      ),
    ).data.viewer;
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
    // The calendar is worth having even when the rest is too slow.
    const [commits, lines] = await Promise.all([
      publicCommits(login, headers, signal).catch(noCommits),
      publicLines({ id, login }, headers, signal).catch(() => null),
    ]);
    return {
      login,
      github: {
        contributions: totalContributions,
        streak: run && { days: run.days, first: dateOf(run.first), last: dateOf(run.last) },
        daysOff: days.length - active.length,
        features: commits.features,
        fixes: commits.fixes,
        lines,
      },
    };
  } catch {
    return null;
  }
}
