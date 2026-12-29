import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { db } from "../../db/index.ts";
import { auth, providers, viewer } from "../../lib/auth.ts";
import { SITE_URL, YEAR } from "../../lib/site.ts";
import { githubOf, isLeader, shareOf, storyOf } from "../../lib/store.ts";
import { APPS, SCENE_NAMES, type SceneId, type Story, scenesIn } from "../../lib/story.ts";
import { FEWEST_CONTRIBUTIONS } from "../../lib/today.ts";
import { count, date, n, receiptRows, standing } from "../../story/words.ts";
import { AddChats } from "../../ui/AddChats.tsx";
import { computerOf } from "../../ui/agent.ts";
import { PromptBreakdown } from "../../ui/PromptBreakdown.tsx";
import { ShareRow } from "../../ui/Share.tsx";
import { postText } from "../../ui/share.ts";
import { joinBoard, leaveBoard, removeNumbers, share, unshare } from "./actions.ts";
import { Copy, DeleteAccount, LinkAccount, SignOut } from "./controls.tsx";
import { Save } from "./save.tsx";

export const metadata: Metadata = { title: "Your year", robots: { index: false } };

/** Private by default. The owner can add these cards to their link. */
const PRIVATE: SceneId[] = ["notes", "phrases"];

/** The three numbers from the receipt card, and where the spending lands. */
function Tally({ receipt }: { receipt: NonNullable<Story["receipt"]> }) {
  const { estimated, spend, inferred, partial, reviewsPartial } = receipt;
  return (
    <>
      <dl className="tally">
        {receiptRows(receipt).map(({ label, value }) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      {spend && <p>{standing(spend)}</p>}
      {estimated && receipt.tokens !== null && (
        <p>About 10 tokens per line of public code. Add chats for agent token usage.</p>
      )}
      {inferred ? (
        <p className="fine">
          Includes {n(inferred)} lines from shell writes without a diff. Rewrites can include
          unchanged lines.
        </p>
      ) : null}
      {receipt.reviewed !== null && (
        <p className="fine">
          Reviewed PR lines count additions in other people’s public pull requests you reviewed on
          GitHub.
        </p>
      )}
      {(partial || reviewsPartial) && <p>Figures marked + cover only the part GitHub returned.</p>}
    </>
  );
}

function Coverage({ story }: { story: Story }) {
  const older = story.coverage.reduce((n, app) => n + app.oldPrompts, 0);
  if (!story.intro || !story.time) return null;
  return (
    <>
      <p>
        {count(story.time.sessions, "chat")} · {date(story.intro.first)} – {date(story.intro.last)}{" "}
        · {count(story.time.prompts, "prompt")}
      </p>
      <details className="sources">
        <summary>See exact counts by app</summary>
        {story.coverage.map(
          ({ app, first, last, sessions, prompts, tokens, cached, output, lines, inferred }) => (
            <div className="source" key={app}>
              <div>
                <strong>{APPS[app]}</strong> · {date(first)}
                {first !== last && ` – ${date(last)}`}
              </div>
              <div>
                {count(sessions, "chat")} · {count(prompts, "prompt")} · {count(lines, "line")}
              </div>
              <div>{tokens === null ? "No token records" : count(tokens, "token")}</div>
              {tokens !== null && (
                <div className="fine">
                  {n(tokens - cached - output)} fresh input and cache writes · {n(cached)} cache
                  reads · {n(output)} output
                </div>
              )}
              {inferred > 0 && (
                <div className="fine">
                  {count(inferred, "line")} from shell writes without a diff
                </div>
              )}
            </div>
          ),
        )}
        <p className="fine">
          Usage includes helper agents and cache reads. Deleted logs and chats on computers you
          haven’t added are missing.
        </p>
      </details>
      {story.phrases && (
        <details className="sources pattern-details">
          <summary>See your prompt patterns</summary>
          <PromptBreakdown patterns={story.phrases} />
          <p className="fine">
            We count each phrase once per prompt. We skip code, links and prompts over 1,000
            characters.
          </p>
        </details>
      )}
      {older > 0 && (
        <p className="update-counts">
          {count(older, "prompt")} from earlier uploads {older === 1 ? "has" : "have"} no phrase
          counts. <a href="#chats">Recount those chats</a> to get your signature phrases and include
          shell edits.
        </p>
      )}
    </>
  );
}

function GitHubSource({
  profile,
  linked,
  onBoard,
}: {
  profile: Awaited<ReturnType<typeof githubOf>>;
  linked: boolean;
  onBoard: boolean;
}) {
  if (!linked) return null;
  const github = profile?.github;
  return (
    <div className="github-source">
      {github && profile.login ? (
        <>
          <p>
            <strong>@{profile.login}</strong> · {count(github.contributions, "GitHub contribution")}{" "}
            as of {date(github.asOf ?? profile.updatedAt.toISOString().slice(0, 10))}
          </p>
          {github.contributions < FEWEST_CONTRIBUTIONS && (
            <p className="fine">
              Only {n(github.contributions)} contributions are visible here. Check which account you
              used. Below {FEWEST_CONTRIBUTIONS}, your score uses agent hours.
            </p>
          )}
          {github.lines?.shipped != null && (
            <p className="fine">
              {n(github.lines.shipped)}
              {github.lines.partial ? "+" : ""} public additions. Private work can appear in the
              calendar total, but GitHub keeps its code private.
            </p>
          )}
          {!github.asOf && (
            <p className="fine">
              This older count skipped large commits and some history. Refresh GitHub to include
              them.
            </p>
          )}
        </>
      ) : (
        <p>GitHub didn’t return a calendar for this account. Refresh it to try again.</p>
      )}
      {providers.some((p) => p.id === "github") && (
        <details>
          <summary>Refresh or switch GitHub</summary>
          <p className="fine">
            Choose the same account to refresh it, or link another as a sign-in to this story. Your
            chats stay together. Only the last GitHub account you use supplies the stats
            {onBoard ? " and your public leaderboard link" : ""}.
          </p>
          <LinkAccount id="github" name="GitHub" label="Choose GitHub account" />
        </details>
      )}
    </div>
  );
}

export default async function MePage({ searchParams }: PageProps<"/me">) {
  const person = await viewer();
  if (!person) redirect("/");
  const params = await searchParams;
  if (params.save)
    return (
      <main className="page">
        <h1>One second</h1>
        <Save year={YEAR} />
      </main>
    );
  const guess = computerOf((await headers()).get("user-agent") ?? "");
  const [story, link, onBoard, accounts, profile] = await Promise.all([
    storyOf(db, person.id, YEAR),
    shareOf(db, person.id, YEAR),
    isLeader(db, person.id, YEAR),
    auth.api.listUserAccounts({ headers: await headers() }),
    githubOf(db, person.id),
  ]);
  const linked = new Set(accounts.map((account) => account.providerId));
  const github = <GitHubSource profile={profile} linked={linked.has("github")} onBoard={onBoard} />;
  const addChats = (
    <>
      {params.recount && (
        <p role="alert">
          Your browser didn’t keep the counts during sign-in. Choose the folder again to save them.
        </p>
      )}
      <AddChats year={YEAR} site={SITE_URL} guess={guess} />
    </>
  );
  const chosen =
    link?.scenes ?? (story ? scenesIn(story) : []).filter((one) => !PRIVATE.includes(one));

  return (
    <main className="page">
      {params.linkFailed && (
        <p role="alert">
          {params.error === "account_already_linked_to_different_user"
            ? "That account already has a separate story. Sign in with it separately to see it."
            : "The account didn’t connect. Your saved chats are still here."}
        </p>
      )}
      {story ? (
        <>
          <h1>Your {YEAR} is ready</h1>
          <div className="actions">
            <Link className="button" href="/me/story">
              Play it
            </Link>
            <a className="button quiet" href="/api/poster" download={`vibewrapped-${YEAR}.png`}>
              Download the poster
            </a>
          </div>
          {story.receipt && <Tally receipt={story.receipt} />}
          <Coverage story={story} />
          {github}
          <section id="sharing">
            <h2>Share it</h2>
            <ShareRow
              scene="cooked"
              share={{
                year: YEAR,
                text:
                  link && !chosen.includes("cooked")
                    ? `My ${YEAR} with agents, vibewrapped.`
                    : postText(story),
                url: link ? `${SITE_URL}/s/${link.slug}` : undefined,
              }}
            />
            <p>
              {link
                ? "Anyone with this link can watch the cards you picked, with your name on them."
                : "It's private until you make a link. The link shows your name and only the cards you pick."}
            </p>
            {link && <Copy text={`${SITE_URL}/s/${link.slug}`} label="Copy link" />}
            <form action={share}>
              <fieldset>
                <legend>Cards on the link</legend>
                {scenesIn(story).map((scene) => (
                  <label key={scene}>
                    <input
                      type="checkbox"
                      name="scene"
                      value={scene}
                      defaultChecked={chosen.includes(scene)}
                    />
                    {SCENE_NAMES[scene]}
                  </label>
                ))}
              </fieldset>
              <div className="actions">
                <button type="submit" className="button">
                  {link ? "Save cards" : "Make a link"}
                </button>
                {link && (
                  <button type="submit" className="button quiet" formAction={unshare}>
                    Turn off the link
                  </button>
                )}
              </div>
            </form>
          </section>
          {(onBoard || story.cooked?.basis === "github") && (
            <section>
              <h2>Leaderboard</h2>
              <p>
                {onBoard
                  ? "You're on the public leaderboard. It updates when you add more."
                  : `Go up against everyone else, in public. It shows your name${linked.has("github") ? ", GitHub link" : ""}, how cooked you are, your type, your top language and your GitHub contributions.`}{" "}
                <Link href="/leaderboard">See the leaderboard</Link>
              </p>
              <form action={onBoard ? leaveBoard : joinBoard}>
                <button type="submit" className="button quiet">
                  {onBoard ? "Take me off" : "Put me on the leaderboard"}
                </button>
              </form>
            </section>
          )}
          <section id="chats">
            <h2>{story.time ? "Add more" : "Add your chats"}</h2>
            <p>
              {story.time
                ? "New chats since, or another computer? Do it again there. The same chat never counts twice."
                : "So far this is only GitHub. Add your chats to see hours, logged tokens, signature phrases and more types."}
            </p>
            {addChats}
          </section>
        </>
      ) : (
        <>
          <h1>Get your {YEAR}</h1>
          {github}
          <div id="chats">{addChats}</div>
        </>
      )}
      <section>
        <h2>Account</h2>
        <p>Signed in as {person.name}.</p>
        <div className="actions">
          {providers
            .filter(({ id }) => !linked.has(id))
            .map((provider) => (
              <LinkAccount key={provider.id} {...provider} />
            ))}
          <SignOut />
          {story?.time && (
            <form action={removeNumbers}>
              <button type="submit" className="button quiet">
                Delete my numbers
              </button>
            </form>
          )}
          <DeleteAccount />
        </div>
      </section>
    </main>
  );
}
