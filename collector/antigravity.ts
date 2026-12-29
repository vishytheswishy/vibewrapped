import { z } from "zod";
import { activityFor } from "../src/lib/activities.ts";
import { toolFor } from "../src/lib/names.ts";
import { linesWith } from "./lines.ts";
import { linesAdded, type Survey } from "./survey.ts";

/** Some versions quote a value a second time. */
const words = z.string().transform((text) => {
  if (!text.startsWith('"')) return text;
  try {
    return z.string().catch(text).parse(JSON.parse(text));
  } catch {
    return text;
  }
});

/** Read only to count lines, pick a language and tell a test from a commit. */
const args = z
  .object({
    CommandLine: words.optional(),
    TargetFile: words.optional(),
    Path: words.optional(),
    CodeContent: words.optional(),
    Content: words.optional(),
    TargetContent: words.optional(),
    ReplacementContent: words.optional(),
    Overwrite: z
      .union([z.boolean(), z.string().transform((text) => /true/i.test(text))])
      .optional(),
  })
  .catch({});

const step = z.object({
  step_index: z.number(),
  source: z.string(),
  type: z.string(),
  created_at: z.iso.datetime({ offset: true }),
  content: z.string().nullish(),
  tool_calls: z.array(z.object({ name: z.string(), args })).nullish(),
});

/** The words someone typed, without the notes the app adds around them. */
const typed = (content: string) =>
  /<USER_REQUEST>([\s\S]*?)<\/USER_REQUEST>/.exec(content)?.[1] ?? content;

/** Lines a call adds. Nothing says what an overwritten file held before, so that's left out. */
function linesFrom(call: z.infer<typeof args>): number {
  if (call.ReplacementContent !== undefined)
    return linesAdded(call.TargetContent ?? "", call.ReplacementContent);
  const body = call.CodeContent ?? call.Content;
  return body === undefined || call.Overwrite ? 0 : linesAdded("", body);
}

/** Reads the transcript Antigravity keeps of each chat. It names no model and no tokens. */
export class AntigravityReader {
  constructor(readonly survey: Survey) {}

  async read(id: string, chunks: AsyncIterable<Uint8Array>): Promise<void> {
    const steps: z.infer<typeof step>[] = [];
    for await (const line of linesWith(chunks, ['"step_index"'])) {
      let json: unknown;
      try {
        json = JSON.parse(line);
      } catch {
        this.survey.linesSkipped += 1;
        continue;
      }
      const { data } = step.safeParse(json);
      if (data) steps.push(data);
      else this.survey.linesSkipped += 1;
    }
    for (const one of steps.toSorted((a, b) => a.step_index - b.step_index)) {
      const ms = Date.parse(one.created_at);
      if (!this.survey.inYear(ms)) continue;
      const session = this.survey.session("antigravity", id.toLowerCase(), "session");
      session.touch(ms);
      const calls = one.tool_calls ?? [];
      if (one.source === "USER_EXPLICIT") {
        const said = typed(one.content ?? "");
        if (said.trim()) session.prompt(ms, said);
      } else if (one.source === "MODEL" && one.type !== "PLANNER_RESPONSE" && calls.length === 0)
        session.ends(ms);
      for (const call of calls) {
        session.tool(call.name);
        session.starts(ms, activityFor(toolFor(call.name), call.args.CommandLine));
        session.committed(call.args.CommandLine ?? "");
        session.wrote(linesFrom(call.args), call.args.TargetFile ?? call.args.Path ?? "");
      }
    }
  }
}
