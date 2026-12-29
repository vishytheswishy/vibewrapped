"use client";
import Link from "next/link";
import {
  type CSSProperties,
  Fragment,
  type PointerEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { type Story as Data, SCENE_NAMES, scenesIn } from "../lib/story.ts";
import { Credit, Logo } from "../ui/Logo.tsx";
import { PromptBreakdown } from "../ui/PromptBreakdown.tsx";
import { ShareRow, type Sharing } from "../ui/Share.tsx";
import { Interior } from "./Interior.tsx";

import { n, wordsFor } from "./words.ts";
import "./story.css";
import "./interior.css";

const pad = (i: number) => String(i).padStart(2, "0");
const icons = {
  prev: "M15 5l-7 7 7 7",
  next: "M9 5l7 7-7 7",
  pause: "M9 5v14m6-14v14",
  play: "M7 4v16l12-8Z",
  replay: "M4 10a8 8 0 1 1 1 7M4 4v6h6",
  close: "M5 5l14 14M19 5L5 19",
};
function Icon({ name }: { name: keyof typeof icons }) {
  return (
    <svg
      width="22"
      height="22"
      viewBox="0 0 24 24"
      aria-hidden="true"
      fill={name === "play" ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth={name === "pause" ? 3.5 : 2}
    >
      <path d={icons[name]} />
    </svg>
  );
}

export function Story({
  story,
  label,
  actions,
  sharing,
  onClose,
  closeDemo,
}: {
  story: Data;
  label?: string;
  actions?: ReactNode;
  sharing?: Sharing;
  /** For a story that plays on top of a page. */
  onClose?: () => void;
  /** The same, for the short demo that loops. */
  closeDemo?: () => void;
}) {
  const scenes = scenesIn(story);
  const [index, setIndex] = useState(0);
  const [run, setRun] = useState(0);
  const [paused, setPaused] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [reduced, setReduced] = useState(false);
  const sharePanel = useRef<HTMLDialogElement>(null);
  const panel = useRef<HTMLDialogElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const [reading, setReading] = useState(false);
  const [held, setHeld] = useState(false);
  const press = useRef<{ x: number; y: number; start: number; id: number } | null>(null);
  const scene = scenes[index];
  const last = index === scenes.length - 1;
  const manual = reduced || (!closeDemo && (scene === "notes" || last));
  const stopped = paused || hidden || held || reading;
  const duration = closeDemo
    ? 3350
    : scene === "today"
      ? 12500
      : ["main", "spent", "time", "books", "receipt", "phrases"].includes(scene ?? "")
        ? 10500
        : 8200;
  const move = useCallback(
    (by: number) => {
      setPaused(false);
      setIndex((i) => {
        const next = i + by;
        if (closeDemo) return (next + scenes.length) % scenes.length;
        return Math.max(0, Math.min(scenes.length - 1, next));
      });
    },
    [closeDemo, scenes.length],
  );
  function replay() {
    setPaused(false);
    setIndex(0);
    setRun((i) => i + 1);
  }
  useEffect(() => {
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const change = () => setReduced(motion.matches);
    const visibility = () => {
      setHidden(document.hidden);
      setHeld(false);
      press.current = null;
    };
    change();
    visibility();
    motion.addEventListener("change", change);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      motion.removeEventListener("change", change);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, []);
  useEffect(() => {
    if (closeDemo && document.activeElement === document.body)
      stage.current?.focus({ preventScroll: true });
    function key(e: KeyboardEvent) {
      if (
        (closeDemo && !(e.target instanceof Node && stage.current?.contains(e.target))) ||
        panel.current?.open ||
        sharePanel.current?.open ||
        e.metaKey ||
        e.altKey ||
        e.ctrlKey ||
        e.target instanceof HTMLInputElement
      )
        return;
      if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        e.preventDefault();
        move(e.key === "ArrowLeft" ? -1 : 1);
      } else if (e.code === "Space" && !reduced && !(e.target instanceof HTMLButtonElement)) {
        e.preventDefault();
        setPaused((v) => !v);
      }
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [move, reduced, closeDemo]);
  if (!scene)
    return (
      <main className="page">
        <p>No cards to play.</p>
      </main>
    );
  function down(e: PointerEvent) {
    if (!e.isPrimary || e.button !== 0 || (e.target as Element).closest("button,a,input,summary"))
      return;
    press.current = { x: e.clientX, y: e.clientY, start: performance.now(), id: e.pointerId };
    e.currentTarget.setPointerCapture(e.pointerId);
    setHeld(true);
  }
  function up(e: PointerEvent) {
    const from = press.current;
    if (!from || e.pointerId !== from.id) return;
    press.current = null;
    setHeld(false);
    const dx = e.clientX - from.x,
      dy = e.clientY - from.y;
    if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy)) move(dx < 0 ? 1 : -1);
    else if (
      Math.abs(dy) < 12 &&
      Math.abs(dx) < 12 &&
      performance.now() - from.start < 320 &&
      scene !== "notes"
    ) {
      const rect = e.currentTarget.getBoundingClientRect();
      move(from.x < rect.left + rect.width * 0.38 ? -1 : 1);
    }
  }
  const fine = wordsFor(scene, story).fine;
  const detail = scene === "today" ? story.today : null;
  const score = scene === "cooked" ? story.cooked : null;
  const patterns = scene === "phrases" ? story.phrases : null;

  const vars = {
    "--duration": `${duration}ms`,
  } as CSSProperties;
  const close = closeDemo ?? onClose;
  const Container = close ? "section" : "main";
  return (
    <Container
      className={`player kitchen ${stopped ? "paused" : ""}`}
      data-scene={scene}
      style={vars}
      aria-label={`${story.name} · vibewrapped ${story.year}`}
    >
      <div className="stage" ref={stage} tabIndex={closeDemo ? -1 : undefined}>
        <div className="track" key={`${run}-${scene}`} aria-hidden="true">
          {scenes.map((s, i) => (
            <span key={s}>
              <i
                className={
                  i < index || (manual && i === index) ? "past" : i === index ? "current" : ""
                }
                onAnimationEnd={i === index && !manual ? () => move(1) : undefined}
              />
            </span>
          ))}
        </div>
        <header className="hud">
          {closeDemo ? (
            <span className="tag">Demo data</span>
          ) : (
            <>
              <Logo />
              {scene !== "intro" && <span className="year">{story.year}</span>}
              <div className="byline">
                <span className="micro tag">{label}</span>
                <Credit source={last} />
              </div>
            </>
          )}
          {sharing && !last && (
            <button
              type="button"
              className="share-trigger"
              onClick={() => {
                setReading(true);
                sharePanel.current?.showModal();
              }}
            >
              Share
            </button>
          )}
          {!reduced && (
            <button
              type="button"
              onClick={() => setPaused((v) => !v)}
              aria-label={paused ? "Play" : "Pause"}
            >
              <Icon name={paused ? "play" : "pause"} />
            </button>
          )}
          {close ? (
            <button
              type="button"
              aria-label={closeDemo ? "Close demo" : "Close story"}
              onClick={close}
            >
              <Icon name="close" />
            </button>
          ) : (
            <Link href={sharing ? "/me" : "/"} aria-label="Close story">
              <Icon name="close" />
            </Link>
          )}
        </header>
        <div
          className="frame"
          aria-live="polite"
          aria-atomic="false"
          onPointerDown={down}
          onPointerUp={up}
          onPointerCancel={() => {
            press.current = null;
            setHeld(false);
          }}
        >
          <Interior
            key={`${run}-${scene}`}
            scene={scene}
            story={story}
            stopped={paused || held || reading}
            next={scenes[index + 1] ?? (closeDemo ? scenes[0] : undefined)}
            actions={last && !closeDemo}
            reduced={reduced}
          />
        </div>
        {last && !closeDemo && (
          <div className="end-actions">
            {actions}
            {!(actions && sharing) && (
              <Link className="button quiet" href="/leaderboard">
                Leaderboard
              </Link>
            )}
            {sharing && (
              <>
                <a className="button" href={`/api/poster?card=${scene}`} download>
                  Save picture
                </a>
                <button
                  className="button quiet"
                  type="button"
                  onClick={() => {
                    setReading(true);
                    sharePanel.current?.showModal();
                  }}
                >
                  Share it
                </button>
              </>
            )}
          </div>
        )}
        {sharing && (
          <dialog ref={sharePanel} onClose={() => setReading(false)} aria-label="Share this card">
            <button
              className="dismiss"
              type="button"
              onClick={() => sharePanel.current?.close()}
              aria-label="Close sharing"
            >
              <Icon name="close" />
            </button>
            <h2>Share this card</h2>
            <ShareRow key={scene} scene={scene} share={sharing} />
          </dialog>
        )}
        <nav aria-label="Story controls">
          <button
            type="button"
            disabled={!closeDemo && index === 0}
            onClick={() => move(-1)}
            aria-label="Previous card"
          >
            <Icon name="prev" />
          </button>
          {closeDemo ? (
            <Link href="/demo" className="button">
              Watch full demo →
            </Link>
          ) : (
            <span className="micro count">
              {pad(index + 1)} / {pad(scenes.length)}{" "}
              {fine || score ? (
                <button
                  className="explain"
                  type="button"
                  onClick={() => {
                    panel.current?.showModal();
                    setReading(true);
                  }}
                >
                  How we counted
                </button>
              ) : (
                <b>{SCENE_NAMES[scene]}</b>
              )}
            </span>
          )}
          {last && !closeDemo ? (
            <button className="again" type="button" onClick={replay}>
              <Icon name="replay" />
              Replay
            </button>
          ) : (
            <button type="button" onClick={() => move(1)} aria-label="Next card">
              <Icon name="next" />
            </button>
          )}
        </nav>
        <dialog ref={panel} onClose={() => setReading(false)} aria-label="How we counted">
          <button
            type="button"
            className="dismiss"
            onClick={() => panel.current?.close()}
            aria-label="Close explanation"
          >
            <Icon name="close" />
          </button>
          <h2>How we counted</h2>
          {fine && <p>{fine}</p>}
          {patterns && <PromptBreakdown patterns={patterns} />}
          {detail && (
            <>
              <p>
                The chart uses a logarithmic scale (log of the count plus one) so smaller counts
                stay visible.
              </p>
              <dl>
                {detail.field.map((v) => (
                  <div key={v.name}>
                    <dt>
                      <a href={`https://github.com/${v.login}`} target="_blank" rel="noreferrer">
                        {v.name}
                      </a>
                      {v.language && <> · {v.language}</>}
                    </dt>
                    <dd>
                      {n(v.value)} {detail.measure === "lines" ? "lines/day" : ""}
                    </dd>
                  </div>
                ))}
              </dl>
            </>
          )}
          {score?.types.map(({ kind, evidence }) => (
            <Fragment key={kind}>
              <h3>{kind}</h3>
              <dl>
                {evidence.map((v) => (
                  <div key={v.label}>
                    <dt>{v.label}</dt>
                    <dd>{v.value}</dd>
                  </div>
                ))}
              </dl>
            </Fragment>
          ))}
        </dialog>
      </div>
    </Container>
  );
}
