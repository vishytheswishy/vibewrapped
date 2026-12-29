"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { newTicket } from "../app/me/actions.ts";
import { Copy } from "../app/me/controls.tsx";
import { type Progress, progress } from "../lib/wire.ts";

type State = Progress["state"] | "expired";

/** One line for a terminal. The page plays the story itself once the line has run. */
export function Launch({ site }: { site: string }) {
  const router = useRouter();
  const [code, setCode] = useState<string>();
  const [state, setState] = useState<State>("waiting");
  const [found, setFound] = useState<number>();

  const mint = () => {
    setState("waiting");
    newTicket().then(setCode, () => setState("expired"));
  };

  useEffect(() => {
    if (!code) return;
    let timer: ReturnType<typeof setTimeout>;
    let over = false;
    const ask = async () => {
      clearTimeout(timer);
      const response = await fetch("/api/ticket", {
        headers: { authorization: `Bearer ${code}` },
        cache: "no-store",
      }).catch(() => null);
      if (over) return;
      if (response?.status === 401) return setState("expired");
      const { data } = progress.safeParse(await response?.json().catch(() => null));
      if (over) return;
      if (data) setState(data.state);
      if (data?.state === "done") {
        setFound(data.found);
        // The story waits until they're looking.
        if (data.found > 0 && !document.hidden) return router.push("/me/story");
      }
      timer = setTimeout(ask, 1500);
    };
    // Browsers slow a page down while another app is in front, so ask again on the way back.
    const back = () => {
      if (!document.hidden) void ask();
    };
    document.addEventListener("visibilitychange", back);
    window.addEventListener("focus", back);
    void ask();
    return () => {
      over = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", back);
      window.removeEventListener("focus", back);
    };
  }, [code, router]);

  return (
    <details
      onToggle={(event) => {
        if (event.currentTarget.open && !code) mint();
      }}
    >
      <summary>Rather use a terminal?</summary>
      {state === "waiting" && (
        <>
          <p>Paste this in. It counts every app at once, and your story starts here.</p>
          <Copy text={`curl -fsSL ${site}/count | sh -s ${code ?? "…"}`} label="Copy" />
        </>
      )}
      {state === "counting" && (
        <div role="status">
          <h3>Counting your year…</h3>
          <progress className="meter" />
        </div>
      )}
      {state === "done" && (
        <p role="status">
          {found === 0
            ? "There are no chats from this year on this computer. Try the one you work on."
            : "Got it. Here it comes…"}
        </p>
      )}
      {state === "expired" && (
        <div role="alert">
          <p>That code ran out.</p>
          <button type="button" className="button" onClick={mint}>
            Get a new one
          </button>
        </div>
      )}
    </details>
  );
}
