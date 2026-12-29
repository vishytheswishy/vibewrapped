import { listed, masked, prose, SWEARS, type Swear } from "./vocabulary.ts";
import type { SessionSample, Source } from "./wire.ts";

/**
 * Stopwords stay in position so "ship it" stays intact. A phrase needs at
 * least one other word to qualify. Only entries in PHRASES can be saved.
 */
const STOP_WORDS = new Set(
  `
a about after again all already also always am an and another any anymore are aren't around as at away
actually anything everything just let's like literally make maybe mean need please quite really rest simply sounds think want why
back be because been before being below between both but by
came can can't come coming could couldn't
did didn't do does doesn't doing don't done down
each either else even ever every everyone exact extra
few first for from full
get gets getting give goes going gonna gone got gotta
had has hasn't have haven't having he hear hello her here here's him his hold how how's
i i'd i'll i'm i've if in inside into is isn't it it'll it's its itself
kind kinda know
last least left less let long lot lots
many may me might mind mine more most much must my myself
near next night no none nor not now
of off oh on once one ones only onto or other our out over own
part per point probably put
rather re right
said say says see seem seems she should shouldn't since so some someone something somehow sort soon still such
take takes tell than that that's the their them then there there's these they they're thing things this those though three through time times to together told too took totally towards tried trying turn two
under until up us used using
very via
wanna was wasn't way ways we we'll we're we've well went were what what's whatever when where where's whether which while who who's whole will with within without won't word words would wouldn't
yet you you'd you'll you're you've your yours yourself
`
    .trim()
    .split(/\s+/),
);
export const contentWord = (one: string) => !STOP_WORDS.has(one);

/** Words used by the phrase list but absent from the single-word list. */
const EXTRA = new Set(
  "ahead click decide double go happen happened hell job sense start thank worries write".split(
    " ",
  ),
);

/**
 * Fixed phrases we can count across devices. Position is the ID in a saved session, so
 * append to this list. Only the ID and counts travel, never an arbitrary run of words.
 */
export const PHRASES = [
  "full send",
  "ship it",
  "send it",
  "do it",
  "do it now",
  "let's do it",
  "let's go",
  "go ahead",
  "go for it",
  "keep going",
  "keep working",
  "keep it up",
  "just do it",
  "do the rest",
  "do them all",
  "make it happen",
  "make it work",
  "do it all",
  "fix it",
  "fix this",
  "fix that",
  "fix the bug",
  "fix the issue",
  "fix the problem",
  "fix all of it",
  "let's fix",
  "please fix",
  "please fix it",
  "try again",
  "try it again",
  "one more time",
  "start over",
  "start from scratch",
  "undo that",
  "undo it",
  "revert it",
  "still broken",
  "still doesn't work",
  "doesn't work",
  "didn't work",
  "not working",
  "why is it",
  "why does it",
  "why did you",
  "why is this",
  "what happened",
  "what went wrong",
  "what do you think",
  "what do we need",
  "what do you mean",
  "what's next",
  "what else",
  "help me understand",
  "explain it",
  "explain this",
  "show me",
  "show me how",
  "show me the code",
  "can you",
  "can we",
  "could you",
  "could we",
  "would you",
  "please help",
  "can you please",
  "can you help me",
  "can you show me",
  "how do i",
  "how do we",
  "how can i",
  "how can we",
  "is there",
  "is there a way",
  "is this",
  "do you think",
  "are you sure",
  "does that make sense",
  "i want",
  "i need",
  "i think",
  "i mean",
  "i like",
  "i don't like",
  "i don't know",
  "we want",
  "we need",
  "we should",
  "let's do",
  "let's make",
  "let's try",
  "let's use",
  "let's add",
  "let's build",
  "let's see",
  "let's start",
  "let's ship it",
  "let's keep going",
  "make it",
  "make it better",
  "make it faster",
  "make it simpler",
  "make it work on mobile",
  "keep it simple",
  "clean it up",
  "clean this up",
  "simplify it",
  "can we simplify",
  "looks good",
  "looks great",
  "sounds good",
  "that's good",
  "this is great",
  "much better",
  "thank you",
  "good job",
  "nice work",
  "yes please",
  "no thanks",
  "not quite",
  "not good",
  "what the fuck",
  "what the hell",
  "looks like shit",
  "looks like ass",
  "don't do that",
  "stop doing that",
  "no more",
  "do not stop",
  "do not stop until",
  "don't stop until",
  "test it",
  "run it",
  "run the tests",
  "run all the tests",
  "write tests",
  "add tests",
  "test this",
  "try it",
  "check it",
  "check again",
  "double check",
  "make sure",
  "make sure it works",
  "prove it",
  "look into it",
  "look at this",
  "review it",
  "review this",
  "review the code",
  "code review",
  "get this review ready",
  "ready to ship",
  "commit it",
  "commit and push",
  "push it",
  "merge it",
  "deploy it",
  "send the change",
  "one more thing",
  "quick question",
  "i'm confused",
  "can you check",
  "can you run",
  "can you fix",
  "can you make",
  "can you add",
  "can you explain",
  "can you review",
  "can we make",
  "can we add",
  "can we do",
  "can we get",
  "can we use",
  "want it",
  "this is wrong",
  "one click",
  "from scratch",
  "no worries",
  "just ship it",
  "just fix it",
  "let's test it",
  "go ahead and do it",
  "do whatever you want",
  "you decide",
  "do your best",
  "take your time",
] as const;

