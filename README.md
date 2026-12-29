# vibewrapped

Your year with coding agents, told as a series of stories, and how cooked you are at the end of it. Works with
Codex, Claude Cowork, Claude Code, OpenCode and Antigravity.

Sign in with GitHub to play your year on a phone or a computer. Your agents' chats exist only on your
computer, so for hours, real token counts and your type, drop your home folder on the page. That needs no account to watch, and
nothing to install.

## Where the numbers come from

| Source      | What it gives                                                                         | Where it works     |
| ----------- | ------------------------------------------------------------------------------------- | ------------------ |
| Your chats  | Hours, tokens, spending, lines, words, recurring phrases, subagents, commits          | Only your computer |
| Your GitHub | Contributions, streak, days off, features and fixes, public lines, how cooked you are | Anywhere           |

Both end up in one story on every device you sign in on. On [your page](https://wrappedvibes.com/me),
check the dates, chats, prompts, tokens and lines for each app. Add chats from each computer you used.
Recounting an existing session replaces its earlier counts when the copy is at least as recent.

The same page shows your GitHub username. Use **Refresh or switch GitHub** to refresh the count or link another login.
Both logins then open the same story. The last GitHub login supplies the stats and any public leaderboard link.

GitHub's calendar includes private contributions when visible. We classify public commit headlines and discard the text.
The feature/fix split uses whichever source yields more classified commits. Adding the two would count some commits twice.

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

Saving sends session times, token counts by model, uses of tools in 12 fixed groups, seconds per activity, how many
lines, which public programming languages those lines were in, how many commits built something, fixed something or did neither, how
often you cut in, used plan mode, had approvals off or wrote a long prompt, and how often you used each word on
[a fixed public list](src/lib/vocabulary.ts), swears included. Session IDs are hashed. Any model or tool that isn't on a list
of public names is sent as "other", and lines in a language that isn't on the list are sent without one.

The counter never sends raw prompts, replies, code, commands, commit messages, file paths or project names.

### Prompt patterns

The counter looks for repeated sequences of two to five words (n-grams). It counts a phrase once per prompt, even
when repeated, and tracks how often it started a prompt or was the whole message. It skips commands, long pastes,
code blocks, links and paths. The signature phrase needs at least three prompts. Longer and standalone phrases get
more weight. Shorter versions of an already selected phrase drop out. Rankings and opening lines skip filler
such as “can you” and “we want”. We keep words in place, so “can you ship it?” counts toward “ship it”
without counting as an opening or a standalone “ship it”.

Only IDs from a [fixed public phrase list](src/lib/phrases.ts) and their counts can be saved. This can reveal
that you sent a phrase such as “ship it” on its own. Extra combinations appear only during a local scan.
The story also counts prompts with at most three words and those containing question marks. Older uploads have
no word order, so you need to recount those chats to include them. The prompt card is private by default.

The comparison uses your two apps with the most eligible prompts. Each needs at least 50 eligible prompts and
five matches. A difference of at least 1.5× in the share of prompts containing the phrase gets a callout.

The server refuses any field it doesn't know. A story is private until its owner makes a link, the link shows only
the cards they pick, and it stops working when they turn it off. Deleting an account deletes everything in it.

Signing in with GitHub reads your username and the numbers in the table, once each time you sign in. The keys are thrown away.

## The leaderboard

`/leaderboard` is public, and everyone on it asked to be. It ranks people who sign in with GitHub by the percentage below.
The board uses the last visible GitHub contribution total and requires at least 100 contributions.

## How the percentage works

100% cooked is 3,960 GitHub contributions in a year. That's the median of 17 well-known engineers from November 24, 2024 to
November 23, 2025, the year up to the day before Claude Opus 4.5 came out. By the same count, Linus Torvalds is 71% cooked.
Yours is this year's contributions, divided by that.

Below 100 contributions or without GitHub, the score compares agent hours to a 40-hour week over the same span, with a 30-day minimum.

It's a joke with real numbers, so know what it leaves out:

- GitHub includes private work only for the engineers who chose to show it. Some of them already used AI that year.
- It's a count of contributions, not of effort. More isn't better.

## Tokens, lines and spending

- **Tokens logged** add up fresh input, cache writes, cache reads and output across the available logs. Helper agents
  and background usage count too. Apps without usage records contribute no tokens.
- **Lines written** include additions in edits and shell diffs. When a shell reports no diff, the counter recognizes
  literal writes to code files with `cat` and `tee`. It reports this portion separately because overwrites can include
  unchanged lines. Individual chat edits over 2,000 lines are excluded. These counts include work that was never committed.
- **Reviewed PR lines** count additions on other people's public pull requests you reviewed, once per PR.
  GitHub cannot say which lines you read.
- **Public additions** come from non-merge commits you authored on public default branches. Large changes count.
  The counter follows history and review pages, deduplicates commits across forks, and marks partial totals with `+`.
  Sign-in allows eight seconds, up to 100 repositories, 25 requests for history and 25 review pages.
- **Estimated code tokens** use 10 tokens per public addition when you have only GitHub data. This approximates code
  size. Only chat logs can supply token usage, cost estimates and a spending comparison.
- **The dollars** are what your tokens cost at each model's list price. A subscription costs far less.
- **Top X%** compares your average month with 1,473 developers who track their spending on
  [Viberank](https://www.viberank.app/data) (CC BY 4.0). They spend more than most people, and it's one figure across every
  app, so read it as an estimate.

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
