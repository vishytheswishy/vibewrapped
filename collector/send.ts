import { refusal, type SessionSample } from "../src/lib/wire.ts";
import { uploadsOf } from "./receipt.ts";

/** Posts something to the site. Throws with a sentence fit to show if it refuses. */
export async function post(
  url: string,
  body: unknown,
  headers: Record<string, string> = {},
): Promise<Response> {
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  }).catch(() => null);
  if (!response) throw new Error("Couldn't reach the site. Check your connection and try again.");
  if (response.ok) return response;
  const { data } = refusal.safeParse(await response.json().catch(() => null));
  throw new Error(data?.message ?? "The site refused the numbers. Try again in a minute.");
}

export async function send(
  url: string,
  sessions: SessionSample[],
  year: number,
  headers?: Record<string, string>,
): Promise<void> {
  for (const body of uploadsOf(sessions, year)) await post(url, body, headers);
}
