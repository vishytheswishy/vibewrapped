"use client";

import { lazy, Suspense, useEffect, useRef, useState } from "react";
import type { Story } from "../lib/story.ts";

const loadPlayer = () => import("../story/Story.tsx").then(({ Story }) => ({ default: Story }));
const Player = lazy(loadPlayer);

export function Toaster({ story }: { story: Story }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    const panel = dialog.current;
    if (!panel || !playing) return;
    const narrow = matchMedia("(max-width: 840px), (aspect-ratio < 1.1)");
    const show = () => {
      if (panel.open) panel.close();
      if (narrow.matches) panel.showModal();
      else panel.show();
    };
    const dismiss = (event: KeyboardEvent) => {
      if (event.key === "Escape") setPlaying(false);
    };
    show();
    window.addEventListener("keydown", dismiss);
    narrow.addEventListener("change", show);
    return () => {
      window.removeEventListener("keydown", dismiss);
      narrow.removeEventListener("change", show);
      panel.close();
      trigger.current?.focus({ preventScroll: true });
    };
  }, [playing]);

  return (
    <div className="stand">
      <button
        className="slice"
        type="button"
        ref={trigger}
        aria-label="Watch the demo"
        title="Watch the demo"
        aria-haspopup="dialog"
        aria-expanded={playing}
        tabIndex={playing ? -1 : 0}
        onPointerEnter={loadPlayer}
        onFocus={loadPlayer}
        onClick={() => setPlaying(true)}
      />
      <dialog
        ref={dialog}
        className="quick"
        aria-label="Quick demo"
        onCancel={() => setPlaying(false)}
      >
        {playing && (
          <Suspense
            fallback={
              <button type="button" onClick={() => setPlaying(false)}>
                Loading demo… Cancel
              </button>
            }
          >
            <Player story={story} closeDemo={() => setPlaying(false)} />
          </Suspense>
        )}
      </dialog>
    </div>
  );
}
