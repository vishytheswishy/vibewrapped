import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { db } from "../../db/index.ts";
import { auth, providers, viewer } from "../../lib/auth.ts";
import { SITE_URL, YEAR } from "../../lib/site.ts";
import { isLeader, shareOf, storyOf } from "../../lib/store.ts";
import { SCENE_NAMES, type SceneId, scenesIn } from "../../lib/story.ts";
import { Folders } from "../../ui/Folders.tsx";
import { Launch } from "../../ui/Launch.tsx";
import { ShareRow } from "../../ui/Share.tsx";
import { postText } from "../../ui/share.ts";
import { joinBoard, leaveBoard, removeNumbers, share, unshare } from "./actions.ts";
import { Copy, DeleteAccount, LinkAccount, SignOut } from "./controls.tsx";

export const metadata: Metadata = { title: "Your year", robots: { index: false } };

/** Advice about someone's habits is for them, so it's left out until they add it. */
const PRIVATE: SceneId[] = ["notes"];

export default async function MePage() {
  const person = await viewer();
  if (!person) redirect("/");
  const [story, link, onBoard, accounts] = await Promise.all([
    storyOf(db, person.id, YEAR),
    shareOf(db, person.id, YEAR),
    isLeader(db, person.id, YEAR),
    auth.api.listUserAccounts({ headers: await headers() }),
  ]);
  const linked = new Set(accounts.map((account) => account.providerId));
  const chosen =
    link?.scenes ?? (story ? scenesIn(story) : []).filter((one) => !PRIVATE.includes(one));

  return (
    <main className="page">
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
          {story.cooked?.basis === "lines" && (
            <section>
              <h2>Leaderboard</h2>
              <p>
                {onBoard
                  ? "You're on the public leaderboard. It updates when you add more."
                  : `Go up against everyone else, in public. It shows your name${linked.has("github") ? ", GitHub link" : ""}, how cooked you are, your type, your top language and your lines a day.`}{" "}
                <Link href="/leaderboard">See the leaderboard</Link>
              </p>
              <form action={onBoard ? leaveBoard : joinBoard}>
                <button type="submit" className="button quiet">
                  {onBoard ? "Take me off" : "Put me on the leaderboard"}
                </button>
              </form>
            </section>
          )}
          <section>
            <h2>Add more</h2>
            <p>
              New chats since, or another computer? Run it again there. The same chat never counts
              twice.
            </p>
            <Launch site={SITE_URL}>
              <Folders year={YEAR} />
            </Launch>
          </section>
        </>
      ) : (
        <>
          <h1>Get your {YEAR}</h1>
          <Launch site={SITE_URL}>
            <Folders year={YEAR} />
          </Launch>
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
          {story && (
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
