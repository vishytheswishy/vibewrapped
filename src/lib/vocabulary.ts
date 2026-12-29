/**
 * Word counts are limited to these public entries. Phrase counts use a separate fixed list.
 */
export const WORDS = `
actually add again all alright always amazing animation annoying anything app ask asap awesome
bad bank best better big bit bored break broken brother bruh bro bug build button
cancel careful change chat check clean cleaner clear code commit complete confused continue cook cooked cool
copy correct crash crazy create cringe cursed cute
dark debug delete deploy design different done draft dude
easy edit emergency enough error everything exactly explain
fail fast faster feature feel figure file final finally find fine finish fire fix flaky forget fresh fun funny
game generate goal good great guess
hack happy hard hate help hey hmm honestly hot huge hurry
idea idk ignore image immediately important improve instead issue
judge just keep kill know
later lazy let's like literally little lol look love
make maybe mean merge mess mobile more move
need never new nice no nope nothing now
obviously okay old only open optimize
paste perfect plan please polish prettier pretty problem production proof properly prove pull push
question quick quickly
random read ready real really redo refactor release remove rename replace restart retry revert review rewrite right
rollback run
sad same save scratch screenshot search seriously send ship show simple simpler simplify simply skip slop slow
smart smooth sorry stop strange stuck stupid style sure sus switch
talk terrible test text thanks thing think tired today tomorrow tonight try typo
ugh ugly understand undo update urgent use
verify version vibe vibes
wait want weird why wild wish work wow wrong
yeah yes yikes yo yolo
`
  .trim()
  .split(/\s+/);

/** How each swear is printed. Slurs aren't here, so they're never counted or shown. */
const MASKED = {
  fuck: "f**k",
  shit: "sh*t",
  bullshit: "bullsh*t",
  dogshit: "dogsh*t",
  ass: "a**",
  damn: "d*mn",
  crap: "cr*p",
  bitch: "b*tch",
  piss: "p*ss",
  bastard: "b*stard",
  wtf: "wtf",
  stfu: "stfu",
} as const;
export type Swear = keyof typeof MASKED;
export const SWEARS = Object.keys(MASKED) as Swear[];
export const masked = (swear: Swear) => MASKED[swear];

const ALIKE: Record<string, string> = {
  lets: "let's",
  pls: "please",
  plz: "please",
  thx: "thanks",
  ok: "okay",
  yea: "yeah",
  tf: "wtf",
  asses: "ass",
  dumbass: "ass",
  goddamn: "damn",
  pissed: "piss",
  crappy: "crap",
};
const words = new Set(WORDS);
const swears = new Set<string>(SWEARS);
const normalize = (word: string) => (Object.hasOwn(ALIKE, word) ? (ALIKE[word] ?? word) : word);

/** Longer prompts are nearly always a pasted log or document, not someone talking. */
export const LONGEST_SPEECH = 1_000;

/** A word the way the lists spell it, keeping its ending. Undefined when it isn't on one. */
export function listed(word: string): string | undefined {
  const plain = normalize(word);
  return entry(plain) ? plain : undefined;
}

function entry(word: string): string | undefined {
  const plain = normalize(word);
  if (words.has(plain) || swears.has(plain)) return plain;
  const root = /^(fuck|shit|damn|bitch)(?:s|ed|er|ers|in|ing|y|ty|es)$/.exec(plain)?.[1];
  if (root) return root;
  // "fixes", "fixed" and "fixing" are all "fix".
  for (const [ending, instead] of [
    [/(?:s|es|ed|ing)$/, ""],
    [/(?:ed|ing)$/, "e"],
    [/(.)\1(?:ed|ing)$/, "$1"],
  ] as const) {
    const stem = plain.replace(ending, instead);
    if (stem.length > 2 && stem !== plain && words.has(stem)) return stem;
  }
  return undefined;
}

export interface Spoken {
  words: Record<string, number>;
  swears: Partial<Record<Swear, number>>;
}

/** What someone typed themselves: no code, links, paths, quoted output or long pastes. */
export function prose(text: string): string {
  if (text.length > LONGEST_SPEECH) return "";
  // Leave a boundary so two words either side of redacted text can't make a phrase.
  return text
    .replace(/```[\s\S]*?(?:```|(?![\s\S]))|`[^`]*`|^\s*>.*$|\[[^\]]*\]/gm, " \ufffc ")
    .replace(/\S*(?:[/\\@_=]|\w\.\w)\S*/g, " \ufffc ")
    .replaceAll("’", "'")
    .toLowerCase();
}

/** Whether a prompt ran to 40 words or more. */
export const isLong = (text: string): boolean =>
  (prose(text).match(/[\p{L}\p{N}][\p{L}\p{N}'-]*/gu)?.length ?? 0) >= 40;

/** Counts the listed words in one prompt. */
export function vocabulary(text: string): Spoken {
  const found: Spoken = { words: {}, swears: {} };
  const said = prose(text);
  for (const [word] of said.matchAll(/(?<![\w'-])[a-z]+(?:'[a-z]+)?(?![\w'-])/g)) {
    const known = entry(word);
    if (!known) continue;
    if (swears.has(known)) {
      const swear = known as Swear;
      found.swears[swear] = (found.swears[swear] ?? 0) + 1;
    } else found.words[known] = (found.words[known] ?? 0) + 1;
  }
  return found;
}
