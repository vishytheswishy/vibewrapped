"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import type { SceneId } from "../lib/story.ts";
import { cardPicture, postLinks, sharePicture } from "./share.ts";

export interface Sharing {
  year: number;
  text: string;
  url?: string;
}

export function ShareRow({ scene, share }: { scene: SceneId; share: Sharing }) {
  const [status, setStatus] = useState("");
  const picture = useRef<Promise<File> | null>(null);
  const [busy, setBusy] = useState(false);
  const load = async () => {
    if (picture.current) return picture.current.catch(() => undefined);
    setBusy(true);
    try {
      picture.current = cardPicture(scene, share.year);
      return await picture.current;
    } catch {
      picture.current = null;
      setStatus("Couldn’t make the picture. Try again.");
    } finally {
      setBusy(false);
    }
  };
  const send = async () => {
    const file = await load();
    if (!file) return;
    try {
      const result = await sharePicture(file, share.text);
      setStatus(result === "saved" ? "Picture saved. Choose it in Instagram." : "");
    } catch {
      setStatus("Tap again to open the share sheet, or save the picture.");
    }
  };
  return (
    <div className="share-row">
      <div className="actions">
        <a
          className="button"
          href={`/api/poster?card=${scene}`}
          download={`vibewrapped-${share.year}-${scene}.png`}
        >
          Save picture
        </a>
        <button
          className="button quiet"
          type="button"
          onPointerEnter={load}
          onFocus={load}
          onClick={send}
        >
          {busy ? "Preparing…" : "Instagram"}
        </button>
      </div>
      <span aria-live="polite">{status}</span>
      {share.url ? (
        <div className="networks">
          {postLinks(share.text, share.url).map(({ name, href }) => (
            <a key={name} href={href} target="_blank" rel="noreferrer">
              {name}
            </a>
          ))}
        </div>
      ) : (
        <p>
          Pictures are private until you share them. To post a link on X or other sites,{" "}
          <Link href="/me#sharing">make a link</Link> first.
        </p>
      )}
    </div>
  );
}