export const LONGEST_PHRASE = 5;
const swears = new Set<string>(SWEARS);
const word = (raw: string): string | undefined =>
  STOP_WORDS.has(raw) || EXTRA.has(raw) ? raw : listed(raw);

// Skip request frames as a unit. The sliding window still finds "ship it" inside
// "can you ship it", at its real position, without joining non-adjacent words.
const REQUEST =
  /(?:^| )(?:(?:can|could|do|did|may|might|should|will|would) (?:i|we|you)|(?:i|we) (?:like|mean|need|should|think|want))(?: |$)/;
const useful = (phrase: string, words: string[]) =>
  !REQUEST.test(phrase) && words.some(contentWord);

// Retired IDs stay readable in old uploads. Neither fresh counts nor stories use them.
const ids = new Map<string, number>(PHRASES.map((phrase, id) => [phrase, id]));
export const ACTIVE_PHRASES = new Set<string>(PHRASES.filter((p) => useful(p, p.split(" "))));

/** Words that leave a phrase hanging when they come last, and say nothing when they come first. */
const HANGS = new Set(
  `a about am an and any are as at be because but by can could did do does for from get gets had has have he her his how i i'd i'll i'm i've if in into is it's its just let let's like make may might more my no not of on one only or our over per re should so some than that the their then there these they this to too up us very was we we'll we're we've were what when where which while who will with would you you'll you're you've your`.split(
    " ",
  ),
);
const WEAK_START = new Set(
  `a an and are as at be but by for from had has have if in into is it its me of on or our some than that the their them then there these they to too up us was were which while will with you your`.split(
    " ",
  ),
);

/** The public list includes complete commands like "fix this" that end in stopwords. */
function stands(phrase: string, words = phrase.split(" ")): boolean {
  if (ids.has(phrase)) return ACTIVE_PHRASES.has(phrase);
  const [first = "", last = ""] = [words[0], words.at(-1)];
  return (
    !WEAK_START.has(first) && !HANGS.has(last) && new Set(words).size > 1 && useful(phrase, words)
  );
}

