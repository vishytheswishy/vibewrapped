import { type CommitKind, commitKind, commitsIn, shellSyntax } from "./commits.ts";
import { languageOf } from "./languages.ts";

const TEMPORARY = /^(?:\/private)?\/(?:tmp|var)\/|^\$|\/scratch/;

/** Code written literally by cat or tee, for shells with no recorded diff. */
export function writtenBy(command: string): { path: string; lines: number }[] {
  if (!command.includes("<<") || /\bcd\s+["']?(?:\/private)?\/tmp\b/.test(command)) return [];
  const rows = command.split(/\r?\n/);
  const files = [];
  for (let i = 0; i < rows.length; i++) {
    const line = rows[i] ?? "";
    const start = /(?:^|[;&|])\s*(cat|tee)\s+(.+)$/.exec(line);
    if (!start) continue;
    const args = start[2] ?? "";
    const marker = /<<(-?)[ \t]*(["']?)(\w+)\2(?=\s|>|$)/.exec(args);
    if (!marker) continue;
    const path = (
      start[1] === "tee"
        ? /^\s*(?:-a\s+)?["']?([^\s"'<>|;&]+)/.exec(args.replace(marker[0], ""))
        : />{1,2}\s*["']?([^\s"'<>|;&]+)/.exec(args)
    )?.[1];
    const first = ++i;
    while (i < rows.length) {
      const row = rows[i] ?? "";
      if ((marker[1] ? row.replace(/^\t+/, "") : row) === marker[3]) break;
      i++;
    }
    if (i < rows.length && path && languageOf(path) && !TEMPORARY.test(path) && i > first)
      files.push({ path, lines: i - first });
  }
  return files;
}

/** Git moving work around changes files too, but nobody wrote those lines just then. */
export const movesWork = (command: string): boolean =>
  /\b(?:git|gt)\b/.test(command) &&
  /(?:^|[;&|(])\s*(?:\w+=\S+\s+)*(?:git\s+(?:(?:-C|-c|--git-dir|--work-tree)\s+\S+\s+|--\S+\s+)*(?:am|apply|checkout|cherry-pick|clone|merge|pull|rebase|reset|restore|revert|stash|switch|worktree)|gt\s+(?:checkout|co|sync|restack|rebase|move|undo))\b/m.test(
    shellSyntax(command),
  );

/** A new commit as printed by git. An amend or a cherry-pick carries the original date. */
const PRINTED =
  /^\[(?:detached HEAD|\S+)(?: \(root-commit\))? ([0-9a-f]{7,64})\] (.+)\n(?: Author:.*\n)? \d+ files? changed/gm;

export function commitsMade(command: string, output: string, seen: Set<string>): CommitKind[] {
  if (!/\b(?:commit|gt)\b/.test(command)) return [];
  const printed = [...output.replaceAll("\r\n", "\n").matchAll(PRINTED)];
  const asked = commitsIn(command, printed.length > 0);
  if (!asked.length) return [];
  if (
    !printed.length &&
    /^(?:nothing to commit\b|no changes added to commit\b|Aborting commit\b)/m.test(output)
  )
    return [];
  // A quiet command may have no output. Never add both counts for one command.
  if (printed.length < asked.length) return asked;
  return printed.slice(0, asked.length).flatMap(([, sha = "", subject = ""]) => {
    if (seen.has(sha)) return [];
    seen.add(sha);
    return [commitKind(subject)];
  });
}
