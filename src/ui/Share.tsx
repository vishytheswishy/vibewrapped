"use client";

import { useState } from "react";
import type { SceneId } from "../lib/story.ts";
import { cardPicture, postLinks, sharePicture } from "./share.ts";

export interface Sharing {
  year: number;
  text: string;
  url?: string;
}

export function ShareRow({ scene, share }: { scene: SceneId; share: Sharing }) {
  const [status, setStatus] = useState("");
  const [picture, setPicture] = useState<File>();
  const [busy, setBusy] = useState(false);
  const load = async () => {
    if (busy || picture) return;
    setBusy(true);
    try {
      const file = await cardPicture(scene, share.year);
      setPicture(file);
      return file;
    } catch {
      setStatus("Couldn’t make the picture. Try again.");
    } finally {
      setBusy(false);
    }
  };
  const send = async () => {
    const file = picture ?? (await load());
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
          <a href="/me#sharing">make a link</a> first.
        </p>
      )}
    </div>
  );
}
