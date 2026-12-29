import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { db } from "../../db/index.ts";
import { LINUS } from "../../lib/legends.ts";
import { YEAR } from "../../lib/site.ts";
import { leaders } from "../../lib/store.ts";
import { FEWEST_CONTRIBUTIONS } from "../../lib/today.ts";
import { n } from "../../story/words.ts";

export const metadata: Metadata = {
  title: "Leaderboard",
  description: "The most cooked people on the internet, ranked by GitHub contributions.",
};

export default async function LeaderboardPage() {
  await connection();
  const board = await leaders(db, YEAR);
  return (
    <main className="page board">
      <h1>Most cooked of {YEAR}</h1>
      <p>
        Ranked by GitHub contributions this year. For scale, Linus Torvalds was {LINUS}% cooked in
        the year before Opus 4.5.
      </p>
      <p>
        <Link className="button" href="/me">
          Get on the board
        </Link>
      </p>
      {board.length === 0 && <p>Nobody's here yet. First place is free.</p>}
      <ol className="leaderboard">
        {board.map(({ name, login, percent, kind, language, contributions }, i) => (
          <li key={`${login} ${name} ${percent}`}>
            <span className="rank">{i + 1}</span>
            <span className="name">
              {login ? (
                <a href={`https://github.com/${login}`} target="_blank" rel="noreferrer">
                  {name}
                </a>
              ) : (
                name
              )}
            </span>
            <strong className="percent">{n(percent)}%</strong>
            <span className="kind">{kind}</span>
            <span className="language">{language}</span>
            <span className="pace">{n(contributions)} contributions</span>
          </li>
        ))}
      </ol>
      <p>
        <small>
          Everyone here opted in. These are GitHub’s totals at the last sign-in or refresh,
          including private contributions when visible. The board lists up to 100 people with at
          least {FEWEST_CONTRIBUTIONS} contributions.
        </small>
      </p>
    </main>
  );
}
