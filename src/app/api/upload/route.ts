import { db } from "../../../db/index.ts";
import { auth } from "../../../lib/auth.ts";
import { codeIn } from "../../../lib/bearer.ts";
import { SITE_URL } from "../../../lib/site.ts";
import { saveUpload, TooManySessions } from "../../../lib/store.ts";
import { ticketOf } from "../../../lib/tickets.ts";
import { upload } from "../../../lib/wire.ts";

/** Vercel stops a request at 4.5 MB. */
const MOST_BYTES = 4_000_000;

const refuse = (status: number, message: string) => Response.json({ message }, { status });

export async function POST(request: Request): Promise<Response> {
  const code = codeIn(request);
  // A cookie travels with requests other sites make, so one only counts from our own page.
  if (!code && request.headers.get("origin") !== new URL(SITE_URL).origin)
    return refuse(403, "Send your numbers from your own page.");
  const userId = code
    ? (await ticketOf(db, code))?.userId
    : (await auth.api.getSession({ headers: request.headers }))?.user.id;
  if (!userId)
    return refuse(
      401,
      code
        ? "That code has run out. Reload your page for a new one."
        : "You're signed out. Sign in and try again.",
    );
  if (Number(request.headers.get("content-length")) > MOST_BYTES)
    return refuse(413, "That upload is too large.");

  const text = await request.text();
  if (text.length > MOST_BYTES) return refuse(413, "That upload is too large.");
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return refuse(400, "That upload isn't JSON.");
  }
  const body = upload.safeParse(json);
  if (!body.success) {
    const [issue] = body.error.issues;
    // Say where, not what: the value could be the very thing that shouldn't be here.
    return refuse(400, `The upload has a problem at ${issue?.path.join(".") || "the top level"}.`);
  }
  try {
    await saveUpload(db, userId, body.data);
  } catch (error) {
    if (error instanceof TooManySessions)
      return refuse(413, "This account already holds as many sessions as we can keep.");
    throw error;
  }
  return Response.json({ sessions: body.data.sessions.length });
}
