import { clockTime, type SceneId, type Story } from "../lib/story.ts";
import { doneness } from "./palette.ts";
import { n, percent, TIERS, wordsFor } from "./words.ts";

// Positions and crops live in the original render's integer cells. Both the
// interactive story and the server-side print renderer consume this list.
export type Bitmap = {
  file: string;
  x: number;
  y: number;
  w: number;
  h: number;
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  delay: number;
  label?: string;
  effect?: string;
};
export type Caption = {
  value: string;
  x: number;
  y: number;
  width: number;
  size: number;
  bold: boolean;
  delay: number;
  align: "left" | "center" | "right";
  color: string;
  angle: number;
};
export function grid(width: number, height: number) {
  const wide = width / height >= 1.13;
  const cell = wide
    ? Math.max(
        Math.ceil(width / 712),
        Math.ceil(height / 454),
        Math.floor(Math.min(width / 405, height / 263)),
      )
    : Math.max(
        Math.ceil(width / 276),
        Math.ceil(height / 412),
        Math.floor(Math.min(width / 119, height / 251)),
      );
  const w = Math.ceil(width / cell),
    h = Math.ceil(height / cell);
  return { wide, cell, w, h };
}
export type Grid = ReturnType<typeof grid>;
export const levels = ["raw", "medium", "well done", "charred", "ash"];
export function plate(scene: SceneId, story: Story, wide: boolean) {
  const level = doneness(story.cooked?.percent ?? null);
  return (
    scene +
    (wide ? "-wide" : "-tall") +
    (scene === "cooked" ? `-${levels.indexOf(level ?? "raw")}` : "")
  );
}
const sizes = [56, 52, 48, 44, 40, 36, 32, 28, 24, 20, 16, 14, 12, 10, 8];
const glyphs = "0123456789%.,:×ABCDEFGHIJKLMNOPQRSTUVWXYZ";
function advance(c: string) {
  if (c === "1" || c === "I") return 0.69;
  if (c === "%") return 1.36;
  if (".,:'".includes(c)) return 0.43;
  if (c === " ") return 0.15;
  if (c === "M" || c === "W") return 1.26;
  if (c === "h" || c === "a" || c === "n") return 0.49;
  if (c === "i") return 0.24;
  if (c === "m" || c === "p") return 0.64;
  return 0.98;
}
const ink = "#2a2233";
export function compose(story: Story, scene: SceneId, view: Grid, actions = false) {
  const { w, h, wide, cell } = view;
  const art: Bitmap[] = [],
    text: Caption[] = [];
  const copy = wordsFor(scene, story);
  const { big, setup, unit, human } = copy;
  function image(
    file: string,
    x: number,
    y: number,
    width: number,
    height: number,
    delay = 0,
    sx = 0,
    sy = 0,
    sw = width,
    sh = height,
  ) {
    const layer: Bitmap = {
      file,
      x: Math.round(x),
      y: Math.round(y),
      w: Math.round(width),
      h: Math.round(height),
      sx,
      sy,
      sw,
      sh,
      delay,
    };
    art.push(layer);
    return layer;
  }
  function say(
    value: string,
    x: number,
    y: number,
    width: number,
    size: number,
    bold = false,
    delay = 0,
    align: Caption["align"] = "center",
    color = ink,
    angle = 0,
  ) {
    if (value)
      text.push({
        value,
        x,
        y,
        width,
        size: Math.max(14 / cell, size),
        bold,
        delay,
        align,
        color,
        angle,
      });
  }
  const reverse = wide && ["time", "marathon", "words", "today", "night"].includes(scene);
  const cx = Math.round(w * (wide ? (reverse ? 0.282 : 0.718) : 0.5)),
    cy = Math.round(h * 0.5);
  const left = wide ? Math.round(w * (reverse ? 0.766 : 0.234)) : cx;
  const span = wide ? Math.min(w * 0.411, 223) : Math.min(w - 9, 145);
  const head = wide ? Math.min(16, span * 0.084) : 9;
  const mid = wide ? 11 : 7;
  const noteY = wide
    ? h * 0.708
    : Math.min(h * 0.799, h - ((actions ? 122 : 61) / cell + (w >= 147 ? 29 : 22)));
  const mode = wide ? "wide" : "tall";
  let y = cy;
  if (scene === "main") y += wide ? -31 : -20;
  if (scene === "intro" || scene === "time") y += wide ? 0 : -5;
  if (scene === "night") y += wide ? 0 : 2;
  if (scene === "tools") y += wide ? 0 : 4;
  if (scene === "words") y += wide ? -33 : -5;
  if (scene === "today") y += wide ? 47 : 31;
  if (scene === "streak") y += 7;
  if (scene === "legends") y += wide ? 42 : 25;
  if (scene === "notes") y += wide ? 0 : 10;
  if (scene === "marathon") y += wide ? 0 : -49;
  const x = scene === "manners" && wide ? cx - 24 : cx;
  const bg = image(
    plate(scene, story, wide),
    x - (wide ? (reverse ? 260 : 460) : 140),
    y - (wide ? 230 : 210),
    wide ? 720 : 280,
    wide ? 460 : 420,
  );
  bg.x = Math.min(0, Math.max(w - bg.w, bg.x));
  bg.y = Math.min(0, Math.max(h - bg.h, bg.y));
  const baseX = bg.x + (wide ? (reverse ? 260 : 460) : 140),
    baseY = bg.y + (wide ? 230 : 210);
  function magnets(value: string, center: number, at: number, width: number, max: number) {
    const chars = Array.from(value);
    const fit = Math.min(max, width / chars.reduce((sum, c) => sum + advance(c), 0));
    const s = sizes.find((v) => v <= fit + 0.45) ?? 8;
    if (fit < 7.5) {
      say(value, center, at, width, Math.min(max * 1.3, fit * 1.56), true, 0.59);
      return Math.ceil(fit);
    }
    const slot = s * 1.5;
    const widths = chars.map((c) => Math.round(advance(c) * s));
    let cursor = Math.round(center - widths.reduce((a, b) => a + b, 0) / 2);
    let seq = 0;
    for (const [i, c] of chars.entries()) {
      let col = glyphs.indexOf(c);
      const delay = 0.43 + 0.061 * i;
      const row = seq % 5;
      if (col >= 0) {
        const sheet = col < 15 ? "magnets" : col < 28 ? "letters-0" : "letters-1";
        if (col >= 15) col = (col - 15) % 13;
        const layer = image(
          `${sheet}-${s}`,
          cursor,
          at - s * 0.56 + ([0, -1, 1, 0, 1][i % 5] ?? 0),
          slot,
          slot,
          delay,
          col * slot,
          slot * row,
          slot * (sheet === "magnets" ? 15 : 13),
          slot * 5,
        );
        if (seq === 0) layer.label = value;
        seq++;
      } else if (c !== " ") {
        say(c, cursor + (widths[i] ?? 0) * 0.5, at + s * 0.15, s * 0.8, s * 0.79, true, delay);
      }
      cursor += widths[i] ?? 0;
    }
    return s;
  }
  function note(title: string, body: string, tone = "books", at = noteY) {
    const u = wide ? 16 : w >= 147 ? 13 : 10;
    const angle = tone === "cook" ? -2 : 2;
    const lx = Math.round(left - u * 5.5),
      ty = Math.round(at - u * 2.5);
    image(`${tone}-note-${u}`, lx, ty, u * 11, u * 5, 1.46);
    const titleSize = Math.min(0.8, 15 / Math.max(1, title.length)) * u;
    const size = Math.min(0.56, Math.max(0.43, 26 / Math.max(1, body.length))) * u;
    const lineCount = Math.max(1, Math.ceil((body.length * size * 0.5) / (u * 8.6)));
    const offset = title && body ? lineCount * size * 0.54 : 0;
    if (title)
      say(
        title,
        lx + u * 1.05,
        at - offset,
        u * 8.94,
        titleSize,
        true,
        1.46,
        "left",
        "#863415",
        angle,
      );
    if (body)
      say(
        body,
        lx + u * 1.05,
        at + (title ? titleSize * 0.62 : 0),
        u * 8.97,
        size,
        false,
        1.46,
        "left",
        ink,
        angle,
      );
  }
  function headline(
    value = big,
    measure = unit,
    at = wide ? h * 0.34 : h * 0.213,
    max = wide ? 56 : 32,
  ) {
    const size = magnets(value, left, at, span, max);
    const lines = setup.length > 28 ? 2 : 1;
    say(
      setup,
      left,
      at - size * 0.53 - head * (lines === 2 ? 1.34 : 1.03),
      span,
      scene === "today" || scene === "legends" ? head * 0.84 : head,
      true,
    );
    say(
      measure,
      left,
      at + size * 0.66 + mid * (scene === "streak" ? 0.61 : 0.97),
      span,
      mid,
      scene === "cooked" || scene === "books",
      1.06,
    );
  }
  function title(value: string, at = wide ? h * 0.33 : h * 0.199) {
    say(setup, left, at - (wide ? 34 : 19), span, head * 0.94, true);
    say(value, left, at, span, Math.min(wide ? 27 : 16, (span * 1.71) / value.length), true, 0.52);
    say(unit, left, at + (wide ? 29 : 17), span, mid, false, 1.03);
  }
  switch (scene) {
    case "intro": {
      const [month, day] = big.split(" ");
      say(setup, left, wide ? h * 0.236 : h * 0.193, span, head * 1.2, true);
      magnets(day ?? big, cx, y + (wide ? 14 : 6), wide ? 145 : 71, wide ? 56 : 32);
      say(month ?? "", cx, y - (wide ? 64 : 28), wide ? 195 : 86, wide ? 20 : 10, true, 0.34);
      say(unit, cx, y + (wide ? 67 : 30), wide ? 120 : 54, wide ? 15 : 8, true, 1);
      if (wide) magnets(unit, left, h * 0.392, span, 46);
      note(human, "", "cooked");
      break;
    }
    case "time": {
      say(setup, left, wide ? h * 0.24 : h * 0.178, span, head * 1.17, true);
      const s = magnets(big, cx, y + (wide ? 10 : 5), wide ? 122 : 61, wide ? 44 : 24);
      say(unit, cx, y + (wide ? 15 : 7) + s * 0.79, wide ? 88 : 48, wide ? 13 : 7, true, 0.97);
      if (wide && story.time)
        say(`Across ${n(story.time.sessions)} sessions`, left, h * 0.427, span, 12, false, 1);
      note("", human, "cook");
      break;
    }
    case "main": {
      title(big, wide ? h * 0.337 : h * 0.196);
      story.main?.slice(0, 3).forEach((m, i) => {
        const at = y + (wide ? 104 : 47) + i * (wide ? 16 : 10);
        const len = wide ? 194 : 102;
        say(
          m.model.length > 29 ? `${m.model.slice(0, 28)}…` : m.model,
          cx - len / 2,
          at,
          len * 0.83,
          Math.min(wide ? 9 : 6.2, (len * 1.45) / m.model.length),
          true,
          0.88 + i * 0.16,
          "left",
        );
        say(
          percent(m.share),
          cx + len / 2,
          at,
          len * 0.22,
          wide ? 9 : 6.1,
          true,
          0.88 + i * 0.16,
          "right",
        );
      });
      note("", human, "cooked");
      break;
    }
    case "books": {
      const [value, label] = big.split(" ");
      headline(value, [label, unit].join(" · "), wide ? h * 0.34 : h * 0.227);
      const cut = human.indexOf("? ");
      note(cut < 0 ? "" : human.slice(0, cut + 1), human.slice(cut < 0 ? 0 : cut + 2));
      break;
    }
    case "marathon": {
      headline(big, unit, wide ? h * 0.341 : h * 0.593);
      note("", human, "cook");
      break;
    }
    case "night": {
      headline(big, unit, wide ? h * 0.34 : h * 0.2, wide ? 42 : 22);
      if (story.night) {
        const { hours, peakHour } = story.night;
        const peak = Math.max(...hours, 1);
        const step = wide ? 10 : 5;
        const base = y + (wide ? 113 : 51);
        for (const [i, count] of hours.entries()) {
          const height = Math.round((count / peak) * (wide ? 92 : 43));
          const tower = image(
            `tower${i === peakHour ? 1 : 0}`,
            cx + (i - 12) * step,
            base - height,
            4,
            height,
            0.85 + 0.037 * i,
            0,
            0,
            4,
            120,
          );
          tower.label = `${clockTime(i * 60)}, ${n(count)} prompts`;
          tower.effect = "grow";
          if (wide)
            image(tower.file, tower.x + 4, tower.y, 4, height, tower.delay, 0, 0, 4, 120).effect =
              "grow";
        }
        ["12am", "6am", "Noon", "6pm", "12am"].forEach((t, i) => {
          say(
            t,
            cx + (i - 2) * (wide ? 55 : 27),
            base + (wide ? 11 : 9),
            wide ? 40 : 22,
            wide ? 7.5 : 5.5,
            true,
            0.76,
          );
        });
        say(
          `${n(peak)} prompts at ${clockTime(peakHour * 60)}`,
          cx - (wide ? 46 : 22),
          y - (wide ? 42 : 18),
          wide ? 137 : 66,
          wide ? 9 : 5.25,
          true,
          0.7,
          "center",
          "#fffdf6",
        );
      }
      note("", human, "books", wide ? noteY : noteY + 4);
      break;
    }
    case "tools": {
      title(big, wide ? h * 0.32 : h * 0.171);
      story.tools?.slice(0, 6).forEach(({ tool, uses }, i) => {
        const q = wide ? 24 : 12;
        const ty = y + (-1.86 + i * 1.09) * q;
        say(TIERS[i] ?? "", cx - 2.78 * q, ty, q * 0.55, 0.65 * q, true, 0.55 + i * 0.13);
        say(tool, cx - 2.24 * q, ty, 3.3 * q, 0.526 * q, false, 0.55 + i * 0.13, "left");
        say(n(uses), cx + 2.88 * q, ty, 2.27 * q, 0.505 * q, false, 0.55 + i * 0.13, "right");
      });
      note("", human, "cook", wide ? noteY : noteY + 3);
      break;
    }
    case "swarm": {
      const group = story.swarm;
      const count = Math.min(
        128,
        group && group.together > 1 ? group.together : (group?.sessions ?? 0),
      );
      const [value, label] = big.split(" ");
      headline(value, label ? `${label} ${unit}` : unit, wide ? h * 0.32 : h * 0.208);
      const q = wide ? 2 : 1;
      for (let i = 0; i < count; i++) {
        const t = (i + 0.5) / count;
        const side = wide
          ? t < 0.6
            ? 24
            : t < 0.88
              ? 32
              : t < 0.97
                ? 44
                : t < 0.993
                  ? 56
                  : 72
          : t < 0.55
            ? 12
            : t < 0.84
              ? 16
              : t < 0.965
                ? 24
                : 32;
        const col = i % 17 === 9 ? 2 : i % 5 === 4 ? 3 : i % 2;
        const u = count === 1 ? 0 : (((i * 0.6180339 + 0.23) % 1) - 0.5) * Math.min(99, 15 * count);
        const at = y + (9 - Math.min(39, count * 0.66) * (1 - t) - Math.cos(i * 2.14) * 3) * q;
        image(
          `ducks-${side}`,
          cx + u * q - side / 2,
          at - side * 0.77,
          side,
          side,
          0.49 + 1.46 * t,
          col * side,
          0,
          side * 4,
          side,
        ).effect = "duck";
      }
      note("", human);
      break;
    }
    case "cook": {
      const q = wide ? 2 : 1;
      image(
        `steam-${mode}-0`,
        baseX - (wide ? 151 : 61),
        baseY - (wide ? 184 : 90),
        64 * q,
        68 * q,
      ).effect = "steam";
      headline();
      note("", human, "cook");
      break;
    }
    case "manners": {
      headline(big, unit, wide ? h * 0.325 : h * 0.211);
      say(
        "Esc",
        x - (wide ? 30 : 14),
        y - (wide ? 34 : 16),
        wide ? 72 : 33,
        wide ? 21 : 10,
        true,
        0.69,
        "center",
        ink,
        7,
      );
      note("", human, "books", wide ? noteY : noteY + 5);
      break;
    }
    case "words": {
      headline(big.toUpperCase(), unit, wide ? h * 0.269 : h * 0.186, wide ? 44 : 28);
      const other = story.words?.top.slice(1, 8) ?? [];
      const ox = wide ? left : cx;
      const width = wide ? 165 : 106;
      other.forEach(({ word, count }, i) => {
        const ax = ox - width / 2 + (i % 2) * width * 0.53;
        const ty = (wide ? h * 0.485 : h * 0.329) + Math.floor(i / 2) * (wide ? 12 : 8.5);
        say(
          word,
          ax,
          ty,
          width * 0.327,
          Math.min(wide ? 8 : 5.7, (width * 0.63) / word.length),
          true,
          0.78 + i * 0.09,
          "left",
        );
        say(
          n(count),
          ax + width * 0.46,
          ty,
          width * 0.17,
          wide ? 7.7 : 5.15,
          false,
          0.78 + i * 0.09,
          "right",
        );
      });
      say(
        n(story.words?.swears ?? 0),
        cx - 1,
        y + (wide ? 106 : 47),
        wide ? 46 : 20,
        wide ? 11 : 5.2,
        true,
        1.56,
      );
      note("", human, "cook", wide ? h * 0.777 : noteY + 3);
      break;
    }
    case "streak": {
      const [value, label] = big.split(" ");
      headline(value, `${label} ${unit}`, wide ? h * 0.31 : h * 0.188);
      note("", human, "cooked");
      break;
    }
    case "legends":
    case "today": {
      const current = scene === "today";
      headline(big, unit, wide ? h * 0.318 : h * 0.194, wide ? 48 : 20);
      const lanes = leaders(story, current);
      const max = Math.max(...lanes.map((row) => row.lines), 1);
      const len = wide ? 217 : current ? 114 : 100;
      const start = wide ? y - (current ? 142 : 121) : y - (current ? 74 : 64);
      const step = wide ? (current ? 26 : 29) : 17;
      say(
        current
          ? `You + ${lanes.length - 1} of ${story.today?.field.length} · square root scale`
          : "Lines added · square root scale",
        cx,
        start - (wide ? 16 : 9),
        len,
        wide ? 7.6 : 5,
        true,
        0.41,
      );
      lanes.forEach(({ name, lines, language }, i) => {
        const me = name === "You";
        const ty = start + i * step;
        const color = me ? "#863415" : ink;
        const font = wide ? 9 : 5.2;
        const delay = 0.52 + i * 0.105;
        say(
          name,
          cx - len / 2,
          ty,
          len * (current ? 0.565 : 0.715),
          name.length > 20 ? font * 0.875 : font,
          true,
          delay,
          "left",
          color,
        );
        if (current)
          say(language ?? "—", cx + len * 0.184, ty, len * 0.233, wide ? 7.6 : 4.7, false, delay);
        say(n(lines), cx + len / 2, ty, len * 0.25, font, true, delay, "right", color);
        const width = Math.round(len * Math.sqrt(lines / max));
        const layer = image(
          (current ? "spine" : "pencil") +
            (me ? 0 : 1 + lanes.slice(0, i).filter((l) => l.name !== "You").length),
          cx - len / 2,
          ty + (wide ? 6 : 3),
          width,
          10,
          me ? 1.14 : delay,
          260 - width,
          0,
          260,
          10,
        );
        layer.effect = me ? "race" : "bar";
      });
      note("", human, current ? "books" : "cook", wide ? noteY : noteY + 5);
      break;
    }
    case "notes": {
      if (wide) title(big);
      else {
        say(setup, cx, h * 0.111, span, 7, true);
        say(big, cx, h * 0.157, span, 14, true, 0.32);
        say(unit, cx, h * 0.202, span, 6, false, 0.63);
      }
      if (wide) note("", human, "cooked");
      else say(human, cx, h * 0.864, span, 5.35, false, 1.35);
      break;
    }
    case "cooked": {
      const result = story.cooked;
      const level = doneness(result?.percent ?? null);
      if (level) {
        headline();
        say(
          level.toUpperCase(),
          cx - (wide ? 4 : 2),
          y - (wide ? 61 : 26),
          wide ? 103 : 41,
          wide ? 12 : 6,
          true,
          1.15,
          "center",
          level === "ash" || level === "charred" ? "#fffdf6" : ink,
          -3,
        );
      } else {
        say("Your final form", left, h * (wide ? 0.23 : 0.15), span, head, true);
        say(result?.kind ?? big, left, h * (wide ? 0.36 : 0.22), span, head * 1.12, true, 0.45);
      }
      note(level ? (result?.kind ?? "") : "", result?.line ?? human, "cooked");
      break;
    }
  }
  return { art, text, copy, cx, y };
}
function leaders(story: Story, current: boolean) {
  const race = current ? story.today : story.legends;
  if (!race) return [];
  const field = race.field;
  const you = "you" in race ? race.you : { lines: race.lines, language: null };
  const nearest = [...field].sort(
    (a, b) => Math.abs(a.lines - you.lines) - Math.abs(b.lines - you.lines),
  );
  const fixed = current
    ? ["Peter Steinberger", "Mitchell Hashimoto", "Andrej Karpathy"].map((name) =>
        field.find((person) => person.name === name),
      )
    : [field.at(-1), field[Math.floor(field.length / 2)], field[0]];
  const selected = Array.from(new Set([...fixed, ...nearest].filter((p) => p !== undefined))).slice(
    0,
    4,
  );
  return [
    ...selected.map((p) => ({
      name: p.name,
      lines: p.lines,
      language: "language" in p ? String(p.language ?? "—") : null,
    })),
    { name: "You", ...you },
  ].sort((a, b) => b.lines - a.lines);
}
