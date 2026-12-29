/** What a commit did, judged by the first words of its message. The message goes no further. */
export type CommitKind = "features" | "fixes" | "other";
export type Commits = Record<CommitKind, number>;

export const noCommits = (): Commits => ({ features: 0, fixes: 0, other: 0 });

const FEATURE =
  /^(?:add|allow|bring|build|create|enable|feat|feature|give|implement|introduce|launch|let|make|offer|show|support|teach)(?:s|es|ed|ing)?$|^(?:building|built|creating|enabling|introducing|made|making|new)$/;
const FIX =
  /^(?:avoid|correct|debug|fix|handle|patch|prevent|repair|resolve|restore|revert|stop|unbreak)(?:s|es|d|ed|ing|ped)?$|^(?:bug|bugfix|hotfix|handling|resolving|restoring|stopping)$/;
const CHORE = /^(?:build|chore|ci|docs?|perf|refactor|release|style|test|tests)$/;

export function commitKind(subject: string): CommitKind {
  const plain = subject.trim().toLowerCase();
  // "fix(api)!: …" names its kind. "api: fix …" only says where.
  const label = /^([\w./-]+)(?:\([^)]*\))?!?:\s*(.*)$/.exec(plain);
  const [, tag = "", rest = ""] = label ?? [];
  if (CHORE.test(tag)) return "other";
  const words = label && !FEATURE.test(tag) && !FIX.test(tag) ? rest : plain;
  const first = /[a-z]+/.exec(words)?.[0] ?? "";
  if (FIX.test(first)) return "fixes";
  if (FEATURE.test(first)) return "features";
  return /\b(?:bugs?|fix(?:es|ed)?)\b/.test(words) ? "fixes" : "other";
}

/** Blanks text out without moving anything after it. */
const blank = (text: string) => "_".repeat(text.length);

/** The kinds of the commits a shell command makes. A message kept in a file isn't counted. */
export function commitsIn(command: string): CommitKind[] {
  if (!command.includes("commit")) return [];
  // Quoted text can mention a commit without making one.
  const plain = command
    .replace(
      /<<-?\s*(["']?)(\w+)\1[^\n]*\n[\s\S]*?\n\s*\2(?=\s|\)|$)/g,
      (doc) => `<<${blank(doc.slice(2))}`,
    )
    .replace(/'[^']*'|"(?:\\[\s\S]|[^"\\])*"/g, blank);
  return [...plain.matchAll(/\bgit\b[^\n;&|]*?\scommit\b[^\n;&|]*/g)].flatMap((found) => {
    const call = command.slice(found.index, found.index + found[0].length);
    const options = call.slice(call.search(/\scommit\b/));
    if (/\s--(?:amend|dry-run|fixup)\b/.test(found[0])) return [];
    const message =
      /<<[^\n]*\n\s*([^\n]+)/.exec(options)?.[1] ??
      /\s(?:-[a-zA-Z]*m|--message)[\s=]*(["'])\s*([\s\S]*?)\1/.exec(options)?.[2];
    // A message held in a variable could say anything.
    return message && !message.startsWith("$") ? [commitKind(message)] : [];
  });
}
