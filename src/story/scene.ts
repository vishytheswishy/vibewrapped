import { clockTime, type SceneId, type Story } from "../lib/story.ts";
import type { Source } from "../lib/wire.ts";
import { doneness } from "./palette.ts";
import { n, receiptRows, typesLine, wordsFor } from "./words.ts";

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
  login?: string;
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
  // The filenames describe the original Blender sets. Reuse the same
  // still and motion strip together when the data on a set changes.
  const sets: Partial<Record<SceneId, string>> = {
    app: "main",
    main: "today",
    spent: "tools",
    phrases: "manners",
    today: "legends",
  };
  const room = sets[scene] ?? scene;
  return (
    room +
    (wide ? "-wide" : "-tall") +
    (scene === "cooked" ? `-${levels.indexOf(level ?? "raw")}` : "")
  );
}
const sizes = [56, 52, 48, 44, 40, 36, 32, 28, 24, 20, 16, 14];
const glyphs = "0123456789%.,:×ABCDEFGHIJKLMNOPQRSTUVWXYZ";
function advance(c: string) {
  if (c === "1" || c === "I") return 0.77;
  if (c === "%") return 1.36;
  if (".,:'".includes(c)) return 0.48;
  if (c === " ") return 0.15;
  if ("CGOQ".includes(c)) return 1.12;
  if (c === "M" || c === "W") return 1.26;
  if (c === "h" || c === "a" || c === "n") return 0.49;
  if (c === "i") return 0.24;
  if (c === "m" || c === "p") return 0.64;
  return 1.035;
}
const appMarks: Record<Source, string> = {
  "claude-code": "claude",
  codex: "codex",
  opencode: "opencode",
  antigravity: "antigravity",
};
const modelMarks = new Map([
  ["Claude", "claude"],
  ["GPT", "openai"],
  ["Gemini", "gemini"],
  ["Grok", "grok"],
  ["Kimi", "kimi"],
  ["GLM", "glm"],
  ["Qwen", "qwen"],
  ["DeepSeek", "deepseek"],
  ["Mistral", "mistral"],
]);
const narrowDrawers = new Map([
  ["Running things", "Running"],
  ["Managing agents", "Agents"],
  ["Everything else", "Other"],
  ["Productivity", "Apps"],
]);
const ink = "#2a2233";
export function compose(story: Story, scene: SceneId, view: Grid, actions = false) {
  const { w, h, wide, cell } = view;
  const compact = !wide && cell === 2;
  const square = !wide && w > 180 && h < 273;
  const safeTop = (square ? 60 : 80) / cell;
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
    login?: string,
  ) {
    if (value)
      text.push({
        value,
        x,
        y,
        width,
        size: Math.max(15 / cell, size),
        bold,
        delay,
        align,
        color,
        angle,
        login,
      });
  }
  const reverse = wide && ["time", "marathon", "words", "main", "night"].includes(scene);
  const cx = Math.round(w * (wide ? (reverse ? 0.282 : 0.718) : 0.5)),
    cy = Math.round(h * 0.5);
  const left = wide ? Math.round(w * (reverse ? 0.766 : 0.234)) : cx;
  const span = wide ? Math.min(w * 0.411, 223) : Math.min(w - 9, 145);
  const head = wide ? Math.min(16, span * 0.084) : 9;
  const mid = wide ? 11 : 7;
  const noteY = wide
    ? h * 0.708
    : Math.min(h * 0.799, h - ((actions ? 122 : square ? 69 : 61) / cell + (w >= 147 ? 29 : 22)));
  let mark: { file: string; x: number; y: number; side: number } | undefined;
  let y = cy;
  if (scene === "app") y += wide ? 0 : 4;
  if (scene === "intro" || scene === "time") y += wide ? 0 : -5;
  if (scene === "night") y += wide ? 0 : 2;
  if (scene === "spent") y += wide ? 0 : compact ? 11 : 4;
  if (scene === "words") y += wide ? -33 : -5;
  if (scene === "phrases") y += wide ? 35 : 17;
  if (scene === "main") y += (story.main?.length ?? 0) > 1 ? (wide ? 47 : 30) : 0;
  if (scene === "today") y += wide ? 42 : 25;
  if (scene === "notes") y += wide ? 0 : compact ? 17 : 10;
  if (scene === "marathon") y += wide ? 0 : -49;
  if (scene === "streak") y += wide ? 8 : 25;
  const bg = image(
    plate(scene, story, wide),
    cx - (wide ? (reverse ? 260 : 460) : 140),
    y - (wide ? 230 : 210) + (scene === "today" ? (wide ? 48 : 32) : 0),
    wide ? 720 : 280,
    wide ? 460 : 420,
  );
  bg.x = Math.min(0, Math.max(w - bg.w, bg.x));
  bg.y = Math.min(0, Math.max(h - bg.h, bg.y));
  type Box = readonly [x: number, y: number, w: number, h: number];
  /** A blank spot on the art, given in the art's own pixels. The result's `x` is its middle. */
  const on = (wideBox: Box, tallBox: Box) => {
    const [px, py, pw, ph] = wide ? wideBox : tallBox;
    return { x: bg.x + px + pw / 2, y: bg.y + py, w: pw, h: ph };
  };
  function magnets(value: string, center: number, at: number, width: number, max: number) {
    const chars = Array.from(value);
    const step = (c: string) => (scene === "phrases" && c === " " ? 0.55 : advance(c));
    const fit = Math.min(max, width / chars.reduce((sum, c) => sum + step(c), 0));
    const s = sizes.find((v) => v <= fit + 0.45) ?? 14;
    if (fit < 13.55) {
      say(value, center, at, width, Math.min(max * 1.3, fit * 1.42), true, 0.59);
      return Math.ceil(fit);
    }
    const slot = s * 1.5;
    const widths = chars.map((c) => Math.round(step(c) * s));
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
    const lineCount = Math.max(1, Math.ceil((body.length * size * 0.53) / (u * 8.6)));
    const offset = title && body ? lineCount * size * 0.62 : 0;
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
    if (square && at < h * 0.3) {
      at = h * 0.191;
      max = Math.min(max, 24);
    } else if (compact && at < h * 0.3) at = Math.max(at, safeTop + max / 2 + 12);
    const size = magnets(value, left, at, span, max);
    const twoLines = setup.length > 34;
    say(
      setup,
      left,
      Math.max(safeTop, at - size * 0.53 - head * (twoLines ? 1.48 : 1.03)),
      span,
      Math.min(head, (span * (twoLines ? 2.8 : 1.66)) / setup.length),
      true,
    );
    say(
      measure,
      left,
      at + size * 0.66 + mid * 0.97,
      span,
      mid,
      scene === "cooked" || scene === "books",
      1.06,
    );
  }
  // Fit the mark and title as a single centered line in both renderers.
  function branded(value: string, file: string, at: number, max: number, room = span) {
    const ems = Array.from(value).reduce(
      (width, c) =>
        width +
        (c === "."
          ? 0.22
          : " iflt".includes(c)
            ? 0.4
            : "mw".includes(c)
              ? 0.8
              : /[A-Z0-9]/.test(c)
                ? 0.665
                : 0.566),
      0,
    );
    const size = Math.min(max, room / (ems + 1.37));
    const side = size * 1.07;
    const x = left - (size * (ems + 1.32)) / 2;
    mark = { file, x, y: at - side / 2, side };
    say(value, x + size * 1.32, at, size * (ems + 0.16), size, true, 0.52, "left");
  }
  function title(value: string, at = wide ? h * 0.33 : h * 0.199, file?: string) {
    if (compact) at = Math.max(at, safeTop + 17);
    say(
      setup,
      left,
      at - (wide ? 34 : 17),
      span,
      Math.min(head, (span * 1.67) / setup.length),
      true,
    );
    if (file) branded(value, file, at, wide ? 27 : 16);
    else
      say(
        value,
        left,
        at,
        span,
        Math.min(wide ? 27 : 16, (span * 1.71) / value.length),
        true,
        0.52,
      );
    say(unit, left, at + (wide ? 29 : 17), span, mid, false, 1.03);
  }
  switch (scene) {
    case "intro": {
      const [month, day] = big.split(" ");
      if (wide) {
        const [before, after] = setup.split(unit);
        say(before?.trim() ?? setup, left, h * 0.206, span, head * 1.3, true);
        magnets(unit, left, h * 0.37, span, 46);
        say(after?.trim() ?? "", left, h * 0.536, span, head * 1.3, true, 0.9);
      } else say(setup, left, h * 0.193, span, head * 1.2, true);
      magnets(day ?? big, cx, y + (wide ? 14 : 6), wide ? 145 : 71, wide ? 56 : 32);
      say(month ?? "", cx, y - (wide ? 64 : 28), wide ? 195 : 86, wide ? 20 : 10, true, 0.34);
      say(unit, cx, y + (wide ? 67 : 30), wide ? 120 : 54, wide ? 15 : 8, true, 1);
      note("", human, "cooked");
      break;
    }
    case "time": {
      say(
        setup,
        left,
        wide ? h * 0.36 : h * 0.185,
        span,
        Math.min(head * 1.17, (span * 1.65) / setup.length),
        true,
      );
      const s = magnets(big, cx, y + (wide ? 4 : 2), wide ? 158 : 77, wide ? 44 : 24);
      say(unit, cx, y + (wide ? 15 : 7) + s * 0.79, wide ? 137 : 69, wide ? 13 : 7, true, 0.97);
      note("", human, "cook");
      break;
    }
    case "app": {
      const at = wide ? h * 0.34 : h * 0.22;
      const size = wide ? 30 : 18;
      say(setup, left, at - size * 1.19, span, Math.min(head, (span * 1.65) / setup.length), true);
      // The boombox starts where a long name would end.
      branded(
        big,
        appMarks[story.app?.[0]?.app ?? "claude-code"],
        at,
        size,
        wide ? w * 0.32 : span,
      );
      say(unit, left, at + size * 1.15, span, mid, false, 1.03);
      note("", human, "cooked");
      break;
    }
    case "main": {
      title(big, wide ? h * 0.34 : h * 0.185, modelMarks.get(big.split(" ")[0] ?? ""));
      const len = wide ? 208 : Math.min(compact ? 145 : 111, w - 11);
      const rest = story.main?.slice(1, 5) ?? [];
      if (rest.length) {
        const start = y - (wide ? 131 : compact ? 70 : 65);
        const step = wide ? 26 : 13;
        say(human, cx, start - step, len, wide ? 9.5 : 6.1, false, 0.76);
        rest.forEach(({ model, minutes }, i) => {
          const at = start + i * step;
          const delay = 0.85 + i * 0.115;
          const font = wide ? 10.7 : 6.35;
          say(String(i + 2), cx - len / 2, at, len * 0.08, font, true, delay, "left", "#863415");
          say(
            model,
            cx - len * 0.413,
            at,
            len * 0.665,
            Math.min(font, (len * 1.08) / model.length),
            true,
            delay,
            "left",
          );
          say(
            `${n(minutes)} min`,
            cx + len / 2,
            at,
            len * 0.32,
            Math.min(font, (len * 0.55) / (n(minutes).length + 4)),
            true,
            delay,
            "right",
          );
        });
      } else note("", human, "books");
      break;
    }
    case "books": {
      const [value, label] = big.split(" ");
      headline(value, [label, unit].join(" · "), wide ? h * 0.34 : h * 0.227);
      const cut = human.indexOf("? ");
      note(cut < 0 ? "" : human.slice(0, cut + 1), human.slice(cut < 0 ? 0 : cut + 2));
      break;
    }
    case "receipt": {
      headline();
      const paper = on([383, 110, 154, 144], [106, 157, 68, 63]);
      const step = paper.h / 3;
      const rows = story.receipt ? receiptRows(story.receipt) : [];
      rows.forEach(({ label, value }, i) => {
        const at = paper.y + i * step;
        const delay = 0.62 + i * 0.3;
        say(
          label,
          paper.x,
          at + step * 0.24,
          paper.w,
          Math.min(step * 0.24, (paper.w * 1.66) / label.length),
          false,
          delay,
        );
        say(value, paper.x, at + step * 0.62, paper.w, step * 0.44, true, delay);
      });
      note("", human, "cook");
      break;
    }
    case "streak": {
      headline();
      const sign = on([380, 94, 160, 82], [99, 140, 82, 42]);
      const contributions = n(story.streak?.contributions ?? 0);
      say(contributions, sign.x, sign.y + sign.h * 0.38, sign.w, sign.h * 0.38, true, 0.8);
      say("contributions", sign.x, sign.y + sign.h * 0.74, sign.w, sign.h * 0.17, false, 0.8);
      note("", human, "cook");
      break;
    }
    case "fixes": {
      headline(big, unit, undefined, wide ? 44 : 32);
      const { features = 0, fixes = 0 } = story.fixes ?? {};
      const jars = [
        [on([316, 240, 114, 56], [68, 215, 56, 28]), features, "features"],
        [on([490, 240, 114, 56], [156, 215, 56, 28]), fixes, "fixes"],
      ] as const;
      jars.forEach(([jar, value, word], i) => {
        const delay = 0.75 + i * 0.35;
        say(n(value), jar.x, jar.y + jar.h * 0.36, jar.w, jar.h * 0.46, true, delay);
        say(word, jar.x, jar.y + jar.h * 0.77, jar.w, jar.h * 0.22, false, delay);
      });
      note("", human);
      break;
    }
    case "marathon": {
      headline(big, unit, wide ? h * 0.341 : h * 0.593);
      note("", human, "cook");
      break;
    }
    case "night": {
      if (compact && h < 310) {
        say(setup, left, safeTop, span, head, true);
        magnets(big, left, safeTop + 16, span, 16);
        say(unit, left, safeTop + 33, span, mid, false, 1.06);
      } else headline(big, unit, wide ? h * 0.34 : h * 0.2, wide ? 42 : 22);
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
        const labelX = cx - (wide ? 46 : 22);
        const labelY = y - (wide ? 42 : 18);
        const labelWidth = wide ? 128 : 64;
        say(
          `${n(peak)} prompts`,
          labelX,
          labelY - (wide ? 7 : 4),
          labelWidth,
          wide ? 11 : 6,
          true,
          0.7,
          "center",
          "#fffdf6",
        );
        say(
          `at ${clockTime(peakHour * 60)}`,
          labelX,
          labelY + (wide ? 6 : 4),
          labelWidth,
          wide ? 9 : 5.25,
          false,
          0.7,
          "center",
          "#fffdf6",
        );
      }
      note("", human, "books", wide ? noteY : noteY + 4);
      break;
    }
    case "spent": {
      title(big, wide ? h * 0.32 : h * 0.171);
      const q = wide ? 24 : 12;
      const drawer = (row: number, label: string, minutes: string) => {
        const at = y + (-1.86 + row * 1.09) * q;
        const delay = 0.55 + row * 0.105;
        const side = cx - 2.93 * q;
        if (compact) {
          say(narrowDrawers.get(label) ?? label, side, at, q * 3.3, 7.5, !row, delay, "left");
          say(minutes, cx + 2.98 * q, at, q * 2.65, 7.5, !row, delay, "right");
          return;
        }
        if (row) say(String(row), side, at, q * 0.45, q * 0.47, true, delay, "left", "#863415");
        say(
          label,
          side + (row ? q * 0.44 : 0),
          at,
          3.82 * q,
          Math.min(0.49, 6.8 / label.length) * q,
          !row,
          delay,
          "left",
        );
        say(minutes, cx + 2.98 * q, at, 1.98 * q, 0.46 * q, !row, delay, "right");
      };
      drawer(0, "Activity", "Min");
      story.spent?.slice(0, 5).forEach(({ activity, minutes }, i) => {
        drawer(i + 1, activity, n(minutes));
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
    case "phrases": {
      const patterns = story.phrases;
      const opener = patterns?.opener;
      const other = patterns?.top[1];
      const more =
        opener && opener.phrase !== big
          ? [`“${opener.phrase}”`, `opened ${n(opener.count)} prompts`]
          : other
            ? [`“${other.phrase}”`, `in ${n(other.count)} prompts`]
            : [];
      const at = wide ? h * 0.315 : Math.max(safeTop + 21, h * 0.208);
      headline(big.toUpperCase(), unit, at, wide ? 33 : 19);
      if (more[0] && more[1]) {
        const above = wide ? h * 0.204 : at + (compact ? 45 : 37);
        say(
          more[0],
          cx,
          above,
          span,
          Math.min(wide ? 18 : 9, (span * 1.62) / more[0].length),
          true,
          1.22,
        );
        say(more[1], cx, above + (wide ? 16 : 10), span, wide ? 10 : 6.5, false, 1.32);
      }
      note("", human, "books", wide ? h * 0.734 : noteY + 4);
      break;
    }
    case "words": {
      headline(big.toUpperCase(), unit, wide ? h * 0.269 : h * 0.186, wide ? 44 : 28);
      const other = story.words?.top.slice(1, 8) ?? [];
      const ox = wide ? left : cx;
      const width = wide ? 165 : compact ? Math.min(w - 12, 145) : 106;
      other.forEach(({ word, count }, i) => {
        const ax = ox - width / 2 + (i % 2) * width * 0.53;
        const ty =
          (wide ? h * 0.485 : h * 0.329) + Math.floor(i / 2) * (wide ? 12 : compact ? 10 : 8.5);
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
          width * 0.19,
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
        wide ? 46 : 23,
        wide ? 11 : 5.2,
        true,
        1.56,
      );
      note("", human, "cook", wide ? h * 0.777 : noteY + 3);
      break;
    }
    case "today": {
      headline(big, unit, wide ? h * 0.318 : h * 0.185, wide ? 48 : 20);
      const lanes = leaders(story);
      const max = Math.max(1, ...lanes.map((row) => row.value));
      const len = wide ? 217 : Math.min(compact ? 150 : 114, w - 12);
      const start = y - (wide ? 121 : compact ? 55 : 64);
      const step = wide ? 29 : 17;
      say(
        `You + ${lanes.length - 1} of ${story.today?.field.length} · log scale`,
        cx,
        start - (wide ? 16 : compact ? 13 : 9),
        len,
        wide ? 7.6 : 5,
        true,
        0.41,
      );
      lanes.forEach(({ name, value, language, login }, i) => {
        const me = name === "You";
        const ty = start + i * step;
        const color = me ? "#792a10" : ink;
        const font = wide ? 9 : 5.4;
        const delay = 0.52 + i * 0.105;
        say(
          name,
          cx - len / 2,
          ty,
          len * (compact ? 0.76 : name.length > 20 ? 0.645 : 0.56),
          name.length > 20 ? font * 0.88 : font,
          true,
          delay,
          "left",
          color,
          0,
          login,
        );
        if (language && !compact)
          say(
            language,
            cx + len * (name.length > 20 ? 0.218 : 0.17),
            ty,
            len * 0.275,
            wide ? 7.6 : 5,
            false,
            delay,
          );
        say(n(value), cx + len / 2, ty, len * 0.23, font, true, delay, "right", color);
        const width = Math.round((len * Math.log1p(value)) / Math.log1p(max));
        const layer = image(
          `pencil${me ? 0 : 1 + lanes.slice(0, i).filter((l) => l.name !== "You").length}`,
          cx - len / 2,
          ty + (wide ? 6 : compact ? 4 : 3),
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
      note("", human, "cook", wide ? noteY : noteY + 5);
      break;
    }
    case "notes": {
      if (wide) title(big);
      else {
        say(setup, cx, Math.max(safeTop, h * 0.111), span, 7, true);
        say(big, cx, Math.max(safeTop + 13, h * 0.157), span, 14, true, 0.32);
        say(unit, cx, Math.max(safeTop + 24, h * 0.202), span, 6, false, 0.63);
      }
      if (wide) note("", human, "cooked");
      else say(human, cx, h * (compact ? 0.876 : 0.864), compact ? w - 4 : span, 5.35, false, 1.35);
      break;
    }
    case "cooked": {
      const result = story.cooked;
      const type = result?.types[0];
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
        say(type?.kind ?? big, left, h * (wide ? 0.36 : 0.22), span, head * 1.12, true, 0.45);
      }
      if (result?.types.some(({ kind }) => kind === "Slop Cannon") && !compact) {
        const q = wide ? 19 : 8;
        image(
          wide ? "cannon-wide" : "cannon-tall",
          cx + (wide ? -6 : -1),
          y + (wide ? -29 : -5),
          8 * q,
          8 * q,
          1.31,
        );
      }
      note(
        level ? (type?.kind ?? "") : "",
        type && result ? typesLine(result.types) : human,
        "cooked",
      );
      break;
    }
  }
  return { art, text, copy, cx, y, mark };
}
function leaders(story: Story) {
  const race = story.today;
  if (!race) return [];
  const field = race.field;
  const you = race.you;
  // Keep the highest value, then take the contiguous block around the viewer.
  const insertion = field.length - race.beaten;
  const rows: ((typeof field)[number] | (typeof you & { name: string; login: string }))[] = [
    ...field,
  ];
  rows.splice(insertion, 0, { ...you, login: "", name: "You" });
  if (rows.length <= 5) return rows;
  const start = Math.max(1, Math.min(insertion - 1, rows.length - 4));
  return [...rows.slice(0, 1), ...rows.slice(start, start + 4)];
}
