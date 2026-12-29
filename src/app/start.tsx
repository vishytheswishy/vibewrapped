"use client";
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { receipt } from "../../collector/receipt.ts";
import type { Provider } from "../lib/auth.ts";
import { tellStory } from "../lib/story.ts";
import type { Computer } from "../ui/agent.ts";
import { useComputer } from "../ui/computer.ts";
import { type Counted, Folders, LocalResults } from "../ui/Folders.tsx";
import { keep } from "../ui/kept.ts";
import { SignInButtons } from "./sign-in-buttons.tsx";

const Player = lazy(() => import("../story/Story.tsx").then(({ Story }) => ({ default: Story })));

/** Plays someone's story before they've signed in. Nothing here is sent anywhere. */
function Preview({
  counted,
  providers,
  year,
}: {
  counted: Counted;
  providers: Provider[];
  year: number;
}) {
  const { sessions } = counted;
  const dialog = useRef<HTMLDialogElement>(null);
  const [playing, setPlaying] = useState(true);
  const story = useMemo(() => {
    const { timeZone } = Intl.DateTimeFormat().resolvedOptions();
    return tellStory(sessions, { year, timeZone, name: "You", github: null });
  }, [sessions, year]);

  useEffect(() => {
    // A browser that won't keep them still plays the story. They'd drop the folder again to save it.
    keep(sessions).catch(() => {});
    setPlaying(true);
  }, [sessions]);
  useEffect(() => {
    if (playing) dialog.current?.showModal();
    else dialog.current?.close();
  }, [playing]);

  if (!story) return <p role="alert">Those chats are too short for a story.</p>;
  return (
    <section className="told">
      <h3>Your story's ready</h3>
      <button type="button" className="button quiet" onClick={() => setPlaying(true)}>
        Play it again
      </button>
      <p>Save it to share it and to see how you score against Linus Torvalds.</p>
      <SignInButtons providers={providers} next="/me?save=1" say="Save with" />
      <LocalResults counted={counted} />
      <details>
        <summary>What saving sends</summary>
        <ul>
          {receipt(sessions).map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      </details>
      {createPortal(
        <dialog
          ref={dialog}
          className="whole"
          aria-label="Your story"
          onClose={(event) => {
            // React also delivers the nested “How we counted” dialog's close event here.
            if (event.target === event.currentTarget) setPlaying(false);
          }}
        >
          {playing && (
            <Suspense fallback={<p role="status">Here it comes…</p>}>
              <Player
                story={story}
                onClose={() => setPlaying(false)}
                actions={
                  providers.length > 0 && (
                    <SignInButtons
                      providers={providers.slice(0, 1)}
                      next="/me?save=1"
                      say="Save with"
                    />
                  )
                }
              />
            </Suspense>
          )}
        </dialog>,
        document.body,
      )}
    </section>
  );
}

/** One click to a story. Everything else is folded away under it. */
export function Start({
  providers,
  year,
  guess,
}: {
  providers: Provider[];
  year: number;
  guess: Computer;
}) {
  const computer = useComputer(guess);
  const [first, ...others] = providers;
  return (
    <>
      {first && <SignInButtons providers={[first]} say="Find out with" />}
      {first?.id === "github" && (
        <p>One click for your GitHub year. Add chats for prompt patterns and token usage.</p>
      )}
      {(computer !== "phone" || others.length > 0) && (
        <details className="more" open={!first}>
          <summary>
            {computer === "phone" ? "No GitHub?" : "No GitHub, or want your chats in it too?"}
          </summary>
          {computer !== "phone" && (
            <Folders
              computer={computer}
              year={year}
              ready={(counted) => <Preview counted={counted} providers={providers} year={year} />}
            />
          )}
          {computer !== "phone" && (
            <p>It counts here in your browser. Your chats stay on this computer.</p>
          )}
          {others.length > 0 && <SignInButtons providers={others} quiet />}
        </details>
      )}
    </>
  );
}
