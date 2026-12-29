/** Measures the panel in src/lib/legends.ts again. Usage: GH_TOKEN=… bun scripts/legends.ts */
import { LEGENDS, LEGENDS_FROM, LEGENDS_TO, TOO_BIG } from "../src/lib/legends.ts";
import { reposOf, sizedCommitsIn } from "./github.ts";

const from = `${LEGENDS_FROM}T00:00:00Z`;
const to = `${LEGENDS_TO}T23:59:59Z`;

for (const { login } of LEGENDS) {
  const { id, repos } = await reposOf(login, from, to);
  // The same commit can sit in a repository and its fork.
  const commits = new Map<string, number>();
  for (const repo of repos)
    for (const one of await sizedCommitsIn({ ...repo, author: id, from, to }))
      commits.set(one.oid, one.additions);
  const lines = [...commits.values()].filter((one) => one <= TOO_BIG).reduce((a, b) => a + b, 0);
  console.log(login, { lines, commits: commits.size });
}
