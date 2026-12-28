import { randomBytes } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import * as schema from "../db/schema.ts";
import { onlyScenes, type SceneId, type Story, tellStory } from "./story.ts";
import type { Upload } from "./wire.ts";

type Db = PgDatabase<PgQueryResultHKT, typeof schema>;
const { sample, share, survey, user } = schema;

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
}

export async function storyOf(db: Db, userId: string, year: number): Promise<Story | null> {
  const [about] = await db
    .select({ name: user.name, timeZone: survey.timeZone })
    .from(survey)
    .innerJoin(user, eq(user.id, survey.userId))
    .where(and(eq(survey.userId, userId), eq(survey.year, year)));
  if (!about) return null;
  const rows = await db
    .select({ data: sample.data })
    .from(sample)
    .where(and(eq(sample.userId, userId), eq(sample.year, year)));
  return tellStory(
    rows.map((row) => row.data),
    { year, ...about },
  );
}

export async function removeUploads(db: Db, userId: string): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.delete(share).where(eq(share.userId, userId));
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
