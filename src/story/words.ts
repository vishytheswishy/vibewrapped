import {
  books,
  engineerYears,
  hoursAs,
  novels,
  pizzaTeams,
  typing,
  warAndPeaces,
  workWeeks,
} from "../lib/human.ts";
import { LEGEND_CONTRIBUTIONS, LINUS } from "../lib/legends.ts";
import { PHRASES } from "../lib/phrases.ts";
import { type Spend, TRACKERS } from "../lib/spend.ts";
import { APPS, clockTime, type SceneId, type Story, type Type } from "../lib/story.ts";
import { SWEARS, WORDS } from "../lib/vocabulary.ts";

export const n = (value: number) => Math.round(value).toLocaleString("en-US");
export const short = (value: number) =>
  new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(value);
export const percent = (value: number) =>
  value > 0 && value < 0.01 ? "under 1%" : `${Math.round(value * 100)}%`;
export const count = (value: number, one: string, many = `${one}s`) =>
  `${n(value)} ${value === 1 ? one : many}`;
export const date = (day: string) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString("en-US", {
    timeZone: "UTC",
    month: "long",
    day: "numeric",
  });
const dollars = (value: number) => `$${value < 10_000 ? n(value) : short(value)}`;
export function length(seconds: number): string {
  const minutes = Math.max(1, Math.round(seconds / 60));
  const [h, m] = [Math.floor(minutes / 60), minutes % 60];
  return h === 0 ? `${m} min` : m === 0 ? `${h} h` : `${h} h ${m} min`;
}

/** One story card, in the order it lands: a setup, the number, then what it means. */
export interface Card {
  setup: string;
  big: string;
  unit: string;
  /** The human comparison. The punchline. */
  human: string;
  fine?: string;
}

const isLate = (minute: number) => minute >= 22 * 60 || minute < 5 * 60;
const times = (value: number) => (value >= 10 ? n(value) : String(Number(value.toFixed(1))));

/** What goes under the strongest type: its joke, then the other two. */
export const typesLine = ([first, second, third]: Type[]): string =>
  [first?.line, second && `With ${second.traits}.`, third && `Tends to ${third.tends}.`]
    .filter(Boolean)
    .join(" ");

/** Where their spending lands among people who track theirs. */
export const standing = ({ below }: Spend): string => {
  const above = 100 - Math.round(below * 100);
  return above <= 50
    ? `Top ${above}% for spending on Viberank, estimated.`
    : `Cheaper than ${above}% on Viberank, estimated.`;
};

/** Compare rates in the two apps with the most usable prompts, never raw totals. */
export function phraseContrast({ byApp, top }: NonNullable<Story["phrases"]>) {
  const [a, b] = byApp;
  if (
    !top[0] ||
    !a ||
    !b ||
    Math.min(a.eligible, b.eligible) < 50 ||
    Math.min(a.count, b.count) < 5
  )
    return;
  const rate = (row: typeof a) => row.count / row.eligible;
  const [high, low] = rate(a) >= rate(b) ? [a, b] : [b, a];
  const multiple = rate(high) / rate(low);
  if (multiple < 1.5) return;
  return `You used “${top[0].phrase}” ${times(multiple)}× as often in ${APPS[high.app]} as in ${APPS[low.app]}.`;
}

/** Keep the labels and scope identical on the receipt, poster and account page. */
export function receiptRows(receipt: NonNullable<Story["receipt"]>) {
  const { estimated, tokens, shipped, reviewed, commits, partial, reviewsPartial } = receipt;
  const rows = [
    { label: estimated ? "Est. code tokens" : "Tokens logged", value: tokens, partial },
    { label: estimated ? "Public additions" : "Lines written", value: shipped, partial },
    reviewed !== null
      ? { label: "Reviewed PR lines", value: reviewed, partial: reviewsPartial }
      : { label: "Agent commits", value: commits },
  ];
  return rows.flatMap(({ label, value, partial }) =>
    value == null
      ? []
      : [{ label, value: (value < 1e6 ? n(value) : short(value)) + (partial ? "+" : "") }],
  );
}

