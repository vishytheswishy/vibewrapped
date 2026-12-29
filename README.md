# vibewrapped

Your year with coding agents, told as a series of stories, and how cooked you are at the end of it. Works with
Codex, Claude Cowork, Claude Code, OpenCode and Antigravity.

One click: sign in with GitHub and your year there plays, on a phone or a computer. Your agents' chats exist only on your
computer, so for hours, real token counts and your type, drop your home folder on the page. That needs no account to watch, and
nothing to install.

## Where the numbers come from

| Source      | What it gives                                                                         | Where it works     |
| ----------- | ------------------------------------------------------------------------------------- | ------------------ |
| Your chats  | Hours, tokens, spending, lines, words, night shifts, subagents, commits               | Only your computer |
| Your GitHub | Contributions, streak, days off, features and fixes, public lines, how cooked you are | Anywhere           |

Both end up in one story, on every device you sign in on.

GitHub tells us the size of your private work and nothing about it, so features and fixes there come from public commits.
When your agents' own commits cover more, the story uses those instead. The two are never added up.

Nothing asks an agent to do the counting, so there's no prompt to talk it into a better score. Someone who changes their own
files or the counter can still fake what comes from their computer. They can't change GitHub's count, so that's the only one
the percentage and the leaderboard use for people who sign in with it.

## What leaves your computer

Nothing, until you save. The page looks only [where those apps keep their chats](src/ui/folders.ts), counts inside your
browser tab, and shows what it would send. The chats themselves are never uploaded.

Rather use a terminal? Your page has one line for it, `curl -fsSL https://wrappedvibes.com/count | sh -s <code>`. It runs the
same [counter](collector/main.ts), sends the counts and prints a receipt. The code works for an hour and only for adding
numbers. It runs on Node 20 or newer. Without that, it downloads Bun into a temporary folder, checks it, and removes it
afterwards.

What saving sends: session times, token counts by model, uses of tools in 12 fixed groups, seconds per activity, how many
lines, which public programming languages those lines were in, how many commits built something, fixed something or did neither, how
often you cut in, used plan mode, had approvals off or wrote a long prompt, and how often you used each word on
[a fixed public list](src/lib/vocabulary.ts), swears included. Session IDs are hashed. Any model or tool that isn't on a list
of public names is sent as "other", and lines in a language that isn't on the list are sent without one.

Prompts, replies, code, commands, commit messages, file paths, and branch and project names never leave.

The server refuses any field it doesn't know. A story is private until its owner makes a link, the link shows only
the cards they pick, and it stops working when they turn it off. Deleting an account deletes everything in it.

Signing in with GitHub reads your username and the numbers in the table, once each time you sign in. The keys are thrown away.

## The leaderboard

`/leaderboard` is public, and everyone on it asked to be. It ranks people who sign in with GitHub by the percentage below.
GitHub does the counting, private work included. It counts commits, not whether they were any good.

## How the percentage works

100% cooked is 3,960 GitHub contributions in a year. That's the median of 17 well-known engineers from November 24, 2024 to
November 23, 2025, the year up to the day before Claude Opus 4.5 came out. By the same count, Linus Torvalds is 71% cooked.
Yours is this year's contributions, divided by that.

Without GitHub, it's the hours your agents worked, against a 40-hour week over the same days.

It's a joke with real numbers, so know what it leaves out:

- GitHub includes private work only for the engineers who chose to show it. Some of them already used AI that year.
- It's a count of contributions, not of effort. More isn't better.

## Tokens, lines and spending

- **Lines reviewed** is the most you could have checked before they landed: the lines written with approvals on. We can't
  see a review that happened later.
- **With only GitHub**, lines come from your public commits (the latest 100 in each of your 25 busiest repositories, without
  merges or commits over 2,000 lines) and from other people's public pull requests you reviewed. Tokens are then an estimate, 10
  a line. That's the size of the code, not what it cost to write, so it gets no dollars and no Top X%.
- **The dollars** are what your tokens cost at each model's list price. A subscription costs far less.
- **Top X%** compares your average month with 1,473 developers who track their spending on
  [Viberank](https://www.viberank.app/data) (CC BY 4.0). They spend more than most people, and it's one figure across every
  app, so read it as an estimate.
- Lines come only from an agent's edit tools, and edits over 2,000 lines are skipped, because those are mostly generated or
  pasted.

## The types

You can be several. Your card shows the three habits that stand out most, strongest first. A few of them:

- **Slop Cannon:** a lot of code, sent with approvals off, and you hardly ever hit stop. That's what the logs show. We
  can't see whether someone reviewed it on GitHub later.
- **Debugger:** nearly as many bugs fixed as features built, or more.
- **Claude Abooser** (or Codex): you stop it and swear at it a lot.
- **Tokenmaxxer, Agentmaxxer:** a lot of output, or a lot of subagents.
- **Yapmaxxer:** a lot of your prompts run 40 words or more. Pastes over 1,000 characters don't count.
- **Certified Larper:** nothing stood out.

The rest are in [`src/lib/story.ts`](src/lib/story.ts).

## You against the metas

The "you vs. the metas" card uses a second panel: 14 people building this year, up to December 27, 2026. If you signed in
with GitHub it compares the contribution total on everyone's profile. Otherwise it compares the lines you added a day with
what they added in public commits. It has no part in your percentage.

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

Chrome and Edge read every app from one drop of your home folder. Safari skips the hidden folders that Cowork and Antigravity
use, so the page sends those people to Chrome, or to the terminal line on a Mac or Linux.

A phone doesn't have your chats. It starts from GitHub, and shows the rest once you've added them from your computer.

## Run it

Needs [Bun](https://bun.sh) and Postgres.

```sh
bun install
cp .env.example .env.local     # add a secret and at least one sign-in provider
bun run db:migrate
bun run dev
```

`/demo` plays the whole story with invented data and needs no account.

| Command                               | What it does                                                                           |
| ------------------------------------- | -------------------------------------------------------------------------------------- |
| `bun run check`                       | Lint, types and tests                                                                  |
| `bun run build && bun scripts/e2e.ts` | Drops folders, plays, signs in, saves, shares and deletes in a real browser, all local |

Sign-in callback URLs are `<site>/api/auth/callback/github`, `/google` and `/chatgpt`. ChatGPT sign-in needs
[OpenAI's approval](https://developers.openai.com/siwc/website). There is no Claude sign-in, because
[Anthropic doesn't allow it](https://code.claude.com/docs/en/legal-and-compliance) for third-party apps.

## Thanks

The storytelling owes everything to Spotify Wrapped, and the useful advice on the patch notes card to Y Combinator's
[Paxel](https://paxel.ycombinator.com). Neither is affiliated with this project.

## License

[MIT](LICENSE). The fonts in `assets/fonts` are under the SIL Open Font License, and the logos belong to their owners.
