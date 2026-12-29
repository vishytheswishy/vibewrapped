/**
 * Counts the chats on this computer and sends the counts to one person's page.
 * `/count` downloads and runs this. It never prints anything out of a chat.
 */
import { opened, type Step } from "../src/lib/wire.ts";
import { logsHere } from "./disk.ts";
import { read } from "./read.ts";
import { receipt } from "./receipt.ts";
import { post, send } from "./send.ts";

const [site, code] = process.argv.slice(2);

async function main(): Promise<void> {
  const headers = { authorization: `Bearer ${code}` };
  const tell = (step: Step) => post(`${site}/api/ticket`, step, headers);
  const { name, year } = opened.parse(await (await tell({ state: "started" })).json());
  console.log(`Counting your ${year} for ${name}'s page. The chats stay on this computer.`);

  const survey = await read(await logsHere(), { year, exclude: [] });
  const sessions = survey.finish();
  await send(`${site}/api/upload`, sessions, year, headers);
  await tell({ state: "done", found: sessions.length });

  if (sessions.length === 0) {
    console.log(`There are no chats from ${year} on this computer, so nothing was sent.`);
    return;
  }
  console.log(["", "This is everything that was sent:", ...receipt(sessions)].join("\n  "));
  if (survey.unread.length > 0) console.log(`\nFiles it couldn't open: ${survey.unread.length}`);
  if (survey.linesSkipped > 0)
    console.log(`\nLog entries it couldn't read: ${survey.linesSkipped}`);
  console.log("\nDone. Go back to your browser: your story is playing there.");
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "That didn't work. Try again.");
  process.exitCode = 1;
});