const TOKEN = /[\p{L}\p{N}][\p{L}\p{N}'-]*|[^\s\p{L}\p{N}]+/gu;
const LEADING = /^[\s"'“‘(]+/u;
const TRAILING = /[\s"'”’?!.,…)]*$/u;

export interface Hit {
  count: number;
  starts: number;
  whole: number;
}

export type Phrase = Hit & { phrase: string };
export const zero = (): Hit => ({ count: 0, starts: 0, whole: 0 });

/** Each n-gram gets one vote per prompt, even if repeated. Unlisted words are hard stops. */
export function hearPrompt(text: string, counts: Map<number, Hit>, local: Map<string, number>) {
  if (text.trimStart().startsWith("/")) return;
  const said = prose(text);
  const clean = said.replace(LEADING, "").replace(TRAILING, "");
  if (!clean) return;
  const tokens = [...clean.matchAll(TOKEN)].map(([token]) => token);
  const size = tokens.filter((token) => /^[\p{L}\p{N}]/u.test(token)).length;
  if (!size) return;
  const words = tokens.map(word);
  const found = new Set<string>();
  for (let at = 0; at < words.length; at++) {
    const run: string[] = [];
    for (let i = at; i < at + LONGEST_PHRASE; i++) {
      const next = words[i];
      if (!next) break;
      run.push(next);
      if (run.length < 2) continue;
      const phrase = run.join(" ");
      if (found.has(phrase)) continue;
      found.add(phrase);
      if (!stands(phrase, run)) continue;
      const id = ids.get(phrase);
      if (id !== undefined) {
        const hit = counts.get(id) ?? zero();
        hit.count++;
        if (at === 0) {
          hit.starts++;
          if (run.length === words.length) hit.whole++;
        }
        counts.set(id, hit);
      } else local.set(phrase, (local.get(phrase) ?? 0) + 1);
    }
  }
  return { size, question: said.includes("?") };
}

/** Distinctive expressions outrank sentence fragments. Hide shorter copies of the same habit. */
export function bestPhrases(phrases: Phrase[], most: number): Phrase[] {
  const score = (p: Phrase) => (p.count + p.whole) * (p.phrase.split(" ").length - 0.5);
  const ranked = phrases
    .filter((p) => p.count >= 3 && stands(p.phrase))
    .toSorted(
      (a, b) =>
        score(b) - score(a) ||
        b.whole - a.whole ||
        b.count - a.count ||
        a.phrase.localeCompare(b.phrase),
    );
  const kept: Phrase[] = [];
  const holds = (long: string, part: string) => ` ${long} `.includes(` ${part} `);
  for (const one of ranked) {
    if (kept.length === most) break;
    if (!kept.some((p) => holds(p.phrase, one.phrase) || holds(one.phrase, p.phrase)))
      kept.push(one);
  }
  return kept;
}

export function printed(phrase: string): string {
  return phrase
    .split(" ")
    .map((one) => {
      const swear = /^(fuck|shit|damn|bitch)(?:s|ed|er|ers|in|ing|y|ty|es)$/.exec(one)?.[1] ?? one;
      if (swears.has(swear)) return masked(swear as Swear);
      return one.replace(/^i\b/, "I");
    })
    .join(" ");
}

/** Older saves contain isolated words. They can't tell us what appeared together. */
export function patternsOf(sessions: SessionSample[]) {
  const totals = new Map<number, Hit>();
  let eligible = 0,
    short = 0,
    questions = 0,
    uncounted = 0;
  for (const { kind, prompts, patterns } of sessions) {
    if (kind !== "session") continue;
    if (!patterns) {
      uncounted += prompts.length;
      continue;
    }
    eligible += patterns.eligible;
    short += patterns.short;
    questions += patterns.questions;
    for (const [id, count, starts, whole] of patterns.hits) {
      if (!ACTIVE_PHRASES.has(PHRASES[id] ?? "")) continue;
      const sum = totals.get(id) ?? zero();
      sum.count += count;
      sum.starts += starts;
      sum.whole += whole;
      totals.set(id, sum);
    }
  }
  const all = [...totals].map(([id, hit]) => ({ phrase: PHRASES[id] ?? "", ...hit }));
  const top = bestPhrases(all, 5);
  const [opener] = all
    .filter(({ starts }) => starts >= 3)
    .toSorted(
      (a, b) =>
        b.starts - a.starts ||
        b.phrase.length - a.phrase.length ||
        a.phrase.localeCompare(b.phrase),
    );
  if (!top.length && eligible < 10) return null;
  const lead = top[0]?.phrase;
  let chats = 0;
  const byApp = new Map<Source, { app: Source; count: number; eligible: number }>();
  if (lead) {
    for (const { kind, source, patterns } of sessions) {
      if (kind !== "session" || !patterns?.eligible) continue;
      const row = byApp.get(source) ?? { app: source, count: 0, eligible: 0 };
      row.eligible += patterns.eligible;
      const hit = patterns.hits.find(([id]) => PHRASES[id] === lead);
      if (hit) {
        chats++;
        row.count += hit[1];
      }
      byApp.set(source, row);
    }
  }
  return {
    eligible,
    short,
    questions,
    uncounted,
    chats,
    byApp: [...byApp.values()].toSorted(
      (a, b) => b.eligible - a.eligible || a.app.localeCompare(b.app),
    ),
    top: top.map((p) => ({ ...p, phrase: printed(p.phrase) })),
    opener: opener ? { phrase: printed(opener.phrase), count: opener.starts } : null,
  };
}
