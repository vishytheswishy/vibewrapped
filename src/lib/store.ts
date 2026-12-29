import { randomBytes } from "node:crypto";
import { and, desc, eq, gte, sql } from "drizzle-orm";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import * as schema from "../db/schema.ts";
import type { Language } from "./languages.ts";
import { LEGEND_CONTRIBUTIONS } from "./legends.ts";
import { onlyScenes, type SceneId, type Story, tellStory } from "./story.ts";
import { FEWEST_CONTRIBUTIONS } from "./today.ts";
import type { Upload } from "./wire.ts";

type Db = PgDatabase<PgQueryResultHKT, typeof schema>;
const { account, leader, sample, share, survey, user } = schema;

/** Enough for a very heavy year, and a ceiling on what one account can store. */
const MOST_SESSIONS = 25_000;

export class TooManySessions extends Error {}

/** Saves an upload. Sending the same session again replaces it, never adds to it. */
export async function saveUpload(db: Db, userId: string, body: Upload): Promise<void> {
  const { year, timeZone } = body;
  await db.transaction(async (tx) => {
    await tx
      .insert(survey)
      .values({ userId, year, timeZone })
      .onConflictDoUpdate({
        target: [survey.userId, survey.year],
        set: { timeZone, updatedAt: sql`now()` },
      });
    const rows = new Map(
      body.sessions.map((data) => [
        `${data.source} ${data.id}`,
        { userId, year, source: data.source, sessionId: data.id, endedAt: data.end, data },
      ]),
    );
    if (rows.size > 0) {
      await tx
        .insert(sample)
        .values([...rows.values()])
        .onConflictDoUpdate({
          target: [sample.userId, sample.year, sample.source, sample.sessionId],
          set: { data: sql`excluded.data`, endedAt: sql`excluded.ended_at` },
          // Two computers can hold copies of one session. The longer copy wins.
          setWhere: sql`excluded.ended_at >= ${sample.endedAt}`,
        });
    }
    const stored = await tx.$count(sample, eq(sample.userId, userId));
    if (stored > MOST_SESSIONS) throw new TooManySessions();
  });
  if (await isLeader(db, userId, year)) await joinLeaders(db, userId, year);
}

/** One verified GitHub account per story, even when both work and personal logins are linked. */
const currentGithub = (db: Db) =>
  db
    .selectDistinctOn([account.userId], {
      userId: account.userId,
      login: account.login,
      github: account.github,
      updatedAt: account.updatedAt,
    })
    .from(account)
    .where(eq(account.providerId, "github"))
    .orderBy(account.userId, desc(account.updatedAt), account.id)
    .as("current_github");

export async function githubOf(db: Db, userId: string) {
  const current = currentGithub(db);
  const [row] = await db.select().from(current).where(eq(current.userId, userId));
  return row ?? null;
}

/** Their chats, their year on GitHub, or both. Null when there's neither. */
export async function storyOf(db: Db, userId: string, year: number): Promise<Story | null> {
  const current = currentGithub(db);
  const [about] = await db
    .select({
      name: user.name,
      timeZone: survey.timeZone,
      github: current.github,
    })
    .from(user)
    .leftJoin(survey, and(eq(survey.userId, user.id), eq(survey.year, year)))
    .leftJoin(current, eq(current.userId, user.id))
    .where(eq(user.id, userId));
  if (!about) return null;
  const rows = await db
    .select({ data: sample.data })
    .from(sample)
    .where(and(eq(sample.userId, userId), eq(sample.year, year)));
  return tellStory(
    rows.map((row) => row.data),
    { year, ...about, timeZone: about.timeZone ?? "UTC" },
  );
}

export async function removeUploads(db: Db, userId: string): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.delete(share).where(eq(share.userId, userId));
    await tx.delete(leader).where(eq(leader.userId, userId));
    await tx.delete(sample).where(eq(sample.userId, userId));
    await tx.delete(survey).where(eq(survey.userId, userId));
  });
}

export async function shareOf(db: Db, userId: string, year: number) {
  const [row] = await db
    .select({ slug: share.slug, scenes: share.scenes })
    .from(share)
    .where(and(eq(share.userId, userId), eq(share.year, year)));
  return row ?? null;
}

/** Turns sharing on, or changes which scenes an existing link shows. */
export async function openShare(
  db: Db,
  userId: string,
  year: number,
  scenes: SceneId[],
): Promise<string> {
  const [row] = await db
    .insert(share)
    .values({ slug: randomBytes(16).toString("base64url"), userId, year, scenes })
    .onConflictDoUpdate({ target: [share.userId, share.year], set: { scenes } })
    .returning({ slug: share.slug });
  if (!row) throw new Error("The share link was not saved.");
  return row.slug;
}

/** Deletes the link for good. Sharing again makes a new address. */
export async function closeShare(db: Db, userId: string, year: number): Promise<void> {
  await db.delete(share).where(and(eq(share.userId, userId), eq(share.year, year)));
}

export async function sharedStory(db: Db, slug: string): Promise<Story | null> {
  const [link] = await db.select().from(share).where(eq(share.slug, slug));
  if (!link) return null;
  const story = await storyOf(db, link.userId, link.year);
  return story && onlyScenes(story, link.scenes);
}

export interface Leader {
  name: string;
  /** Their GitHub username, when they've connected it. */
  login: string | null;
  percent: number;
  kind: string;
  contributions: number;
  language: Language | null;
}

const MOST_LEADERS = 100;

/** The most cooked of the people who asked to be here. Nobody else is ever listed. */
export async function leaders(db: Db, year: number): Promise<Leader[]> {
  const current = currentGithub(db);
  const contributions = sql<number>`(${current.github}->>'contributions')::int`;
  const rows = await db
    .select({
      name: user.name,
      login: current.login,
      kind: leader.kind,
      contributions,
      language: leader.language,
    })
    .from(leader)
    .innerJoin(user, eq(user.id, leader.userId))
    .innerJoin(current, eq(current.userId, user.id))
    .where(and(eq(leader.year, year), gte(contributions, FEWEST_CONTRIBUTIONS)))
    .orderBy(desc(contributions), leader.userId)
    .limit(MOST_LEADERS);
  return rows.map((row) => ({
    ...row,
    percent: Math.round((row.contributions / LEGEND_CONTRIBUTIONS) * 100),
  }));
}

export async function isLeader(db: Db, userId: string, year: number): Promise<boolean> {
  return (await db.$count(leader, and(eq(leader.userId, userId), eq(leader.year, year)))) > 0;
}

/** Adds someone, or brings their row up to date. GitHub's count is the one nobody can type in. */
export async function joinLeaders(db: Db, userId: string, year: number): Promise<void> {
  const cooked = (await storyOf(db, userId, year))?.cooked;
  if (cooked?.basis !== "github") return;
  const { percent, types, language } = cooked;
  const row = { percent, kind: types[0]?.kind ?? "", language };
  await db
    .insert(leader)
    .values({ userId, year, ...row })
    .onConflictDoUpdate({ target: [leader.userId, leader.year], set: row });
}

export async function leaveLeaders(db: Db, userId: string, year: number): Promise<void> {
  await db.delete(leader).where(and(eq(leader.userId, userId), eq(leader.year, year)));
}
