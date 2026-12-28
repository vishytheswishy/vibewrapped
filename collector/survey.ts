import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils.js";
import { type Language, languageOf } from "../src/lib/languages.ts";
import { TOO_BIG } from "../src/lib/legends.ts";
import { modelFor, type Tool, toolFor } from "../src/lib/names.ts";
import { type Spoken, type Swear, vocabulary } from "../src/lib/vocabulary.ts";
import type { SessionSample, Source } from "../src/lib/wire.ts";

/** A pause longer than this ends a stretch of active time. */
export const GAP_SECONDS = 5 * 60;

export interface Tokens {
  input: number;
  cacheWrite: number;
  cacheRead: number;
  output: number;
}

export interface Options {
  year: number;
  exclude: string[];
}

const pad = (n: number) => String(n).padStart(2, "0");

/** The calendar day on this computer's clock. */
export function localDay(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

const hashes = new Map<string, string>();
/** Browsers only hash asynchronously, so this uses a library and remembers each answer. */
export function hashId(text: string): string {
  const known = hashes.get(text);
  if (known) return known;
  const made = bytesToHex(sha256(utf8ToBytes(text))).slice(0, 32);
  hashes.set(text, made);
  return made;
}

export function isExcluded(cwd: string | undefined, exclude: string[]): boolean {
  return (
    cwd !== undefined &&
    exclude.some((dir) => cwd === dir || cwd.startsWith(`${dir}/`) || cwd.startsWith(`${dir}\\`))
  );
}

/** Joins moments into stretches, splitting wherever the gap is too long. */
export function stretches(seconds: number[]): [number, number][] {
  const sorted = seconds.toSorted((a, b) => a - b);
  const out: [number, number][] = [];
  for (const s of sorted) {
    const last = out.at(-1);
    if (last && s - last[1] <= GAP_SECONDS) last[1] = s;
    else out.push([s, s]);
  }
  return out.filter(([from, to]) => to > from);
}

/** Text the harness wraps around a prompt isn't something the person typed. */
const spoken = (text: string) => text.replace(/<([\w-]+)[^>]*>[\s\S]*?<\/\1>/g, " ").trim();

function isShouting(text: string): boolean {
  if (text.length > 600) return false;
  const words = text.match(/\b[A-Za-z']{2,}\b/g) ?? [];
  const loud = words.filter((word) => word === word.toUpperCase());
  return loud.length >= 4 && loud.length / words.length > 0.6;
}

/** Lines in a new text that weren't in the old one. */
export function linesAdded(before: string, after: string): number {
  const had = new Map<string, number>();
  for (const line of before.split("\n")) had.set(line, (had.get(line) ?? 0) + 1);
  let added = 0;
  for (const line of after.replace(/\n$/, "").split("\n")) {
    const left = had.get(line) ?? 0;
    if (left > 0) had.set(line, left - 1);
    else added += 1;
  }
  return added;
}

/** Lines a patch adds, leaving out its file headers. */
export const plusLines = (patch: string) => patch.match(/^\+(?!\+\+ )/gm)?.length ?? 0;

/** Text inside quotes or a heredoc is a message or a search, not a command that runs. */
const runnable = (command: string) =>
  command
    .replace(/<<-?\s*(["']?)(\w+)\1([^\n]*)\n[\s\S]*?\n\s*\2(?=\s|$)/g, "$3")
    .replace(/'[^']*'|"(?:\\[\s\S]|[^"\\])*"/g, "_");

/** Only git's own options may sit before the word. An amended commit is still the same commit. */
export const isCommit = (command: string) =>
  /\bgit(?:\s+-[cC]\s+\S+|\s+--?[\w-]+(?:=\S+)?)*\s+commit\b(?![^\n;&|]*--(?:amend|dry-run))/.test(
    runnable(command),
  );

/**
 * T3 Code and Claude Code pass on messages from other agents, and notices about pull
 * requests and finished tasks, as if the person had sent them. Nobody typed these.
 */
const PASSED_ON =
  /^\s*(?:\[T3 Code: |<cross-session-message |Act as the [\w-]+ sub-agent for this task\.|Update on pull request #\d+ \(http|Pull request #\d+ \(http|Delegated task node:|Background command completed \(exit |Note: the T3 server restarted|T3 Code stopped watching pull request #|Continue where you left off\. Your last turn )/;

/** What one session adds up to. Text goes in; only counts come out. */
export class Session {
  readonly #moments: number[] = [];
  readonly #prompts: number[] = [];
  readonly #usage = new Map<string, Tokens & { day: string; model: string }>();
  readonly #tools = new Map<Tool, number>();
  readonly #written = { lines: 0, commits: 0 };
  readonly #languages = new Map<Language, number>();
  readonly #spoken: Spoken = { words: {}, swears: {} };
  #orders = 0;
  readonly #habits = { please: 0, thanks: 0, shouting: 0, interruptions: 0, planned: 0 };

  constructor(
    readonly source: Source,
    readonly id: string,
    readonly kind: SessionSample["kind"],
    readonly survey: Survey,
  ) {}

  touch(ms: number): void {
    const s = Math.floor(ms / 1000);
    if (this.#moments.at(-1) !== s) this.#moments.push(s);
  }

  prompt(ms: number, text: string, planned: boolean): void {
    this.touch(ms);
    if (PASSED_ON.test(text)) {
      this.#orders += 1;
      return;
    }
    this.#prompts.push(Math.floor(ms / 1000));
    const said = spoken(text);
    if (/\bplease\b|\bpls\b/i.test(said)) this.#habits.please += 1;
    if (/\bthanks\b|\bthank you\b|\bthx\b/i.test(said)) this.#habits.thanks += 1;
    if (isShouting(said)) this.#habits.shouting += 1;
    if (planned) this.#habits.planned += 1;
    this.survey.hear(said);
    const { words, swears } = vocabulary(said);
    for (const [word, times] of Object.entries(words))
      this.#spoken.words[word] = (this.#spoken.words[word] ?? 0) + times;
    for (const [swear, times] of Object.entries(swears) as [Swear, number][])
      this.#spoken.swears[swear] = (this.#spoken.swears[swear] ?? 0) + times;
  }

  interrupt(): void {
    this.#habits.interruptions += 1;
  }

  tool(name: string): void {
    const tool = toolFor(name);
    this.#tools.set(tool, (this.#tools.get(tool) ?? 0) + 1);
  }

  /** The path picks a language from its ending, and goes no further. */
  wrote(lines: number, path: string): void {
    if (lines === 0 || lines > TOO_BIG) return;
    this.#written.lines += lines;
    const language = languageOf(path);
    if (language) this.#languages.set(language, (this.#languages.get(language) ?? 0) + lines);
  }

  committed(): void {
    this.#written.commits += 1;
  }

  spend(ms: number, rawModel: string, tokens: Tokens): void {
    const day = localDay(ms);
    const model = modelFor(rawModel);
    const key = `${day} ${model}`;
    const row = this.#usage.get(key) ?? {
      day,
      model,
      input: 0,
      cacheWrite: 0,
      cacheRead: 0,
      output: 0,
    };
    row.input += tokens.input;
    row.cacheWrite += tokens.cacheWrite;
    row.cacheRead += tokens.cacheRead;
    row.output += tokens.output;
    this.#usage.set(key, row);
  }

  finish(): SessionSample | undefined {
    if (this.#moments.length === 0) return undefined;
    if (this.#usage.size === 0 && this.#prompts.length === 0) return undefined;
    // A session that only ever heard from other agents is one of their helpers.
    const sent = this.kind === "session" && this.#prompts.length === 0 && this.#orders > 0;
    const kind = sent ? "subagent" : this.kind;
    const person = kind === "session";
    return {
      source: this.source,
      id: this.id,
      kind,
      start: this.#moments.reduce((a, b) => Math.min(a, b)),
      end: this.#moments.reduce((a, b) => Math.max(a, b)),
      active: stretches(this.#moments),
      prompts: person ? this.#prompts.toSorted((a, b) => a - b) : [],
      usage: [...this.#usage.values()].toSorted((a, b) =>
        `${a.day}${a.model}`.localeCompare(`${b.day}${b.model}`),
      ),
      tools: Object.fromEntries(this.#tools),
      written: { ...this.#written, languages: Object.fromEntries(this.#languages) },
      habits: { ...this.#habits },
      spoken: person ? this.#spoken : { words: {}, swears: {} },
    };
  }
}

/** Everything found on this computer for one year. */
export class Survey {
  readonly #sessions = new Map<string, Session>();
  readonly #phrases = new Map<string, number>();
  filesRead = 0;
  linesSkipped = 0;

  constructor(readonly options: Options) {}

  inYear(ms: number): boolean {
    return new Date(ms).getFullYear() === this.options.year;
  }

  session(source: Source, id: string, kind: SessionSample["kind"]): Session {
    const key = `${source} ${id}`;
    const found = this.#sessions.get(key);
    if (found) return found;
    const made = new Session(source, id, kind, this);
    this.#sessions.set(key, made);
    return made;
  }

  hear(said: string): void {
    const phrase = said.toLowerCase().replace(/\s+/g, " ");
    if (phrase.length < 2 || phrase.length > 60 || phrase.startsWith("/")) return;
    this.#phrases.set(phrase, (this.#phrases.get(phrase) ?? 0) + 1);
  }

  /** Shown on the page and never put in an upload. */
  favoritePhrase(): { phrase: string; times: number } | undefined {
    const top = [...this.#phrases].toSorted((a, b) => b[1] - a[1])[0];
    return top && top[1] >= 3 ? { phrase: top[0], times: top[1] } : undefined;
  }

  finish(): SessionSample[] {
    return [...this.#sessions.values()]
      .map((session) => session.finish())
      .filter((sample) => sample !== undefined)
      .toSorted((a, b) => a.start - b.start || a.id.localeCompare(b.id));
  }
}
