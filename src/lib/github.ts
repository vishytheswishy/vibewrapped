import { z } from "zod";
import { commitKind, noCommits } from "./commits.ts";
import { dateOf, dayNumberOf, longestRunOf } from "./days.ts";
import { YEAR } from "./site.ts";

/** Counts for one verified GitHub login. No access keys or repository details are kept. */
export interface GitHubYear {
  /** Includes private contributions when GitHub makes their count visible. */
  contributions: number;
  streak: { days: number; first: string; last: string } | null;
  daysOff: number;
  /** Non-merge commits on public default branches, classified by subject. */
  features: number;
  fixes: number;
  other?: number;
  asOf?: string;
  /** Null means unavailable. A partial count is a lower bound, never a complete year. */
  lines: {
    shipped: number | null;
    reviewed: number | null;
    partial?: boolean;
    reviewsPartial?: boolean;
  } | null;
}

const FROM = `${YEAR}-01-01T00:00:00Z`;
const TO = `${YEAR}-12-31T23:59:59Z`;
const RANGE = `from:"${FROM}",to:"${TO}"`;
const PATIENCE_MS = 8_000;
const PAGE_SIZE = 100;
const MOST_PAGES = 25;

const collection = <T extends z.ZodRawShape>(fields: T) =>
  z.object({
    data: z.object({
      viewer: z.object({
        id: z.string(),
        login: z.string(),
        contributionsCollection: z.object(fields),
      }),
    }),
  });
