import { beforeEach, expect, test } from "bun:test";
import { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import * as schema from "../src/db/schema.ts";
import { demoSamples } from "../src/lib/demo.ts";
import {
  closeShare,
  openShare,
  removeUploads,
  saveUpload,
  sharedStory,
  storyOf,
} from "../src/lib/store.ts";
import { scenesIn } from "../src/lib/story.ts";
import type { SessionSample, Upload } from "../src/lib/wire.ts";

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
  await db.delete(schema.user).where(eq(schema.user.id, "ann"));
  for (const table of [schema.sample, schema.survey, schema.share])
    expect(await db.$count(table)).toBe(0);
});
