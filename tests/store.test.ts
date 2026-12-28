import { beforeEach, describe, expect, test } from "bun:test";
import { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import * as schema from "../src/db/schema.ts";
import { demoSamples } from "../src/lib/demo.ts";
import {
  closeShare,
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
    .values({ userId: "ann", year: 2026, percent: 1, kind: "Slop Cannon", lines: 1 });
  await db.delete(schema.user).where(eq(schema.user.id, "ann"));
  for (const table of [schema.sample, schema.survey, schema.share, schema.leader])
    expect(await db.$count(table)).toBe(0);
});

describe("the leaderboard", () => {
  const coder = (lines: number): SessionSample => ({
    ...first,
    written: { lines, languages: { Rust: lines } },
  });
  test("shows only people who asked to be on it, most cooked first", async () => {
    await saveUpload(db, "ann", body(coder(9_000)));
    await saveUpload(db, "bob", body(coder(9_000)));
    expect(await leaders(db, 2026)).toEqual([]);
    await joinLeaders(db, "ann", 2026);
    await db.insert(schema.account).values({
      id: "a",
      accountId: "1",
      providerId: "github",
      userId: "ann",
      login: "ann-gh",
      contributions: 5_000,
    });
    expect(await leaders(db, 2026)).toMatchObject([
      { name: "Ann", login: "ann-gh", language: "Rust", lines: 300 },
    ]);
    await saveUpload(db, "bob", body({ ...coder(18_000), end: first.end + 60 }));
    await joinLeaders(db, "bob", 2026);
    expect((await leaders(db, 2026)).map((one) => one.name)).toEqual(["Bob", "Ann"]);
    expect((await storyOf(db, "ann", 2026))?.today?.you.value).toBe(5_000);
  });

  test("follows new uploads, and forgets people who leave or remove their numbers", async () => {
    await saveUpload(db, "ann", body(coder(3_000)));
    await joinLeaders(db, "ann", 2026);
    await saveUpload(db, "ann", body({ ...coder(6_000), end: first.end + 60 }));
    expect((await leaders(db, 2026))[0]?.lines).toBe(200);
    await leaveLeaders(db, "ann", 2026);
    expect(await isLeader(db, "ann", 2026)).toBe(false);
    await joinLeaders(db, "ann", 2026);
    await removeUploads(db, "ann");
    expect(await leaders(db, 2026)).toEqual([]);
  });

  test("doesn't rank someone who writes no code", async () => {
    await saveUpload(db, "ann", body(coder(0)));
    await joinLeaders(db, "ann", 2026);
    expect(await leaders(db, 2026)).toEqual([]);
  });
});

test("the migration scrambles IDs the way the counter does, so an old chat isn't counted twice", async () => {
  const raw = "0a1b2c3d-0000-4000-8000-000000000001";
  const old = { ...first, id: raw, habits: { interruptions: 1, planned: 0 } };
  await db.insert(schema.sample).values({
    userId: "ann",
    year: 2026,
    source: old.source,
    sessionId: raw,
    endedAt: old.end,
    data: old as SessionSample,
  });
  for (const file of ["0003_hands_off", "0004_long_prompts"]) {
    const statements = await Bun.file(`drizzle/${file}.sql`).text();
    for (const statement of statements.split("--> statement-breakpoint"))
      await db.execute(statement);
  }
  const [row] = await db.select().from(schema.sample);
  const id = scrambled(raw);
  expect(row?.sessionId).toBe(id);
  expect(row?.data).toEqual({ ...first, id, habits: { ...old.habits, handsOff: 0, long: 0 } });
});
