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

      <h2>What we never get</h2>
      <p>
        Prompts, replies, code, commands, commit messages, file names, and branch and project names.
        When you drop your home folder, the page looks only where Claude, Codex, OpenCode and
        Antigravity keep their chats, and counts them in your browser. Nothing is sent until you
        press Save or Send. While you sign in to save, the counts wait in your browser for up to an
        hour. The terminal line does the same counting on your computer and sends the counts right
        away.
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
          If you sign in with GitHub, your username, and from this year your contribution total,
          longest streak, days off, how many public commits built or fixed something, and how many
          lines you added or reviewed in public. We read them when you sign in.
        </li>
        <li>How often you used each word on a fixed list of everyday words and swears.</li>
      </ul>

      <h2>Who sees it</h2>
      <p>
        Only you, until you make a link. Then anyone with the link sees your name and the cards you
        picked, until you turn it off. The <Link href="/leaderboard">leaderboard</Link> is also your
        choice. It shows everyone your name, GitHub link, percentage, type, top language and GitHub
        contributions, until you take yourself off. We don't sell anything, show ads or track you.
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
