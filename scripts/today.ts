/**
 * Measures how much well-known engineers are committing this year, for src/lib/today.ts.
 * Usage: GH_TOKEN=… bun scripts/today.ts <folder for clones> [login…]
 *
 * GitHub says which commits are theirs. Git says how many lines each one added, and to
 * which kinds of file. Nothing from a repository is checked out or run.
 */
import { join } from "node:path";
import { $ } from "bun";
import { languageOf } from "../src/lib/languages.ts";
import { TOO_BIG } from "../src/lib/legends.ts";
import { TODAY, TODAY_FROM, TODAY_TO } from "../src/lib/today.ts";
import { commitsIn, reposOf } from "./github.ts";

const [folder, ...only] = process.argv.slice(2);
if (!folder) throw new Error("Say which folder to clone into.");
const from = `${TODAY_FROM}T00:00:00Z`;
const to = `${TODAY_TO}T23:59:59Z`;

const clones = new Map<string, Promise<string>>();
async function clone(owner: string, name: string): Promise<string> {
  const path = join(folder as string, `${owner}__${name}.git`);
  if (await Bun.file(join(path, "measured")).exists()) return path;
  const url = `https://github.com/${owner}/${name}.git`;
  const bare = ["clone", "-q", "--bare", "--single-branch", "--no-tags"];
  await $`rm -rf ${path}`;
  try {
    await $`git ${bare} --shallow-since=${TODAY_FROM} ${url} ${path}`.quiet();
    // The oldest commits need their parents too, or git counts every line as new.
    await $`git -C ${path} fetch -q --deepen=1`.quiet();
  } catch {
    // Git can't cut some histories short, so take all of it.
    await $`rm -rf ${path}`;
    await $`git ${bare} ${url} ${path}`.quiet();
  }
  await Bun.write(join(path, "measured"), "");
  return path;
}

interface Change {
  lines: number;
  languages: Map<string, number>;
}

/** Two people can share a clone, so only one of them fills it in. */
const filled = new Map<string, Promise<unknown>>();
async function complete(path: string, oids: string[]) {
  const found =
    await $`git -C ${path} cat-file --batch-check < ${new Response(oids.join("\n"))}`.text();
  if (!found.includes(" missing")) return;
  // Cutting history off at a date also drops newer commits behind one with an older date.
  const full = filled.get(path) ?? $`git -C ${path} fetch -q --unshallow`.quiet();
  filled.set(path, full);
  await full;
}

async function changesIn(path: string, oids: string[]): Promise<Map<string, Change>> {
  await complete(path, oids);
  const log =
    await $`git -C ${path} log --no-walk --stdin --no-ext-diff --no-textconv --numstat --format=commit:%H < ${new Response(oids.join("\n"))}`.text();
  const changes = new Map<string, Change>();
  let now: Change = { lines: 0, languages: new Map() };
  for (const line of log.split("\n")) {
    if (line.startsWith("commit:")) {
      now = { lines: 0, languages: new Map() };
      changes.set(line.slice(7), now);
      continue;
    }
    const [added, , file] = line.split("\t");
    // A binary file has "-" instead of a count.
    if (!file || !added || added === "-") continue;
    now.lines += Number(added);
    // A renamed file reads as `{old => new}`, and a quoted one ends in a quote.
    const language = languageOf(file.replace(/[}"]+$/, ""));
    if (language) now.languages.set(language, (now.languages.get(language) ?? 0) + Number(added));
  }
  return changes;
}

async function measure(login: string) {
  const { id, repos } = await reposOf(login, from, to);
  // The same commit can sit in a repository and its fork.
  const all = new Map<string, Change>();
  const missed: string[] = [];
  for (const { owner, name } of repos) {
    const key = `${owner}/${name}`;
    try {
      const oids = (await commitsIn({ owner, name, author: id, from, to }))
        .map(({ oid }) => oid)
        .filter((oid) => !all.has(oid));
      if (oids.length === 0) continue;
      const path = clones.get(key) ?? clone(owner, name);
      clones.set(key, path);
      const found = await changesIn(await path, oids);
      if (found.size !== oids.length) missed.push(`${key}: ${oids.length - found.size} commits`);
      for (const [oid, change] of found) all.set(oid, change);
    } catch (error) {
      missed.push(`${key}: ${error instanceof Error ? error.message.slice(0, 120) : "failed"}`);
    }
  }
  const kept = [...all.values()].filter(({ lines }) => lines <= TOO_BIG);
  const languages = new Map<string, number>();
  for (const change of kept)
    for (const [language, lines] of change.languages)
      languages.set(language, (languages.get(language) ?? 0) + lines);
  return {
    login,
    lines: kept.reduce((sum, { lines }) => sum + lines, 0),
    commits: all.size,
    tooBig: all.size - kept.length,
    languages: [...languages].toSorted((a, b) => b[1] - a[1]).slice(0, 5),
    missed,
  };
}

const queue = only.length > 0 ? only : TODAY.map(({ login }) => login);
await Promise.all(
  Array.from({ length: 4 }, async () => {
    for (let login = queue.shift(); login; login = queue.shift())
      console.log(JSON.stringify(await measure(login)));
  }),
);
