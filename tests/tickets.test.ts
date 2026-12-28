import { beforeEach, expect, test } from "bun:test";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import * as schema from "../src/db/schema.ts";
import { finishTicket, openTicket, startTicket, ticketOf } from "../src/lib/tickets.ts";

const db = drizzle(new PGlite(), { schema });
await migrate(db, { migrationsFolder: "drizzle" });

beforeEach(async () => {
  await db.delete(schema.user);
  await db.insert(schema.user).values({ id: "ann", name: "Ann", email: "ann@example.com" });
});

test("a code follows its counter from waiting to done", async () => {
  const code = await openTicket(db, "ann");
  expect(await ticketOf(db, code)).toMatchObject({ userId: "ann", progress: { state: "waiting" } });
  await startTicket(db, code);
  expect((await ticketOf(db, code))?.progress).toEqual({ state: "counting" });
  await finishTicket(db, code, 12);
  expect((await ticketOf(db, code))?.progress).toEqual({ state: "done", found: 12 });
});

test("the database never holds a code that works", async () => {
  const code = await openTicket(db, "ann");
  const [row] = await db.select().from(schema.ticket);
  expect(JSON.stringify(row)).not.toContain(code);
  expect(await ticketOf(db, row?.hash ?? "")).toBeNull();
});

test("a code stops working after an hour, and can't be revived", async () => {
  const code = await openTicket(db, "ann");
  await db.update(schema.ticket).set({ expiresAt: new Date(Date.now() - 1000) });
  await startTicket(db, code);
  expect(await ticketOf(db, code)).toBeNull();
});
