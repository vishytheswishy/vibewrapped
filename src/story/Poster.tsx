import { readFileSync } from "node:fs";
import { join } from "node:path";
import { crc32, deflateSync, inflateSync } from "node:zlib";
import { type SceneId, type Story, scenesIn } from "../lib/story.ts";
import { type Bitmap, compose, grid } from "./scene.ts";

export function posterFonts() {
  return [
    {
      name: "Pantry",
      data: readFileSync(join(process.cwd(), "assets/fonts/arka/PantrySquare-Bold.ttf")),
      weight: 700 as const,
    },
    {
      name: "Square",
      data: readFileSync(join(process.cwd(), "assets/fonts/arka/Square.ttf")),
      weight: 400 as const,
    },
  ];
}

// art.py writes a single, unfiltered IDAT and an identical 30-entry colour
// table for every bitmap. Composite at cell resolution first. Satori smooths
// images on resize, so send it an already expanded, lossless RGB backdrop.
function tile(file: string) {
  const data = readFileSync(join(process.cwd(), "public/art", `${file}.png`));
  const offset = data.indexOf("IDAT");
  return {
    pixels: inflateSync(data.subarray(offset + 4, offset + 4 + data.readUInt32BE(offset - 4))),
    colors: data.subarray(data.indexOf("PLTE") + 4),
    alpha: data.subarray(data.indexOf("tRNS") + 4),
    stride: data.readUInt32BE(16) + 1,
  };
}
function chunk(type: string, bytes: Buffer) {
  const out = Buffer.alloc(bytes.length + 12);
  out.writeUInt32BE(bytes.length);
  out.write(type, 4);
  bytes.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, -4)), out.length - 4);
  return out;
}
function printArt(art: Bitmap[], width: number, height: number, cell: number) {
  const w = Math.ceil(width / cell),
    h = Math.ceil(height / cell);
  const rgb = Buffer.alloc(w * h * 3, 255);
  const cache = new Map<string, ReturnType<typeof tile>>();
  for (const part of art) {
    const data = cache.get(part.file) ?? tile(part.file);
    cache.set(part.file, data);
    const { pixels, colors, alpha, stride } = data;
    for (let y = Math.max(0, part.y); y < Math.min(h, part.y + part.h); y++) {
      for (let x = Math.max(0, part.x); x < Math.min(w, part.x + part.w); x++) {
        const index = pixels[(part.sy + y - part.y) * stride + 1 + part.sx + x - part.x] ?? 28;
        if (index === 28) continue;
        const pos = 3 * (y * w + x);
        const a = (alpha[index] ?? 255) / 255;
        for (let c = 0; c < 3; c++)
          rgb[pos + c] = Math.round(
            (colors[3 * index + c] ?? 0) * a + (rgb[pos + c] ?? 0) * (1 - a),
          );
      }
    }
  }
  const stride = width * 3 + 1;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    if (y % cell) {
      raw.copy(raw, y * stride, (y - 1) * stride, y * stride);
      continue;
    }
    for (let x = 0; x < width; x++) {
      const from = 3 * (Math.floor(y / cell) * w + Math.floor(x / cell));
      const to = y * stride + 1 + x * 3;
      raw[to] = rgb[from] ?? 0;
      raw[to + 1] = rgb[from + 1] ?? 0;
      raw[to + 2] = rgb[from + 2] ?? 0;
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 2;
  return (
    "data:image/png;base64," +
    Buffer.concat([
      Buffer.from("89504e470d0a1a0a", "hex"),
      chunk("IHDR", header),
      chunk("IDAT", deflateSync(raw, { level: 3 })),
      chunk("IEND", Buffer.alloc(0)),
    ]).toString("base64")
  );
}
function print(story: Story, requested: SceneId, tall: boolean) {
  const scene = story[requested] ? requested : scenesIn(story).at(-1);
  const width = tall ? 1080 : 1200,
    height = tall ? 1920 : 630;
  const view = grid(width, height);
  const { cell } = view;
  const layout = scene ? compose(story, scene, view) : null;
  const mark = layout?.mark;
  const picture = layout ? printArt(layout.art, width, height, cell) : null;
  return (
    <div
      style={{
        display: "flex",
        width,
        height,
        position: "relative",
        overflow: "hidden",
        backgroundColor: "#d2eec7",
        color: "#2a2233",
        fontFamily: "Square",
        fontWeight: 400,
      }}
    >
      {picture && (
        // biome-ignore lint/performance/noImgElement: ImageResponse needs inline PNG data.
        <img
          alt=""
          src={picture}
          width={width}
          height={height}
          style={{ position: "absolute", left: 0, top: 0 }}
        />
      )}
      <div
        style={{
          display: "flex",
          position: "absolute",
          top: tall ? 45 : 20,
          left: tall ? 54 : 33,
          right: tall ? 54 : 33,
          alignItems: "center",
          justifyContent: "space-between",
        }}
      >
        <span
          style={{
            fontFamily: "Pantry",
            fontWeight: 700,
            fontSize: tall ? 61 : 36,
            ...(scene === "night" && !tall && { backgroundColor: "#fffdf6", padding: "0 8px" }),
            letterSpacing: -2,
          }}
        >
          vibewrapped
        </span>

        <span style={{ backgroundColor: "#fffdf6", fontSize: tall ? 42 : 21, padding: "5px 13px" }}>
          {Array.from(story.name)
            .slice(0, tall ? 14 : 23)
            .join("")}{" "}
          · {story.year}
        </span>
      </div>
      <span
        style={{
          position: "absolute",
          right: tall ? 54 : 33,
          bottom: tall ? 36 : 18,
          fontSize: tall ? 42 : 21,
          backgroundColor: "#fffdf6",
          padding: "6px 12px",
        }}
      >
        wrappedvibes.com
      </span>
      {mark && (
        // biome-ignore lint/performance/noImgElement: Preserve the official mark at print resolution.
        <img
          alt=""
          src={`data:image/png;base64,${readFileSync(join(process.cwd(), "public/art", `${mark.file}.png`)).toString("base64")}`}
          width={mark.side * cell}
          height={mark.side * cell}
          style={{ position: "absolute", left: mark.x * cell, top: mark.y * cell }}
        />
      )}
      {layout?.text.map(({ value, size, bold, angle, x, y, color, width: w, align }) => (
        <div
          key={`${x}-${y}-${value}`}
          style={{
            display: "flex",
            position: "absolute",
            width: w * cell,
            left: (x - (align === "left" ? 0 : align === "right" ? w : w / 2)) * cell,
            top: (y - size * 2) * cell,
            height: size * 4 * cell,
            justifyContent:
              align === "left" ? "flex-start" : align === "right" ? "flex-end" : "center",
            alignItems: "center",
            transform: `rotate(${angle}deg)`,
            fontFamily: bold ? "Pantry" : "Square",
            fontSize: size * cell,
            lineHeight: 1.05,
            fontWeight: bold ? 700 : 400,
            letterSpacing: -size * cell * (bold ? 0.018 : 0.025),
            color,
            textAlign: align,
          }}
        >
          <span>{value}</span>
        </div>
      ))}
      {scene === "notes" && layout && (
        <div
          style={{
            position: "absolute",
            display: "flex",
            flexDirection: "column",
            left: (layout.cx - (tall ? 49 : 79)) * cell,
            top: (layout.y - (tall ? 53 : 86)) * cell,
            width: (tall ? 98 : 158) * cell,
            fontSize: tall ? 38 : 15,
            lineHeight: 1.14,
          }}
        >
          {story.notes?.slice(0, 3).map(({ kind, title, evidence, advice }) => (
            <div
              key={title}
              style={{ display: "flex", flexDirection: "column", marginBottom: tall ? 16 : 8 }}
            >
              <span style={{ fontFamily: "Pantry", fontWeight: 700, fontSize: tall ? 44 : 19 }}>
                {kind} · {title}
              </span>
              <span>{evidence}</span>
              {advice && tall && <span style={{ color: "#863415" }}>{advice}</span>}
            </div>
          ))}
        </div>
      )}
      {scene === "cooked" && story.cooked?.basis === "hours" && (
        <div
          style={{
            display: "flex",
            position: "absolute",
            left: tall ? 90 : 32,
            bottom: tall ? 115 : 18,
            fontSize: tall ? 35 : 21,
            backgroundColor: "#fffdf6",
            padding: "6px 12px",
          }}
        >
          100% is a full-time job of 40 hours a week.
        </div>
      )}
    </div>
  );
}
export const poster = (story: Story, scene: SceneId = "cooked") => print(story, scene, true);
export const preview = (story: Story) => print(story, "cooked", false);
export function Poster({ story, scene }: { story: Story; scene?: SceneId }) {
  return poster(story, scene);
}
