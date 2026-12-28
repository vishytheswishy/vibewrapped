import { z } from "zod";
import { YEAR } from "./site.ts";

/** Sign-in waits for this, so it gives up quickly. The story then uses lines instead. */
const PATIENCE_MS = 5_000;

const answer = z.object({
  data: z.object({
    viewer: z.object({
      login: z.string(),
      contributionsCollection: z.object({
        contributionCalendar: z.object({ totalContributions: z.int() }),
      }),
    }),
  }),
});

/** Someone's username and contributions this year, read with the key their sign-in just gave us. */
export async function githubYear(
  token: string,
): Promise<{ login: string; contributions: number } | null> {
  const range = `from:"${YEAR}-01-01T00:00:00Z",to:"${YEAR}-12-31T23:59:59Z"`;
  try {
    const response = await fetch("https://api.github.com/graphql", {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "user-agent": "vibewrapped" },
      body: JSON.stringify({
        query: `{viewer{login contributionsCollection(${range}){contributionCalendar{totalContributions}}}}`,
      }),
      signal: AbortSignal.timeout(PATIENCE_MS),
    });
    const { viewer } = answer.parse(await response.json()).data;
    const { totalContributions } = viewer.contributionsCollection.contributionCalendar;
    return { login: viewer.login, contributions: totalContributions };
  } catch {
    return null;
  }
}
