"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { receipt } from "../../collector/receipt.ts";
import type { Computer } from "./agent.ts";
import { useComputer } from "./computer.ts";
import { type Counted, Folders } from "./Folders.tsx";
import { send } from "./folders.ts";
import { Launch } from "./Launch.tsx";

function Receipt({ counted, year }: { counted: Counted; year: number }) {
  const router = useRouter();
  const [state, setState] = useState<"ready" | "sending" | "sent">("ready");
  const [problem, setProblem] = useState<string>();
  const { sessions, phrase, unread } = counted;
  const them = unread.length === 1 ? "it" : "them";
  return (
    <section className="receipt">
      <h3>This is everything that will be sent</h3>
      <ul>
        {receipt(sessions).map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      {phrase && (
        <p>
          Your go-to line was “{phrase.phrase}”, {phrase.times} times. That stays here. Only this
          page knows.
        </p>
      )}
      {unread.length > 0 && (
        <p role="status">
          {unread.length === 1 ? "One file" : `${unread.length} files`} changed after you chose the
          folder, so your browser wouldn't read {them}. To add {them}, quit the app and choose the
          folder again.
        </p>
      )}
      <details>
        <summary>See the exact numbers</summary>
        <pre>{JSON.stringify(sessions.slice(0, 20), null, 2)}</pre>
        {sessions.length > 20 && (
          <p className="fine">These are the first 20 of {sessions.length} records.</p>
        )}
      </details>
      <button
        type="button"
        className="button"
        disabled={state !== "ready"}
        onClick={async () => {
          setState("sending");
          setProblem(undefined);
          try {
            await send(sessions, year);
            setState("sent");
            router.push("/me/story");
          } catch (error) {
            setState("ready");
            setProblem(error instanceof Error ? error.message : "That didn't work. Try again.");
          }
        }}
      >
        {{ ready: "Send these numbers", sending: "Sending…", sent: "Here it comes…" }[state]}
      </button>
      {problem && <p role="alert">{problem}</p>}
    </section>
  );
}

function SendLink({ site }: { site: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="button"
      onClick={async () => {
        // Closing the share sheet is a choice, not a failure.
        if (navigator.share) await navigator.share({ url: site }).catch(() => {});
        else setCopied(await navigator.clipboard.writeText(site).then(() => true));
      }}
    >
      <span aria-live="polite">{copied ? "Link copied" : "Send the link to my computer"}</span>
    </button>
  );
}

/** Every way to add someone's chats to their page. */
export function AddChats({ year, site, guess }: { year: number; site: string; guess: Computer }) {
  const computer = useComputer(guess);
  if (computer === "phone")
    return (
      <div className="folders">
        <p>
          Your chats are on your computer, not your phone. Open {new URL(site).host} there and sign
          in the same way. Your story shows up here too.
        </p>
        <SendLink site={site} />
      </div>
    );
  return (
    <>
      <Folders
        computer={computer}
        year={year}
        ready={(counted) => <Receipt counted={counted} year={year} />}
      />
      {computer !== "windows" && <Launch site={site} />}
    </>
  );
}