const calendar = collection({
  contributionCalendar: z.object({
    totalContributions: z.int(),
    weeks: z.array(
      z.object({
        contributionDays: z.array(z.object({ date: z.iso.date(), contributionCount: z.int() })),
      }),
    ),
  }),
});
const repos = collection({
  totalRepositoriesWithContributedCommits: z.int(),
  commitContributionsByRepository: z.array(
    z.object({
      repository: z.object({ id: z.string(), isPrivate: z.boolean() }),
    }),
  ),
});
const pageInfo = z.object({ hasNextPage: z.boolean(), endCursor: z.string().nullable() });
const history = z.object({
  pageInfo,
  nodes: z.array(
    z.object({
      oid: z.string(),
      additions: z.int(),
      messageHeadline: z.string(),
      parents: z.object({ totalCount: z.int() }),
    }),
  ),
});
const pages = z.object({
  data: z.object({
    nodes: z.array(
      z
        .object({
          id: z.string(),
          isPrivate: z.boolean(),
          defaultBranchRef: z.object({ target: z.object({ history }) }).nullable(),
        })
        .nullable(),
    ),
  }),
});
const reviews = collection({
  pullRequestReviewContributions: z.object({
    pageInfo,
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
});

type Ask = (query: string) => Promise<unknown>;
const viewer = (fields: string) =>
  `{viewer{id login contributionsCollection(${RANGE}){${fields}}}}`;
const paging = "pageInfo{hasNextPage endCursor}";

/** Fetch public histories only. A fork can contain a commit we've already counted. */
async function publicWork(ask: Ask) {
  const { id, contributionsCollection } = repos.parse(
    await ask(
      viewer(
        "totalRepositoriesWithContributedCommits commitContributionsByRepository(maxRepositories:100){repository{id isPrivate}}",
      ),
    ),
  ).data.viewer;
  const { commitContributionsByRepository: list, totalRepositoriesWithContributedCommits } =
    contributionsCollection;
  let partial = list.length < totalRepositoriesWithContributedCommits;
  const ids = list
    .filter(({ repository }) => !repository.isPrivate)
    .map(({ repository }) => repository.id);
  const queue: { ids: string[]; after: string | null }[] = [];
  for (let i = 0; i < ids.length; i += 8) queue.push({ ids: ids.slice(i, i + 8), after: null });
  const seen = new Set<string>();
  const kinds = noCommits();
  let shipped = 0;
  let fetched = 0;
  // Read a few histories concurrently so slow repositories don't block every other one.
  async function readBatch(batch: (typeof queue)[number]) {
    const args = `first:${PAGE_SIZE},after:${JSON.stringify(batch.after)},since:"${FROM}",until:"${TO}",author:{id:${JSON.stringify(id)}}`;
    const query = `{nodes(ids:${JSON.stringify(batch.ids)}){...on Repository{id isPrivate defaultBranchRef{target{...on Commit{history(${args}){${paging} nodes{oid additions messageHeadline parents{totalCount}}}}}}}}}`;
    const result = await ask(query)
      .then((value) => pages.safeParse(value).data)
      .catch(() => undefined);
    if (!result) {
      partial = true;
      return;
    }
    if (result.data.nodes.length !== batch.ids.length) partial = true;
    for (const repo of result.data.nodes) {
      if (!repo?.defaultBranchRef || repo.isPrivate) {
        partial = true;
        continue;
      }
      fetched++;
      const { nodes, pageInfo } = repo.defaultBranchRef.target.history;
      for (const { oid, additions, messageHeadline, parents } of nodes) {
        if (parents.totalCount > 1 || seen.has(oid)) continue;
        seen.add(oid);
        shipped += additions;
        kinds[commitKind(messageHeadline)]++;
      }
      if (pageInfo.hasNextPage) {
        if (!pageInfo.endCursor || pageInfo.endCursor === batch.after) partial = true;
        else queue.push({ ids: [repo.id], after: pageInfo.endCursor });
      }
    }
  }
  let remaining = MOST_PAGES;
  while (remaining && queue.length) {
    const batches = queue.splice(0, Math.min(3, remaining));
    remaining -= batches.length;
    await Promise.all(batches.map(readBatch));
  }
  if (ids.length && !fetched) return null;
  return { ...kinds, shipped, partial: partial || queue.length > 0 };
}

/** A second review of a PR doesn't turn it into two PRs. */
async function publicReviews(ask: Ask) {
  const seen = new Set<string>();
  let reviewed = 0;
  let after: string | null = null;
  for (let n = 0; n < MOST_PAGES; n++) {
    const query = viewer(
      `pullRequestReviewContributions(first:${PAGE_SIZE},after:${JSON.stringify(after)}){${paging} nodes{pullRequest{id additions author{login} repository{isPrivate}}}}`,
    );
    const result = await ask(query)
      .then((value) => reviews.safeParse(value).data)
      .catch(() => undefined);
    if (!result) return n ? { reviewed, reviewsPartial: true } : null;
    const { login, contributionsCollection } = result.data.viewer;
    const { nodes, pageInfo } = contributionsCollection.pullRequestReviewContributions;
    for (const { pullRequest: pr } of nodes) {
      if (pr.author?.login === login || pr.repository.isPrivate || seen.has(pr.id)) continue;
      seen.add(pr.id);
      reviewed += pr.additions;
    }
    if (!pageInfo.hasNextPage) return { reviewed, reviewsPartial: false };
    if (!pageInfo.endCursor || pageInfo.endCursor === after) break;
    after = pageInfo.endCursor;
  }
  return { reviewed, reviewsPartial: true };
}

export async function githubYear(
  token: string,
  request: (url: string, init: RequestInit) => Promise<Response> = fetch,
): Promise<{ login: string; github: GitHubYear } | null> {
  const signal = AbortSignal.timeout(PATIENCE_MS);
  const ask: Ask = async (query) => {
    signal.throwIfAborted();
    const response = await request("https://api.github.com/graphql", {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "user-agent": "vibewrapped" },
      body: JSON.stringify({ query }),
      signal,
    });
    if (!response.ok) throw new Error("GitHub could not read this page.");
    return response.json();
  };
  // Unavailable line or review stats must never wipe out the contribution calendar.
  const [answer, work, review] = await Promise.all([
    ask(
      viewer(
        "contributionCalendar{totalContributions weeks{contributionDays{date contributionCount}}}",
      ),
    )
      .then((value) => calendar.parse(value).data.viewer)
      .catch(() => null),
    publicWork(ask).catch(() => null),
    publicReviews(ask).catch(() => null),
  ]);
  if (!answer) return null;
  const { login, contributionsCollection } = answer;
  const { totalContributions, weeks } = contributionsCollection.contributionCalendar;
  const today = new Date().toISOString().slice(0, 10);
  const days = weeks
    .flatMap((week) => week.contributionDays)
    .filter(({ date }) => date.startsWith(`${YEAR}-`) && date <= today);
  const active = days
    .filter((day) => day.contributionCount > 0)
    .map((day) => dayNumberOf(day.date));
  const run = longestRunOf(active);
  return {
    login,
    github: {
      contributions: totalContributions,
      streak: run && { days: run.days, first: dateOf(run.first), last: dateOf(run.last) },
      daysOff: days.length - active.length,
      asOf: today,
      features: work?.features ?? 0,
      fixes: work?.fixes ?? 0,
      other: work?.other,
      lines:
        work || review
          ? {
              shipped: work?.shipped ?? null,
              reviewed: review?.reviewed ?? null,
              partial: work?.partial,
              reviewsPartial: review?.reviewsPartial,
            }
          : null,
    },
  };
}
