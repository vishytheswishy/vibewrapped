import { type CSSProperties, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { SceneId, Story } from "../lib/story.ts";
import sheets from "./exposures.json";
import { compose, grid } from "./scene.ts";

// Reveal one more set of Bayer cells per frame. The mask is a 4 × 4 tile.
const bayer = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const dissolve =
  "@keyframes dissolve{" +
  bayer
    .map((_, step) => {
      const dots = bayer
        .map((threshold, i) => (threshold <= step ? `M${i % 4} ${Math.floor(i / 4)}h1v1h-1Z` : ""))
        .join("");
      return `${step * 6.25}%{mask-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 4 4'%3E%3Cpath d='${dots}'/%3E%3C/svg%3E")}`;
    })
    .join("") +
  "100%{mask-image:none}}";
// An inline player and a full-page player use the same integer pixel grid.
function useGrid() {
  const card = useRef<HTMLElement>(null);
  const [view, set] = useState(() => grid(390, 844));
  useLayoutEffect(() => {
    const el = card.current;
    if (!el) return;
    const resize = () => {
      if (el.clientWidth && el.clientHeight) set(grid(el.clientWidth, el.clientHeight));
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return { card, view };
}

export function Interior({
  story,
  scene,
  next,
  stopped,
  reduced,
  actions,
}: {
  story: Story;
  scene: SceneId;
  next?: SceneId;
  stopped: boolean;
  reduced: boolean;
  actions: boolean;
}) {
  const { card, view } = useGrid();
  const { wide, cell } = view;
  const [complete, setComplete] = useState(stopped || reduced);
  useLayoutEffect(() => {
    if (stopped || reduced) setComplete(true);
  }, [stopped, reduced]);
  useEffect(() => {
    if (!next) return;
    const { art, mark } = compose(story, next, view);
    const files = art.map((p) => p.file);
    if (mark) files.push(mark.file);
    const still = files[0];
    if (still && still in sheets && !reduced) files.push(`${still}-motion`);
    for (const file of new Set(files)) {
      const img = new Image();
      img.src = `/art/${file}.png`;
    }
  }, [next, story, view, reduced]);
  const { art, text, copy, cx, y, mark } = compose(story, scene, view, actions);
  const still = art[0];
  const [ox = 0, oy = 0, sw = 0, sh = 0] = sheets[still?.file as keyof typeof sheets] ?? [];
  return (
    <section
      ref={card}
      id={scene}
      className={`card interior ${wide ? "wide" : "tall"} ${complete ? "finished" : ""}`}
      style={{ "--cell": `${cell}px` } as CSSProperties}
    >
      <style>{dissolve}</style>
      <h1 className="sr">
        {copy.setup} {copy.big} {copy.unit}
      </h1>
      {still && sw > 0 && !reduced && (
        <div
          className="exposure still"
          aria-hidden="true"
          key={still.file}
          style={
            {
              left: (still.x + ox) * cell,
              top: (still.y + oy) * cell,
              width: sw * cell,
              height: sh * cell,
              backgroundSize: `${sw * cell}px ${sh * cell * 8}px`,
              backgroundImage: `url(/art/${still.file}-motion.png)`,
              "--travel": `${-sh * cell * 8}px`,
            } as CSSProperties
          }
        />
      )}
      {art.map(({ file, x, y, w, h, sx, sy, sw, sh, delay, label, effect }) => (
        <div
          key={`${file}-${x}-${y}-${delay}`}
          aria-hidden={!label}
          className={`still ${file === still?.file ? "base" : ""} ${effect ?? ""} ${delay ? "land" : ""}`}
          title={label}
          style={{
            left: x * cell,
            top: y * cell,
            width: w * cell,
            height: h * cell,
            backgroundImage: `url(/art/${file}.png)`,
            backgroundPosition: `${-sx * cell}px ${-sy * cell}px`,
            backgroundSize: `${sw * cell}px ${sh * cell}px`,
            animationDelay: `${delay}s`,
          }}
        >
          {label && <span className="sr">{label}</span>}
        </div>
      ))}
      {mark && (
        <div
          className="land"
          aria-hidden="true"
          style={{
            position: "absolute",
            left: mark.x * cell,
            top: mark.y * cell,
            width: mark.side * cell,
            height: mark.side * cell,
            background: `center / contain no-repeat url(/art/${mark.file}.png)`,
            animationDelay: "0.52s",
          }}
        />
      )}
      {text.map(({ value, size, bold, angle, x, y, delay, color, width, align, login }) => (
        <p
          key={`${x}-${y}-${value}`}
          className={`caption ${bold ? "display" : ""} ${delay ? "land" : ""}`}
          style={{
            width: width * cell,
            top: y * cell,
            left: (x - (align === "left" ? 0 : align === "right" ? width : width / 2)) * cell,
            fontSize: size * cell,
            color,
            textAlign: align,
            transform: `translateY(-50%) rotate(${angle}deg)`,
            animationDelay: `${delay}s`,
          }}
        >
          {login ? (
            <a href={`https://github.com/${login}`} target="_blank" rel="noreferrer">
              {value}
            </a>
          ) : (
            value
          )}
        </p>
      ))}
      {scene === "notes" && (
        <div
          className="changes"
          style={{
            left: (cx - (wide ? 84 : 52)) * cell,
            top: (y - (wide ? 91 : 55)) * cell,
            width: (wide ? 168 : 104) * cell,
            height: (wide ? 195 : 119) * cell,
          }}
        >
          {story.notes?.slice(0, 3).map(({ kind, title, evidence, advice }, i) => {
            const heading = (
              <h2>
                <span className={kind}>{kind}</span> {title}
              </h2>
            );
            return (
              <article
                key={title}
                className="land"
                style={{ animationDelay: `${0.4 + i * 0.14}s` }}
              >
                {!wide && cell === 2 ? (
                  <details>
                    <summary>{heading}</summary>
                    <p>{evidence}</p>
                    {advice && <p>{advice}</p>}
                  </details>
                ) : (
                  <>
                    {heading}
                    <p>{evidence}</p>
                    {advice && (
                      <details>
                        <summary>Advice</summary>
                        <p>{advice}</p>
                      </details>
                    )}
                  </>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
