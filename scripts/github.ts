import { z } from "zod";

/** Asks GitHub's GraphQL API. Needs GH_TOKEN. */
export async function ask<T>(query: string, shape: z.ZodType<T>, tries = 6): Promise<T> {
  const response = await fetch("https://api.github.com/graphql", {
    method: "POST",
    headers: { authorization: `Bearer ${process.env.GH_TOKEN}` },
    body: JSON.stringify({ query }),
  });
  // GitHub sometimes gives up on a long history and answers with an HTML error page.
  if (response.status >= 500 && tries > 1) {
    await Bun.sleep(3000);
    return ask(query, shape, tries - 1);
  }
  return z.object({ data: shape }).parse(await response.json()).data;
}

const person = z.object({
  user: z.object({
    id: z.string(),
    contributionsCollection: z.object({
      commitContributionsByRepository: z.array(
        z.object({
          repository: z.object({ owner: z.object({ login: z.string() }), name: z.string() }),
        }),
      ),
    }),
  }),
});

/** Someone's account ID, and the 40 public repositories they committed to most. */
export async function reposOf(login: string, from: string, to: string) {
  const { user } = await ask(
    `{user(login:"${login}"){id contributionsCollection(from:"${from}",to:"${to}"){commitContributionsByRepository(maxRepositories:40){repository{owner{login} name}}}}}`,
    person,
  );
  return {
    id: user.id,
    repos: user.contributionsCollection.commitContributionsByRepository.map(({ repository }) => ({
      owner: repository.owner.login,
      name: repository.name,
    })),
  };
}

const page = <T extends z.ZodRawShape>(commit: T) =>
  z.object({
    repository: z.object({
      defaultBranchRef: z.object({
        target: z.object({
          history: z.object({
            pageInfo: z.object({ hasNextPage: z.boolean(), endCursor: z.string().nullable() }),
            nodes: z.array(
              z.object({
                oid: z.string(),
                parents: z.object({ totalCount: z.number() }),
                ...commit,
              }),
            ),
          }),
        }),
      }),
    }),
  });
const plain = page({});
const sized = page({ additions: z.number() });

interface Range {
  owner: string;
  name: string;
  author: string;
  from: string;
  to: string;
}

async function history<T>(
  { owner, name, author, from, to }: Range,
  fields: string,
  read: (query: string) => Promise<{
    repository: {
      defaultBranchRef: {
        target: {
          history: {
            pageInfo: { hasNextPage: boolean; endCursor: string | null };
            nodes: (T & { parents: { totalCount: number } })[];
          };
        };
      };
    };
  }>,
): Promise<T[]> {
  const found: T[] = [];
  let after: string | null = null;
  do {
    const answer = await read(
      `{repository(owner:"${owner}",name:"${name}"){defaultBranchRef{target{... on Commit{history(first:100,after:${JSON.stringify(after)},author:{id:"${author}"},since:"${from}",until:"${to}"){pageInfo{hasNextPage endCursor} nodes{oid ${fields} parents{totalCount}}}}}}}}`,
    );
    const { nodes, pageInfo } = answer.repository.defaultBranchRef.target.history;
    found.push(...nodes.filter(({ parents }) => parents.totalCount < 2));
    after = pageInfo.hasNextPage ? pageInfo.endCursor : null;
  } while (after);
  return found;
}

/** Commits by one person on a default branch, without merges. */
export const commitsIn = (range: Range) => history(range, "", (query) => ask(query, plain));
/** The same, with GitHub's count of added lines. Slow on a long history. */
export const sizedCommitsIn = (range: Range) =>
  history(range, "additions", (query) => ask(query, sized));
