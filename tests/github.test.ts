import { expect, test } from "bun:test";
import { githubYear } from "../src/lib/github.ts";

const viewer = (contributionsCollection: unknown) => ({
  data: { viewer: { id: "owner", login: "alice", contributionsCollection } },
});
const calendar = viewer({
  contributionCalendar: {
    totalContributions: 280,
    weeks: [
      {
        contributionDays: [
          { date: "2025-12-31", contributionCount: 9 },
          { date: "2026-01-01", contributionCount: 1 },
          { date: "2026-01-02", contributionCount: 2 },
          { date: "2026-01-03", contributionCount: 0 },
        ],
      },
    ],
  },
});
const repos = viewer({
  totalRepositoriesWithContributedCommits: 3,
  commitContributionsByRepository: ["one", "fork", "hidden"].map((id) => ({
    repository: { id, isPrivate: id === "hidden" },
  })),
});
const page = (nodes: unknown[], endCursor: string | null = null) => ({
  nodes,
  pageInfo: { hasNextPage: endCursor !== null, endCursor },
});
const work = (id: string, nodes: unknown[], after?: string) => ({
  id,
  isPrivate: false,
  defaultBranchRef: { target: { history: page(nodes, after) } },
});
const commit = (oid: string, additions: number, messageHeadline: string, parents = 1) => ({
  oid,
  additions,
  messageHeadline,
  parents: { totalCount: parents },
});
const pr = (id: string, login: string, isPrivate = false) => ({
  pullRequest: { id, additions: 5000, author: { login }, repository: { isPrivate } },
});

function read(reply: (query: string) => unknown) {
  return githubYear("fixture", async (_, init) => {
    const { query } = JSON.parse(String(init.body));
    const data = reply(query);
    return data ? Response.json(data) : new Response(null, { status: 503 });
  });
}

test("follows public histories and reviews, counting big commits, forks and repeated reviews once", async () => {
  const calls: string[] = [];
  const feature = commit("first", 32000, "feat: secret subject");
  const result = await read((query) => {
    calls.push(query);
    if (query.includes("contributionCalendar")) return calendar;
    if (query.includes("commitContributionsByRepository")) return repos;
    if (query.includes("pullRequestReviewContributions"))
      return viewer({
        pullRequestReviewContributions: query.includes('after:"review2"')
          ? page([pr("again", "bob"), pr("new", "bob")])
          : page([pr("again", "bob"), pr("private", "bob", true), pr("own", "alice")], "review2"),
      });
    return {
      data: {
        nodes: query.includes('after:"next"')
          ? [work("one", [commit("second", 7, "fix: typo")])]
          : [
              work("one", [feature, commit("merge", 50000, "Merge", 2)], "next"),
              work("fork", [feature, commit("third", 9, "chore: docs")]),
            ],
      },
    };
  });
  expect(calls.length).toBe(6);
  expect(calls.join()).not.toContain("hidden");
  expect(calls.find((q) => q.includes('after:"next"'))).toContain('nodes(ids:["one"])');
  expect(result).toMatchObject({
    login: "alice",
    github: {
      contributions: 280,
      daysOff: 1,
      streak: { days: 2, first: "2026-01-01", last: "2026-01-02" },
      features: 1,
      fixes: 1,
      other: 1,
      lines: { shipped: 32016, reviewed: 10000, partial: false, reviewsPartial: false },
    },
  });
  expect(JSON.stringify(result)).not.toMatch(/secret|fork|bob/);
});

test("keeps lower bounds and the calendar when later pages fail", async () => {
  const result = await read((query) => {
    if (query.includes("contributionCalendar")) return calendar;
    if (query.includes("commitContributionsByRepository")) return repos;
    if (query.includes('after:"next"')) return;
    if (query.includes("pullRequestReviewContributions"))
      return viewer({ pullRequestReviewContributions: page([pr("ok", "bob")], "next") });
    return { data: { nodes: [work("one", [commit("first", 17, "fix: login")], "next"), null] } };
  });
  expect(result?.github.lines).toEqual({
    shipped: 17,
    reviewed: 5000,
    partial: true,
    reviewsPartial: true,
  });
});

test("distinguishes unavailable data from a verified zero", async () => {
  const result = await read((query) => (query.includes("contributionCalendar") ? calendar : null));
  expect(result?.github.lines).toBeNull();
  const onlyReview = await read((query) => {
    if (query.includes("contributionCalendar")) return calendar;
    if (query.includes("pullRequestReviewContributions"))
      return viewer({ pullRequestReviewContributions: page([]) });
  });
  expect(onlyReview?.github.lines).toMatchObject({ shipped: null, reviewed: 0 });
  expect(await read(() => null)).toBeNull();
});
