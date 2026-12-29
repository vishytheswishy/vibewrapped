import { beforeEach, describe, expect, test } from "bun:test";
import { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import * as schema from "../src/db/schema.ts";
import { demoSamples } from "../src/lib/demo.ts";
import {
  closeShare,
  githubOf,
  isLeader,
  joinLeaders,
  leaders,
  leaveLeaders,
  openShare,
  removeUploads,
  saveUpload,
  sharedStory,
  storyOf,
} from "../src/lib/store.ts";
import { scenesIn } from "../src/lib/story.ts";
import type { SessionSample, Upload } from "../src/lib/wire.ts";
import { scrambled } from "./logs.ts";

const client = new PGlite();
const db = drizzle(client, { schema });
await migrate(db, { migrationsFolder: "drizzle" });

const [first, second] = demoSamples() as [SessionSample, SessionSample];
const body = (...sessions: SessionSample[]): Upload => ({
  version: 1,
  year: 2026,
  timeZone: "UTC",
  sessions,
});

beforeEach(async () => {
  await db.delete(schema.user);
  await db.insert(schema.user).values([
    { id: "ann", name: "Ann", email: "ann@example.com" },
    { id: "bob", name: "Bob", email: "bob@example.com" },
  ]);
});

test("the same upload twice, or from two computers, counts once", async () => {
  await saveUpload(db, "ann", body(first, second));
  const once = await storyOf(db, "ann", 2026);
  await saveUpload(db, "ann", body(first));
  await saveUpload(db, "ann", body(second));
  expect(await storyOf(db, "ann", 2026)).toEqual(once);
});

test("the longer copy of a session wins, whichever arrives last", async () => {
  const longer = { ...first, end: first.end + 600, prompts: [...first.prompts, first.end + 600] };
  await saveUpload(db, "ann", body(longer));
  await saveUpload(db, "ann", body(first));
  expect((await storyOf(db, "ann", 2026))?.time?.prompts).toBe(longer.prompts.length);
});

test("one person never sees another's numbers, even for the same session", async () => {
  await saveUpload(db, "ann", body(first, second));
  expect(await storyOf(db, "bob", 2026)).toBeNull();
  await saveUpload(db, "bob", body(first));
  expect((await storyOf(db, "bob", 2026))?.time?.sessions).toBe(1);
  await removeUploads(db, "bob");
  expect((await storyOf(db, "ann", 2026))?.name).toBe("Ann");
});

test("a link shows only its picked scenes, and stops working for good when turned off", async () => {
  await saveUpload(db, "ann", body(first, second));
  const slug = await openShare(db, "ann", 2026, ["time"]);
  expect(slug.length).toBeGreaterThanOrEqual(22);
  const shared = await sharedStory(db, slug);
  expect(shared && scenesIn(shared)).toEqual(["time"]);
  expect(await openShare(db, "ann", 2026, ["time", "night"])).toBe(slug);
  await closeShare(db, "bob", 2026);
  expect(await sharedStory(db, slug)).not.toBeNull();
  await closeShare(db, "ann", 2026);
  expect(await sharedStory(db, slug)).toBeNull();
  expect(await openShare(db, "ann", 2026, ["time"])).not.toBe(slug);
});

test("deleting an account deletes everything it owned", async () => {
  await saveUpload(db, "ann", body(first));
  await openShare(db, "ann", 2026, ["time"]);
  await db
    .insert(schema.leader)
    .values({ userId: "ann", year: 2026, percent: 1, kind: "Slop Cannon" });
  await db.delete(schema.user).where(eq(schema.user.id, "ann"));
  for (const table of [schema.sample, schema.survey, schema.share, schema.leader])
    expect(await db.$count(table)).toBe(0);
});

const onGitHub = (userId: string, contributions: number) =>
  db.insert(schema.account).values({
    id: userId,
    accountId: userId,
    providerId: "github",
    userId,
    login: `${userId}-gh`,
    github: { contributions, streak: null, daysOff: 0, features: 0, fixes: 0, lines: null },
  });

test("someone with only GitHub has a story, and sharing it works", async () => {
  await onGitHub("ann", 5_000);
  const story = await storyOf(db, "ann", 2026);
  expect(story && scenesIn(story)).toEqual(["today", "cooked"]);
  const shared = await sharedStory(db, await openShare(db, "ann", 2026, ["cooked"]));
  expect(shared && scenesIn(shared)).toEqual(["cooked"]);
});

describe("the leaderboard", () => {
  test("the last GitHub account used supplies the story and a single leaderboard row", async () => {
    await saveUpload(db, "ann", body(first));
    await onGitHub("ann", 500);
    await joinLeaders(db, "ann", 2026);
    await db.insert(schema.account).values({
      id: "personal",
      accountId: "personal",
      providerId: "github",
      userId: "ann",
      login: "ann-personal",
      updatedAt: new Date(Date.now() + 60_000),
      github: {
        contributions: 4_000,
        streak: null,
        daysOff: 0,
        features: 0,
        fixes: 0,
        lines: null,
      },
    });
    const story = await storyOf(db, "ann", 2026);
    expect(story?.time?.sessions).toBe(1);
    expect(story?.today?.you.value).toBe(4_000);
    expect((await githubOf(db, "ann"))?.login).toBe("ann-personal");
    expect(await leaders(db, 2026)).toMatchObject([
      { login: "ann-personal", contributions: 4_000, percent: story?.cooked?.percent },
    ]);
    await db
      .update(schema.account)
      .set({ updatedAt: new Date(Date.now() + 120_000) })
      .where(eq(schema.account.id, "ann"));
    expect((await storyOf(db, "ann", 2026))?.today?.you.value).toBe(500);
    expect((await leaders(db, 2026)).map((row) => row.login)).toEqual(["ann-gh"]);
    await db.insert(schema.account).values({
      id: "missing",
      accountId: "missing",
      providerId: "github",
      userId: "ann",
      updatedAt: new Date(Date.now() + 180_000),
    });
    expect((await githubOf(db, "ann"))?.github).toBeNull();
    expect((await storyOf(db, "ann", 2026))?.cooked?.basis).toBe("hours");
    expect(await leaders(db, 2026)).toEqual([]);
    expect(await githubOf(db, "bob")).toBeNull();
  });
  const coder = (lines: number): SessionSample => ({
    ...first,
    written: { lines, languages: { Rust: lines } },
  });
  test("shows only people who asked to be on it, most cooked first", async () => {
    await saveUpload(db, "ann", body(coder(9_000)));
    await saveUpload(db, "bob", body(coder(9_000)));
    expect(await leaders(db, 2026)).toEqual([]);
    await onGitHub("ann", 5_000);
    await onGitHub("bob", 6_000);
    await joinLeaders(db, "ann", 2026);
    expect(await leaders(db, 2026)).toMatchObject([
      { name: "Ann", login: "ann-gh", language: "Rust", contributions: 5_000 },
    ]);
    await joinLeaders(db, "bob", 2026);
    expect((await leaders(db, 2026)).map((one) => one.name)).toEqual(["Bob", "Ann"]);
    expect((await storyOf(db, "ann", 2026))?.today?.you.value).toBe(5_000);
  });

  test("follows new uploads, and forgets people who leave or remove their numbers", async () => {
    await onGitHub("ann", 5_000);
    await joinLeaders(db, "ann", 2026);
    expect((await leaders(db, 2026))[0]?.language).toBeNull();
    await saveUpload(db, "ann", body(coder(3_000)));
    expect((await leaders(db, 2026))[0]?.language).toBe("Rust");
    await leaveLeaders(db, "ann", 2026);
    expect(await isLeader(db, "ann", 2026)).toBe(false);
    await joinLeaders(db, "ann", 2026);
    await removeUploads(db, "ann");
    expect(await leaders(db, 2026)).toEqual([]);
  });

  test("ranks only what GitHub counted, never what a computer sent", async () => {
    await saveUpload(db, "ann", body(coder(900_000)));
    await joinLeaders(db, "ann", 2026);
    expect(await leaders(db, 2026)).toEqual([]);
  });
});

test("the migrations scramble IDs the way the counter does, and bring old chats up to date", async () => {
  const raw = "0a1b2c3d-0000-4000-8000-000000000001";
  const { commits: _commits, ...before } = first;
  const old = { ...before, id: raw, habits: { interruptions: 1, planned: 0 } };
  await db.insert(schema.sample).values({
    userId: "ann",
    year: 2026,
    source: old.source,
    sessionId: raw,
    endedAt: old.end,
    data: old as unknown as SessionSample,
  });
  for (const file of ["0003_hands_off", "0004_long_prompts", "0006_github_year_data"]) {
    const statements = await Bun.file(`drizzle/${file}.sql`).text();
    // The other half of 0006 moves a column that a later one drops.
    for (const statement of statements.split("--> statement-breakpoint"))
      if (statement.includes('"sample"')) await db.execute(statement);
  }
  const [row] = await db.select().from(schema.sample);
  const id = scrambled(raw);
  expect(row?.sessionId).toBe(id);
  expect(row?.data).toEqual({
    ...first,
    id,
    commits: { features: 0, fixes: 0, other: 0 },
    habits: { ...old.habits, handsOff: 0, long: 0 },
  });
});
