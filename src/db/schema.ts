import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import type { GitHubYear } from "../lib/github.ts";
import type { Language } from "../lib/languages.ts";
import type { SceneId } from "../lib/story.ts";
import type { SessionSample, Source } from "../lib/wire.ts";

const at = (name: string) => timestamp(name, { withTimezone: true });
const created = () => at("created_at").notNull().defaultNow();
const updated = () => at("updated_at").notNull().defaultNow();

export const user = pgTable("user", {
  id: text().primaryKey(),
  name: text().notNull(),
  email: text().notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text(),
  createdAt: created(),
  updatedAt: updated(),
});

const owner = () =>
  text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" });

export const session = pgTable(
  "session",
  {
    id: text().primaryKey(),
    expiresAt: at("expires_at").notNull(),
    token: text().notNull().unique(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: owner(),
    createdAt: created(),
    updatedAt: updated(),
  },
  (t) => [index().on(t.userId)],
);

export const account = pgTable(
  "account",
  {
    id: text().primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: owner(),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: at("access_token_expires_at"),
    refreshTokenExpiresAt: at("refresh_token_expires_at"),
    scope: text(),
    password: text(),
    /** GitHub only: their username, and their year there as of the last time they signed in. */
    login: text(),
    github: jsonb().$type<GitHubYear>(),
    createdAt: created(),
    updatedAt: updated(),
  },
  (t) => [index().on(t.userId), uniqueIndex().on(t.providerId, t.accountId)],
);

export const verification = pgTable(
  "verification",
  {
    id: text().primaryKey(),
    identifier: text().notNull(),
    value: text().notNull(),
    expiresAt: at("expires_at").notNull(),
    createdAt: created(),
    updatedAt: updated(),
  },
  (t) => [index().on(t.identifier)],
);

/** One row per person and year, written on every upload. */
export const survey = pgTable(
  "survey",
  {
    userId: owner(),
    year: integer().notNull(),
    timeZone: text("time_zone").notNull(),
    updatedAt: updated(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.year] })],
);

export const sample = pgTable(
  "sample",
  {
    userId: owner(),
    year: integer().notNull(),
    source: text().$type<Source>().notNull(),
    sessionId: text("session_id").notNull(),
    endedAt: integer("ended_at").notNull(),
    data: jsonb().$type<SessionSample>().notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.year, t.source, t.sessionId] })],
);

export const share = pgTable(
  "share",
  {
    slug: text().primaryKey(),
    userId: owner(),
    year: integer().notNull(),
    scenes: jsonb().$type<SceneId[]>().notNull(),
    createdAt: created(),
  },
  (t) => [uniqueIndex().on(t.userId, t.year)],
);

/** Someone who chose to be on the public leaderboard, as of their last sign-in or upload. */
export const leader = pgTable(
  "leader",
  {
    userId: owner(),
    year: integer().notNull(),
    percent: integer().notNull(),
    kind: text().notNull(),
    language: text().$type<Language>(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.year] }), index().on(t.year, t.percent)],
);

/** Lets the counter on someone's computer add numbers to their page for an hour, and nothing else. */
export const ticket = pgTable(
  "ticket",
  {
    /** Only a hash, so reading this table doesn't let anyone use one. */
    hash: text().primaryKey(),
    userId: owner(),
    expiresAt: at("expires_at").notNull(),
    startedAt: at("started_at"),
    /** How many chats the counter sent. Empty until it's finished. */
    found: integer(),
  },
  (t) => [index().on(t.userId)],
);
