import type { SessionSample } from "./wire.ts";

/**
 * Patch notes: what to keep and what to change, worked out from a person's own numbers.
 * Each one compares their sessions with each other, never with anyone else's, and
 * stays quiet when there are too few sessions to tell.
 */
export interface Note {
  kind: "buff" | "nerf";
  title: string;
  evidence: string;
  advice?: string;
}

const MOST = { buff: 2, nerf: 3 };
const sum = (numbers: number[]) => numbers.reduce((a, b) => a + b, 0);
const percent = (value: number) =>
  value > 0 && value < 0.01 ? "under 1%" : `${Math.round(value * 100)}%`;
const compact = (value: number) =>
  new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(value);
const activeOf = (one: SessionSample) => sum(one.active.map(([from, to]) => to - from));

interface Group {
  sessions: number;
  prompts: number;
  /** Interruptions for each prompt. */
  cuts: number;
  /** Tokens read for each prompt. */
  read: number;
}

function group(sessions: SessionSample[]): Group {
  const prompts = sum(sessions.map((one) => one.prompts.length));
  const each = (total: number) => total / Math.max(1, prompts);
  return {
    sessions: sessions.length,
    prompts,
    cuts: each(sum(sessions.map((one) => one.habits.interruptions))),
    read: each(
      sum(sessions.flatMap((one) => one.usage.map((u) => u.input + u.cacheRead + u.cacheWrite))),
    ),
  };
}

const enough = (...groups: Group[]) =>
  groups.every((one) => one.sessions >= 5 && one.prompts >= 40);

/** Whether one group really gets cut off more, and it isn't down to a couple of bad evenings. */
function cutMore(more: Group, less: Group): boolean {
  const total = more.prompts + less.prompts;
  const cuts = more.cuts * more.prompts + less.cuts * less.prompts;
  const rate = cuts / total;
  const noise = Math.sqrt(rate * (1 - rate) * (1 / more.prompts + 1 / less.prompts));
  return (
    enough(more, less) &&
    cuts >= 10 &&
    more.cuts > less.cuts * 1.3 &&
    more.cuts - less.cuts > 2 * noise
  );
}

type Finding = Note & { weight: number };