const TELL: { [Id in SceneId]: (told: NonNullable<Story[Id]>, story: Story) => Card } = {
  intro: ({ first, last }, { year }) => ({
    setup: `Your ${year} with AI`,
    big: date(first),
    unit: `${year}`,
    human: "The first chat we found. You still had hobbies.",
    fine: `We found chats from ${date(first)} through ${date(last)}. Apps can remove older logs. Add chats from each computer you used to fill gaps.`,
  }),
  time: ({ minutes, agentHours, sessions, prompts }) => ({
    setup: "Your chats were active for",
    big: n(minutes),
    unit: `${minutes === 1 ? "minute" : "minutes"} with AI`,
    human: `That's ${workWeeks(minutes / 60)}. You weren't even paid.`,
    fine: `${count(sessions, "session")}, ${count(prompts, "prompt")}. We skip gaps over five minutes. Chats running side by side count once here. Add them all up and it's ${n(agentHours)} hours, or ${times(engineerYears(agentHours))} years of a full-time job.`,
  }),
  app: ([top, second]) => ({
    setup: "You spent the most time with",
    big: top?.name ?? "Nobody",
    unit: `${n(top?.minutes ?? 0)} minutes together`,
    human: second
      ? `${second.name} got ${n(second.minutes)}. Mogged.`
      : "Just the two of you. Exclusive.",
    fine: "Claude is Claude Code and Claude Cowork together. When two chats ran at once, each got half of the minutes.",
  }),
  main: ([top, second]) => ({
    setup: "Your top model",
    big: top?.model === "other" ? "A mystery model" : (top?.model ?? "Nobody"),
    unit: `${n(top?.minutes ?? 0)} minutes`,
    human: second ? "The rest of your top five." : "No side model. Honestly? Loyal.",
    fine: "When a chat used several models, its minutes are split by how much each one wrote.",
  }),
  spent: ([top]) => ({
    setup: "Most of it went on",
    big: top?.activity ?? "Vibes",
    unit: `${n(top?.minutes ?? 0)} minutes`,
    human: `${percent(top?.share ?? 0)} of your time. The rest was “quick questions.”`,
    fine: "Worked out from what your agent was doing. Chatting is when it used no tools: it was writing back, or you were typing. Productivity is your connected apps and skills.",
  }),
  books: ({ output, fresh, cached }) => ({
    setup: "Slop produced",
    big: novels(output),
    unit: `${short(output)} tokens of output`,
    human: `By hand? ${typing(output)} of full-time typing. Read by nobody.`,
    fine: `One book is 90,000 words. To write it all, your agents read ${short(fresh + cached)} tokens. That's War and Peace ${warAndPeaces(fresh + cached)}.`,
  }),
  receipt: ({
    tokens,
    estimated,
    spend,
    reviewed,
    shipped,
    inferred,
    commits,
    partial,
    reviewsPartial,
  }) => {
    const reviews =
      reviewed !== null
        ? "Reviewed PR lines are additions in other people’s public GitHub pull requests you reviewed, counted once per PR. We can’t tell which lines you read."
        : "";
    const limits =
      partial || reviewsPartial
        ? "GitHub returned only part of the history. Figures marked + are lower bounds."
        : "";
    if (tokens === null && !shipped && reviewed)
      return {
        setup: "You reviewed pull requests with",
        big: short(reviewed) + (reviewsPartial ? "+" : ""),
        unit: "lines added",
        human: "Somebody had to read the diff.",
        fine: [reviews, limits].filter(Boolean).join(" "),
      };
    if (tokens === null && !shipped && commits)
      return {
        setup: "Your agents made",
        big: n(commits),
        unit: commits === 1 ? "commit" : "commits",
        human: "These logs didn’t record token usage.",
        fine: "We count commits reported by your agents. Amending a commit doesn’t create a second one here.",
      };
    if (estimated && tokens !== null)
      return {
        setup: "Your public code is about",
        big: short(tokens),
        unit: "tokens of code",
        human: partial
          ? "Only part of your public history came through."
          : "That’s the code size. Your chats know the bill.",
        fine: [
          "This is an estimate of code size at 10 tokens per public addition. We count non-merge commits on default branches, including large or generated changes. Agent usage is available only from chat logs.",
          reviews,
          limits,
        ]
          .filter(Boolean)
          .join(" "),
      };
    return {
      setup: tokens === null ? "Your agents wrote" : "In the chats we found",
      big: short(tokens ?? shipped ?? 0),
      unit:
        tokens === null
          ? "lines"
          : spend
            ? `tokens, about ${dollars(spend.dollars)} at list price`
            : "tokens",
      human:
        tokens === null
          ? "These logs didn’t record token usage."
          : spend
            ? standing(spend)
            : "Every reread counts.",
      fine: [
        tokens !== null &&
          `${n(tokens)} tokens read and written, including cache reads and writes. Each response counts once. Missing logs and apps without usage records can’t contribute tokens.`,
        shipped !== null &&
          "Lines written include successful edits and file writes, including rewrites. They may never have been committed. Individual changes over 2,000 lines are excluded.",
        inferred &&
          `${n(inferred)} of those lines came from shell writes without a diff. Those count the written text, including any unchanged lines.`,
        reviews,
        limits,
        spend &&
          `Dollars use list prices for known models. Your subscription bill can differ. We estimate a spending percentile from your average month against ${n(TRACKERS)} developers on viberank.app (CC BY 4.0), across all apps.`,
      ]
        .filter(Boolean)
        .join(" "),
    };
  },
  marathon: ({ active, prompts, output, date: day }) => ({
    setup: "Your longest session",
    big: length(active),
    unit: `${date(day)}, ${count(prompts, "prompt")}`,
    human:
      books(output) >= 0.1
        ? `It wrote ${novels(output)} in one sitting. Nobody proofread ${books(output) < 1.05 ? "it" : "them"}.`
        : hoursAs(active / 3600),
  }),
  night: ({ latest, peakHour }) => ({
    setup: isLate(latest.minute) ? "“One more prompt.”" : "Last prompt of the night",
    big: clockTime(latest.minute),
    unit: `on ${date(latest.date)}`,
    human: isLate(latest.minute)
      ? "It was not one more prompt."
      : "In bed at a normal hour. Suspicious.",
    fine: `Your busiest hour starts at ${clockTime(peakHour * 60)}.`,
  }),
  swarm: ({ agents, together, sessions }) =>
    together > 1
      ? {
          setup: "“Chat, do we zerg this?”",
          big: n(together),
          unit: "subagents at the same time",
          human: `${pizzaTeams(together)}. Zero pizza.`,
          fine: `${n(agents)} subagents over the year. Most sessions open at once: ${n(sessions)}.`,
        }
      : {
          setup: "At your most unhinged, you ran",
          big: count(sessions, "session"),
          unit: "at the same time",
          human: "That's a standup where everyone is you.",
          fine: agents > 0 ? `${count(agents, "subagent")} over the year.` : undefined,
        },
  phrases: ({ top, chats, opener, eligible, short, questions, uncounted }) => {
    const first = top[0];
    const fine = [
      `We checked ${count(eligible, "prompt")} for ${PHRASES.length} common phrases of two to five words. Each gets one vote per prompt. Longer phrases and ones you sent on their own get extra weight.`,
      "We ignore pasted code, paths and prompts over 1,000 characters. Only counts and public phrase IDs are saved.",
      uncounted > 0 &&
        `${count(uncounted, "prompt")} from older imports had no phrase counts. Add those chats again to include them.`,
    ]
      .filter(Boolean)
      .join(" ");
    if (first)
      return {
        setup: "Your signature phrase",
        big: first.phrase,
        unit: `${count(first.count, "prompt")} in ${count(chats, "chat")}`,
        human:
          first.whole > 0
            ? `${count(first.whole, "time")}, that was the whole prompt.`
            : `${percent(first.count / eligible)} of your prompts. You have a catchphrase.`,
        fine,
      };
    if (opener)
      return {
        setup: "Your opening move",
        big: opener.phrase,
        unit: `started ${count(opener.count, "prompt")}`,
        human: `${percent(opener.count / eligible)} of the time, those were your first two words.`,
        fine,
      };
    return {
      setup: "Three words or fewer",
      big: percent(short / eligible),
      unit: `of ${count(eligible, "prompt")}`,
      human: `${count(questions, "prompt")} had a question mark.`,
      fine,
    };
  },
  words: ({ top, swears, favorite, prompts }) => ({
    setup: top[0] ? "Your top word on our list" : "Your vocabulary",
    big: top[0]?.word ?? n(swears),
    unit: top[0] ? count(top[0].count, "time") : swears === 1 ? "swear" : "swears",
    human:
      swears === 0
        ? "Not one swear. HR sent a fruit basket."
        : `${top[0] ? `Plus ${n(swears)} ${swears === 1 ? "swear" : "swears"}, m` : "M"}ostly “${favorite}”. It remembers.`,
    fine: `We checked ${n(prompts)} prompts on your computer. Single-word counts cover ${WORDS.length} everyday words and ${SWEARS.length} swears. We skip prompts over 1,000 characters, which are often pasted text.`,
  }),
  streak: ({ days, first, last, off, contributions }) => ({
    setup: "Your longest GitHub streak",
    big: n(days),
    unit: days === 1 ? "day" : "days in a row",
    human:
      off === 0
        ? "Zero days off. The grass misses you."
        : `${count(off, "day")} off this year. Touching grass, allegedly.`,
    fine: `${days === 1 ? date(first) : `${date(first)} to ${date(last)}`}, from your GitHub calendar when you last signed in. It counts ${n(contributions)} contributions this year, including private contributions GitHub makes visible.`,
  }),
  fixes: ({ features, fixes, other, source, partial }) => ({
    setup: "Fix commits",
    big: n(fixes),
    unit: `vs. ${count(features, "feature commit")}`,
    human:
      fixes > features
        ? "You ship bugs, then fix them. That’s a business model."
        : "Features first. The bugs are next year’s problem.",
    fine: `${
      source === "chats"
        ? "From the commits your agents made. Your computer sends only the counts, never the messages."
        : "From your public commits on GitHub. It doesn’t show us the private ones."
    } We classify the start of each message. Several commits can fix one bug.${other === undefined ? "" : ` We left ${count(other, "other commit")} out of the split.`}${partial ? " GitHub returned a partial history." : ""}`,
  }),
  today: ({ measure, you, days, field, beaten }) => {
    // The two people you fall between. The field starts with the highest.
    const [ahead, behind] = [field[field.length - beaten - 1], field[field.length - beaten]];
    const github = measure === "contributions";
    return {
      setup: github ? "On GitHub this year, you made" : "This year, you averaged",
      big: n(you.value),
      unit: github ? "contributions" : "lines of code a day",
      human:
        ahead && behind
          ? `Ahead of ${behind.name}. Mogged by ${ahead.name}.`
          : behind
            ? `You mogged all ${field.length}. Now go outside.`
            : `Mogged by all ${field.length}. Healthy, honestly.`,
      fine: github
        ? "Everyone’s number is the contribution total on their GitHub profile for 2026: theirs up to December 27, yours when you last signed in. Private work counts for people who show it. More isn’t better."
        : `Yours is lines your agents wrote, including shell rewrites, over ${n(days)} days. Theirs is public GitHub commits from January 1 to December 27, 2026. We leave out merges and changes over 2,000 lines. More isn’t better.`,
    };
  },
  notes: (notes) => ({
    setup: "Before next year",
    big: "Patch notes",
    unit: count(notes.length, "balance change"),
    human: "Based on your sessions. Patterns, not proof.",
  }),
  cooked: ({ percent: cooked, basis, types }) => ({
    setup:
      basis === "github"
        ? `Linus Torvalds: ${LINUS}% cooked. You:`
        : "A full-time job: 100% cooked. You:",
    big: `${n(cooked)}%`,
    unit: "cooked",
    human: types[0]
      ? `${types[0].kind}. ${typesLine(types)}`
      : "Your type is in your chats. Add them from your computer.",
    fine:
      basis === "github"
        ? `100% is ${n(LEGEND_CONTRIBUTIONS)} GitHub contributions, the middle of 17 known engineers, from Linus Torvalds to Mitchell Hashimoto, in the year before Opus 4.5. Yours is GitHub’s own count for this year when you last signed in. More isn’t better.`
        : "100% is a full-time job: 40 hours a week over your time on record (at least 30 days). Every agent’s hours count, so running several at once adds up. This measures time, not quality.",
  }),
};

export function wordsFor(scene: SceneId, story: Story): Card {
  const told = story[scene];
  if (told === null) throw new Error(`There is no ${scene} in this story.`);
  return (TELL[scene] as (told: unknown, story: Story) => Card)(told, story);
}
