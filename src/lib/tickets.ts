import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt, lt, sql } from "drizzle-orm";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import * as schema from "../db/schema.ts";
import type { Progress } from "./wire.ts";

type Db = PgDatabase<PgQueryResultHKT, typeof schema>;
const { ticket, user } = schema;

/** Long enough to answer a permission prompt and get distracted. */
const LASTS_MS = 60 * 60 * 1000;

const hashOf = (code: string) => createHash("sha256").update(code).digest("hex");
const good = (code: string) => and(eq(ticket.hash, hashOf(code)), gt(ticket.expiresAt, sql`now()`));

export async function openTicket(db: Db, userId: string): Promise<string> {
  await db.delete(ticket).where(and(eq(ticket.userId, userId), lt(ticket.expiresAt, sql`now()`)));
  const code = randomBytes(16).toString("hex");
  await db
    .insert(ticket)
    .values({ hash: hashOf(code), userId, expiresAt: new Date(Date.now() + LASTS_MS) });
  return code;
}

export interface Ticket {
  userId: string;
  name: string;
  progress: Progress;
}

/** Whose page a code belongs to and how far its counter has got, or null once it's no good. */
export async function ticketOf(db: Db, code: string): Promise<Ticket | null> {
  const [row] = await db
    .select({
      userId: ticket.userId,
      name: user.name,
      startedAt: ticket.startedAt,
      found: ticket.found,
    })
    .from(ticket)
    .innerJoin(user, eq(user.id, ticket.userId))
    .where(good(code));
  if (!row) return null;
  const { userId, name, startedAt, found } = row;
  const progress: Progress =
    found !== null ? { state: "done", found } : { state: startedAt ? "counting" : "waiting" };
  return { userId, name, progress };
}

export async function startTicket(db: Db, code: string): Promise<void> {
  await db.update(ticket).set({ startedAt: sql`now()`, found: null }).where(good(code));
}

export async function finishTicket(db: Db, code: string, found: number): Promise<void> {
  await db.update(ticket).set({ found }).where(good(code));
}
