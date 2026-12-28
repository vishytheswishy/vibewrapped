import { db } from "../../../db/index.ts";
import { codeIn } from "../../../lib/bearer.ts";
import { YEAR } from "../../../lib/site.ts";
import { finishTicket, startTicket, ticketOf } from "../../../lib/tickets.ts";
import { type Opened, step } from "../../../lib/wire.ts";

const expired = () =>
  Response.json(
    { message: "That code has run out. Reload your page for a new one." },
    { status: 401 },
  );

/** The page asks this while it waits. */
export async function GET(request: Request): Promise<Response> {
  const code = codeIn(request);
  const ticket = code && (await ticketOf(db, code));
  return ticket ? Response.json(ticket.progress) : expired();
}

/** The counter says it has started, or finished. */
export async function POST(request: Request): Promise<Response> {
  const code = codeIn(request);
  const ticket = code && (await ticketOf(db, code));
  if (!ticket) return expired();
  const body = step.safeParse(await request.json().catch(() => null));
  if (!body.success) return Response.json({ message: "That isn't a step." }, { status: 400 });
  if (body.data.state === "started") await startTicket(db, code);
  else await finishTicket(db, code, body.data.found);
  return Response.json({ name: ticket.name, year: YEAR } satisfies Opened);
}
