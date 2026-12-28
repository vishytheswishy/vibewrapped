# vibewrapped

Your year with coding agents, told as a series of stories, and how cooked you are at the end of it. Works with
Codex, Claude Cowork, Claude Code, OpenCode and Antigravity.

There's nothing to install. Sign in and press Open Claude or Open Codex. It opens with one message already typed: press
Return, say yes if it asks, and your story starts in the browser.

## What leaves your computer

Only numbers. The message asks your agent to run one command, `curl -fsSL https://wrappedvibes.com/count | sh -s <code>`.
That runs a [counter](collector/main.ts) on your computer that reads the chats your apps already saved, prints a receipt,
and sends the counts to your page. The code works for an hour and only for adding numbers. The chats themselves are never
uploaded, and your agent is asked not to open them.

The counter runs on Node 20 or newer. Without that, it downloads Bun into a temporary folder, checks it, and removes it
afterwards.

You can also pick a folder yourself. Then the page counts inside your browser tab and sends nothing until you press Send.

What it sends: session times, token counts by model, uses of tools in 12 fixed groups, seconds per activity, how many lines, which
public programming languages those lines were in, how often you cut in, used plan mode, had approvals off or wrote a long prompt, and how often you used each word on
[a fixed public list](src/lib/vocabulary.ts), swears included. Session IDs are hashed. Any model or tool that isn't on a list
of public names is sent as "other", and lines in a language that isn't on the list are sent without one.

Prompts, replies, code, commands, file paths, and branch and project names never leave.

The server refuses any field it doesn't know. A story is private until its owner makes a link, the link shows only
the cards they pick, and it stops working when they turn it off. Deleting an account deletes everything in it.

Signing in with GitHub also reads your username and this year's contribution total. The sign-in keys are thrown away.

## The leaderboard

`/leaderboard` is public, and everyone on it asked to be. It ranks the percentage below, for people whose agents write
code. Everyone counts their own logs on their own computer, so treat it
as bragging and not as proof.

## How the percentage works

100% cooked is as much code as the middle one of 17 known engineers added in the year before Opus 4.5. By the same count,
Linus Torvalds is 20% cooked.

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

## The types

You can be several. Your card shows the three habits that stand out most, strongest first. A few of them:

- **Slop Cannon:** a lot of code, sent with approvals off, and you hardly ever hit stop. That's what the logs show. We
  can't see whether someone reviewed it on GitHub later.
- **Claude Abooser** (or Codex): you stop it and swear at it a lot.
- **Tokenmaxxer, Agentmaxxer:** a lot of output, or a lot of subagents.
- **Yapmaxxer:** a lot of your prompts run 40 words or more. Pastes over 1,000 characters don't count.
- **Certified Larper:** nothing stood out.

The rest are in [`src/lib/story.ts`](src/lib/story.ts).

## You against the metas

The "you vs. the metas" card uses a second panel: 14 people building this year, up to December 27, 2026. If you signed in
with GitHub it compares the contribution total on everyone's profile, which includes private work for people who show it.
Otherwise it compares lines a day by the rules above. It has no part in your percentage.

`scripts/legends.ts`, `scripts/today.ts <folder>` and `scripts/contributions.ts` measure the panels again, with a
`GH_TOKEN`. The other comparisons, such as books and work weeks, are in [`src/lib/human.ts`](src/lib/human.ts).

## How sessions are counted

- **Hours:** time between neighboring events in a session, leaving out gaps over 5 minutes. Overlapping sessions
  count once.
- **Tokens:** each Claude message and Codex response counts once, even when a fork or subagent log repeats it.
- **Prompts:** only what a person typed. Tool results, system messages and messages from other agents don't count.
- **Words:** only words on the list, and only in prompts up to 1,000 characters, so pasted text doesn't talk for you.
- **Lines:** only from edits that succeeded.
- **Minutes per app, model and activity:** shares of the same clock, so they add up to the headline. Sessions side by side
  split the time evenly. Within a session, models split it by tokens written and activities by what the
  agent was doing, going by its tools and shell commands. Commands are only sorted on your computer and never sent. Time with
  no tool in use is chatting.
- **Days:** your own time zone, split at midnight.

Claude Code and Cowork write the same kind of log, so they're counted as one app. Claude Code deletes old logs, so the story starts at the oldest session found and never claims a full year.

OpenCode keeps chats in a database, which is read a piece at a time. Its reasoning counts as tokens written. Lines
in a file it overwrote don't count, because nothing says what was there before. Antigravity doesn't record which model
answered or how many tokens it used, so only its time, prompts, tools and lines count.

## Browsers

The one-press way works in any browser on a Mac or Linux. On Windows you pick the folder.

For picking a folder, Chrome and Edge read every app. Safari skips the hidden folders that Cowork and Antigravity use, so the page sends those
people to Chrome. Phones can play and share a story but can't make one, because the chats are on your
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

| Command                               | What it does                                                                                      |
| ------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `bun run check`                       | Lint, types and tests                                                                             |
| `bun run build && bun scripts/e2e.ts` | Signs in, runs the counter, picks folders, sends, shares and deletes in a real browser, all local |

Sign-in callback URLs are `<site>/api/auth/callback/github`, `/google` and `/chatgpt`. ChatGPT sign-in needs
[OpenAI's approval](https://developers.openai.com/siwc/website). There is no Claude sign-in, because
[Anthropic doesn't allow it](https://code.claude.com/docs/en/legal-and-compliance) for third-party apps.

## Thanks

The storytelling owes everything to Spotify Wrapped, and the useful advice on the patch notes card to Y Combinator's
[Paxel](https://paxel.ycombinator.com). Neither is affiliated with this project.

## License

[MIT](LICENSE). The fonts in `assets/fonts` are under the SIL Open Font License, and the logos belong to their owners.
