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

/** Keep command positions while hiding examples in quotes and here-documents. */
export const shellSyntax = (command: string) =>
  command
    .replace(
      /<<-?\s*(["']?)(\w+)\1[^\n]*\n[\s\S]*?\n\s*\2(?=\s|\)|$)/g,
      (doc) => `<<${blank(doc.slice(2))}`,
    )
    .replace(/'[^']*'|"(?:\\[\s\S]|[^"\\])*"/g, blank);

/** Subject when given inline, or "other" for a successful commit whose message we can't see. */
export function commitsIn(command: string, printed = false): CommitKind[] {
  if (!/\b(?:commit|gt)\b/.test(command)) return [];
  const plain = shellSyntax(command);
  const calls =
    /(?:^|[;&|(]|\bthen|\bdo)\s*(?:[\w_]+=\S+\s+)*(?:git\s+(?:(?:-C|-c|--git-dir|--work-tree)\s+\S+\s+|--\S+\s+)*commit|gt\s+(?:create|c|modify|m))(?=\s|$|[;&|])([^\n;&|]*)/gm;
  return [...plain.matchAll(calls)].flatMap((found) => {
    const flags = found[1] ?? "";
    if (/\s--(?:amend|dry-run|fixup|help)\b/.test(flags)) return [];
    // Graphite modifies the existing commit by default.
    if (/\bgt\s+(?:modify|m)\b/.test(found[0]) && !/\s(?:--commit\b|-\w*c)/.test(flags)) return [];
    const end = found.index + found[0].length;
    const options = command.slice(end - flags.length, end);
    const message =
      /<<[^\n]*\n\s*([^\n]+)/.exec(options)?.[1] ??
      /\s(?:-[a-zA-Z]*m|--message)[\s=]*(["'])\s*([\s\S]*?)\1/.exec(options)?.[2] ??
      /\s(?:-[a-zA-Z]*m|--message)[\s=]+([^\s"']+)/.exec(options)?.[1];
    if (message && !message.startsWith("$")) return [commitKind(message.split("\n")[0] ?? "")];
    return printed || message || /\s(?:-\w*F|--file)\b/.test(flags) ? ["other" as const] : [];
  });
}
