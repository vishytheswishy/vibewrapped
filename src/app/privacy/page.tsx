import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Privacy",
  description: "What vibewrapped keeps about you, and how to delete it.",
};

export default function Privacy() {
  return (
    <main className="page">
      <h1>Privacy</h1>
      <p>
        Your chats stay on your computer. We keep the numbers, and you can delete them any time.
      </p>

      <h2>What stays on your computer</h2>
      <p>
        The counter never uploads chat transcripts, code, commands, commit messages, file names, or
        branch and project names. When you drop your home folder, the page looks only where Claude,
        Codex, OpenCode and Antigravity keep their chats, and counts them in your browser. Nothing
        is sent until you press Save or Send. A preview stores counts in this browser so you can
        sign in and save within an hour. The terminal command sends counts right away.
      </p>

      <h2>What we keep</h2>
      <ul>
        <li>
          Your name, email and profile picture, from the account you sign in with. We don't keep the
          keys that account gives us.
        </li>
        <li>Your IP address and browser name while you're signed in, to keep the account safe.</li>
        <li>
          Session times, counts of tokens, tools, lines and prompts, how long went to each kind of
          work, the AI models and programming languages you used, how often you cut in, had
          approvals off or wrote a long prompt, how many commits built or fixed something, and your
          time zone.
        </li>
        <li>
          When you sign in or refresh GitHub, we keep your username, contribution total, streak,
          days off, public commit counts by type, public additions, and additions on other people’s
          public pull requests you reviewed. We read public commit headlines to classify them and
          discard the text. We don’t request access to private repositories. Your calendar can
          include private contribution counts if you show them.
        </li>
        <li>
          Counts of words, swears and phrases from fixed public lists. We save phrase IDs and how
          often each appeared, started a prompt or was the whole prompt. These counts can reveal
          that you sent a short phrase such as “ship it” on its own. Other repeating combinations
          stay in the local preview. We also count short prompts and prompts with question marks.
        </li>
      </ul>

      <h2>Who sees it</h2>
      <p>
        Only you, until you make a link. Then anyone with the link sees your name and the cards you
        picked, until you turn it off. Prompt patterns are off by default. The{" "}
        <Link href="/leaderboard">leaderboard</Link> is also your choice. It shows everyone your
        name, GitHub link, percentage, type, top language and GitHub contributions, until you take
        yourself off. We don't sell anything, show ads or track you.
      </p>
      <p>
        If you link another GitHub account, either login opens the same story. The most recent
        GitHub login supplies your stats and, if you joined the leaderboard, your public GitHub
        link.
      </p>
      <p>
        The site runs on Vercel and its database on Neon, both in the United States. They store it
        for us.
      </p>

      <h2>Deleting it</h2>
      <p>
        Press Delete account on <Link href="/me">your page</Link>. It removes everything above right
        away.
      </p>
      <p>
        Questions? Find us at{" "}
        <a href="https://github.com/vishytheswishy" target="_blank" rel="noreferrer">
          github.com/vishytheswishy
        </a>
        .
      </p>
      <p>
        <Link href="/">Back to vibewrapped</Link>
      </p>
    </main>
  );
}
