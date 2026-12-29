import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import { betterAuth } from "better-auth";
import { nextCookies } from "better-auth/next-js";
import { genericOAuth } from "better-auth/plugins";
import { headers } from "next/headers";
import { cache } from "react";
import { db } from "../db/index.ts";
import * as schema from "../db/schema.ts";
import { githubYear } from "./github.ts";
import { SITE_URL } from "./site.ts";

const env = process.env;
const pair = (id?: string, secret?: string) =>
  id && secret ? { clientId: id, clientSecret: secret } : undefined;
const github = pair(env.GITHUB_CLIENT_ID, env.GITHUB_CLIENT_SECRET);
const google = pair(env.GOOGLE_CLIENT_ID, env.GOOGLE_CLIENT_SECRET);
const chatgpt = pair(env.CHATGPT_CLIENT_ID, env.CHATGPT_CLIENT_SECRET);

export const providers = [
  github && { id: "github", name: "GitHub" },
  google && { id: "google", name: "Google" },
  chatgpt && { id: "chatgpt", name: "ChatGPT" },
].filter((provider) => provider !== undefined);
export type Provider = (typeof providers)[number];

/**
 * Signing in is all the site needs a provider for, so the keys it hands over aren't kept.
 * GitHub's is used once first, to read their year there.
 */
const withoutKeys = async <T extends { providerId?: string; accessToken?: string | null }>(
  account: T,
) => ({
  data: {
    ...account,
    ...(account.providerId === "github" &&
      account.accessToken &&
      (await githubYear(account.accessToken))),
    accessToken: null,
    refreshToken: null,
    idToken: null,
  },
});

export const auth = betterAuth({
  baseURL: SITE_URL,
  secret: env.BETTER_AUTH_SECRET,
  database: drizzleAdapter(db, { provider: "pg", schema }),
  socialProviders: { ...(github && { github }), ...(google && { google }) },
  user: { deleteUser: { enabled: true } },
  account: {
    accountLinking: { enabled: true, allowDifferentEmails: true },
    additionalFields: {
      login: { type: "string", required: false, input: false },
      github: { type: "json", required: false, input: false },
    },
  },
  databaseHooks: {
    account: { create: { before: withoutKeys }, update: { before: withoutKeys } },
  },
  plugins: [
    genericOAuth({
      config: chatgpt
        ? [
            {
              providerId: "chatgpt",
              name: "ChatGPT",
              ...chatgpt,
              discoveryUrl:
                env.CHATGPT_DISCOVERY_URL ??
                "https://auth.openai.com/.well-known/openid-configuration",
              requireIdTokenVerification: true,
              scopes: ["openid", "profile", "email"],
              tokenEndpointAuth: { method: "client_secret_basic" },
              // OpenAI may leave the email out. The account is keyed on `sub`, so an
              // address that can't receive mail stands in for it.
              mapProfileToUser: (profile) => ({
                email: profile.email ?? `${profile.sub}@chatgpt.invalid`,
                name: profile.name ?? "ChatGPT user",
              }),
            },
          ]
        : [],
    }),
    nextCookies(),
  ],
});

export const viewer = cache(async () => {
  const session = await auth.api.getSession({ headers: await headers() });
  return session?.user ?? null;
});