export function patchNotes(
  samples: SessionSample[],
  { hourOf, streak }: { hourOf: (epoch: number) => number; streak: number },
): Note[] {
  const sessions = samples.filter((one) => one.kind === "session" && one.prompts.length > 0);
  const all = group(sessions);
  if (!enough(all)) return [];
  const split = (test: (one: SessionSample) => boolean) =>
    [group(sessions.filter(test)), group(sessions.filter((one) => !test(one)))] as const;
  const found: Finding[] = [];
  const cutIn = (one: Group) => percent(one.cuts);

  const [planned, unplanned] = split((one) => one.habits.planned > 0);
  // Codex and Cowork have no plan mode to skip, so this only looks at coding with Claude.
  const coding = sessions.filter(
    (one) => one.source === "claude-code" && Object.keys(one.written.languages).length > 0,
  );
  const coded = group(coding);
  const planShare = sum(coding.map((one) => one.habits.planned)) / Math.max(1, coded.prompts);
  const vibes = {
    kind: "nerf",
    title: "No plan, just vibes",
    advice:
      "Start anything big by asking for a plan. Arguing with a plan is cheaper than arguing with the result.",
  } as const;
  if (cutMore(unplanned, planned))
    found.push({
      ...vibes,
      weight: unplanned.cuts / Math.max(planned.cuts, 0.01),
      evidence: `You cut in on ${cutIn(unplanned)} of prompts in sessions with no plan, and ${cutIn(planned)} in sessions with one.`,
    });
  else if (enough(coded) && planShare < 0.01 && coded.cuts > 0.05)
    found.push({
      ...vibes,
      weight: coded.cuts * 25,
      evidence: `In sessions where Claude wrote code, plan mode was on for ${percent(planShare)} of prompts, and you cut in on ${cutIn(coded)}.`,
    });

  const long = group(sessions.filter((one) => activeOf(one) >= 2 * 3600));
  const quick = group(sessions.filter((one) => activeOf(one) < 3600));
  if (enough(long, quick) && quick.read > 0 && long.read > quick.read * 1.8)
    found.push({
      kind: "nerf",
      weight: long.read / quick.read,
      title: "Context hoarder",
      evidence: `In sessions over 2 hours, each prompt had your agent read ${compact(long.read)} tokens. Under an hour, it was ${compact(quick.read)}.`,
      advice: "New task, new session. Have the old one write a handover before you fire it.",
    });

  const [night, day] = split((one) => {
    const hour = hourOf(one.start);
    return hour >= 22 || hour < 5;
  });
  const byNight = `You cut in on ${cutIn(night)} of prompts in sessions started after 10 pm, and ${cutIn(day)} in the rest.`;
  if (cutMore(night, day))
    found.push({
      kind: "nerf",
      weight: night.cuts / Math.max(day.cuts, 0.01),
      title: "Goblin hours debuff",
      evidence: byNight,
      advice: "At 10 pm, ask for a handover note and go to bed. Morning you types better prompts.",
    });
  else if (cutMore(day, night))
    found.push({
      kind: "buff",
      weight: day.cuts / Math.max(night.cuts, 0.01),
      title: "Nocturnal build",
      evidence: byNight,
    });

  const minutes = sum(sessions.map(activeOf)) / all.prompts / 60;
  const pace = `An agent gets ${minutes < 1 ? "under a minute" : `about ${Math.round(minutes)} min`} of work done between your prompts, on average.`;
  if (minutes < 3)
    found.push({
      kind: "nerf",
      weight: 5 / Math.max(1, minutes),
      title: "Helicopter parent",
      evidence: pace,
      advice: "Give it one bigger job and a way to check its own work. Then hands off.",
    });
  else if (minutes >= 7)
    found.push({ kind: "buff", weight: minutes / 5, title: "Lets it cook", evidence: pace });

  const helpers = samples.filter((one) => one.kind === "subagent").length;
  if (helpers / all.sessions < 0.2 && all.sessions >= 15)
    found.push({
      kind: "nerf",
      weight: 1.6,
      title: "Solo queue",
      evidence: `${helpers.toLocaleString("en-US")} subagents across ${all.sessions.toLocaleString("en-US")} sessions.`,
      advice:
        "Send a subagent to do the reading and searching. Your main session stays uncluttered.",
    });
  else if (helpers / all.sessions >= 1)
    found.push({
      kind: "buff",
      weight: helpers / all.sessions,
      title: "Swarm mechanics",
      evidence: `${(helpers / all.sessions).toFixed(1)} subagents for each session you started.`,
    });

  // Codex reads files through its shell, so only Claude can answer this one.
  const tools = samples.filter((one) => one.source === "claude-code").map((one) => one.tools);
  const uses = (tool: "Read" | "Search" | "Edit") => sum(tools.map((one) => one[tool] ?? 0));
  const looks = (uses("Read") + uses("Search")) / Math.max(1, uses("Edit"));
  if (uses("Edit") >= 50) {
    const evidence = `Claude read or searched ${looks.toFixed(1)} times for each edit.`;
    if (looks < 1)
      found.push({
        kind: "nerf",
        weight: 2 / Math.max(looks, 0.4),
        title: "Edits first, reads never",
        evidence,
        advice: "Ask it to read what’s already there, and say what it found, before it types.",
      });
    else if (looks >= 2)
      found.push({ kind: "buff", weight: looks / 2, title: "Reads the manual", evidence });
  }

  const inOrder = sessions.toSorted((a, b) => a.start - b.start);
  const half = Math.floor(inOrder.length / 2);
  const [before, after] = [group(inOrder.slice(0, half)), group(inOrder.slice(half))];
  if (cutMore(before, after))
    found.push({
      kind: "buff",
      weight: before.cuts / Math.max(after.cuts, 0.01),
      title: "Skill issue, resolved",
      evidence: `You cut in on ${cutIn(before)} of prompts in your first ${half} sessions, and ${cutIn(after)} since.`,
    });

  if (streak >= 21)
    found.push({
      kind: "nerf",
      weight: streak / 20,
      title: "Stamina bar: empty",
      evidence: `${streak} days in a row with a session.`,
      advice: "Take a day off. The work will still be there.",
    });

  return (["buff", "nerf"] as const).flatMap((kind) =>
    found
      .filter((one) => one.kind === kind)
      .toSorted((a, b) => b.weight - a.weight)
      .slice(0, MOST[kind])
      .map(({ weight: _weight, ...note }) => note),
  );
}
