# vibewrapped

Your year with coding agents, told as a series of stories, and how cooked you are at the end of it. Works with
Codex, Claude Cowork and Claude Code.

There's nothing to install. Sign in, pick the folder your app keeps its chats in, check the numbers, and press play.

## What leaves your computer

Only numbers. The page reads the folder inside your browser tab, shows you everything it counted, and sends that when
you press Send. The chats themselves are never uploaded.

What it sends: session times, token counts by model, tool counts in 12 fixed groups, how many lines and commits, which
public programming languages those lines were in, how often you said please, and how often you used each word on
[a fixed public list](src/lib/vocabulary.ts), swears included. Session IDs are hashed. Any model or tool that isn't on a list
of public names is sent as "other", and lines in a language that isn't on the list are sent without one.

Prompts, replies, code, commands, file paths, and branch and project names never leave.

The server refuses any field it doesn't know. A story is private until its owner makes a link, the link shows only
the cards they pick, and it stops working when they turn it off. Deleting an account deletes everything in it.

## How the percentage works

100% cooked is one famous engineer working by hand.

The panel is 17 well-known engineers. For each, we counted lines added in public, non-merge commits on default
branches from November 24, 2024 to November 23, 2025, the year up to the day before Claude Opus 4.5 came out. The
median is 66,645 lines. Your percentage is the lines your agents added, divided by what that median comes to over
the same number of days, with a minimum of 30.

If your agents wrote fewer than 500 lines of code, the engineers sit this one out. Your percentage is then the hours
your agents worked, against a 40-hour week over the same days.

It's a joke with real numbers, so know what it leaves out:

- It sees only the panel's public work. Some of them already used AI that year.
- Commits and edits over 2,000 added lines are skipped for everyone, because those are mostly generated or pasted.
- Only an agent's edit tools count. Files it writes through the shell don't, so your lines are on the low side.
- More lines isn't better code.

The current meta card uses a second panel: people building this year, from January 1 to December 27, 2026, by the
same rules, with the language most of their lines were in. It has no part in your percentage. Your side counts every
line your agents wrote and theirs only public commits, so read it as a yardstick and not a ranking.

`GH_TOKEN=… bun scripts/legends.ts` and `GH_TOKEN=… bun scripts/today.ts <folder>` measure the panels again. The other comparisons, such as novels and work weeks,
are in [`src/lib/human.ts`](src/lib/human.ts).

## How sessions are counted

- **Hours:** time between neighboring events in a session, leaving out gaps over 5 minutes. Overlapping sessions
  count once.
- **Tokens:** each Claude message and Codex response counts once, even when a fork or subagent log repeats it.
- **Prompts:** only what a person typed. Tool results, system messages and messages from other agents don't count.
- **Words:** only words on the list, and only in prompts up to 1,000 characters, so pasted text doesn't talk for you.
- **Lines and commits:** only from edits and commands that succeeded.
- **Days:** your own time zone, split at midnight.

Claude Code and Cowork write the same kind of log, so they're counted as one app. Claude Code deletes old logs, so the story starts at the oldest session found and never claims a full year.

## Browsers

Chrome and Edge read all three apps. Safari reads Codex and Claude Code, but skips the hidden folder Cowork uses, so the
page sends Cowork users to Chrome. Phones can play and share a story but can't make one, because the chats are on your
computer.

## Run it

Needs [Bun](https://bun.sh) and Postgres.

```sh
bun install
cp .env.example .env.local     # add a secret and at least one sign-in provider
bun run db:migrate
bun run dev
```

`/demo` plays the whole story with invented data and needs no account.

| Command                               | What it does                                                                    |
| ------------------------------------- | ------------------------------------------------------------------------------- |
| `bun run check`                       | Lint, types and tests                                                           |
| `bun run build && bun scripts/e2e.ts` | Signs in, picks folders, sends, shares and deletes in a real browser, all local |

Sign-in callback URLs are `<site>/api/auth/callback/github`, `/google` and `/chatgpt`. ChatGPT sign-in needs
[OpenAI's approval](https://developers.openai.com/siwc/website). There is no Claude sign-in, because
[Anthropic doesn't allow it](https://code.claude.com/docs/en/legal-and-compliance) for third-party apps.

## Thanks

The storytelling owes everything to Spotify Wrapped, and the useful advice on the patch notes card to Y Combinator's
[Paxel](https://paxel.ycombinator.com). Neither is affiliated with this project.
