import { type Log, read } from "../../collector/read.ts";
import type { SessionSample } from "../lib/wire.ts";

/** Counts logs in the browser, off the main thread. Nothing here can send anything. */
export interface Job {
  files: { path: string; file: File }[];
  year: number;
}
export type Report =
  | { state: "counting"; done: number }
  | {
      state: "counted";
      sessions: SessionSample[];
      phrase?: { phrase: string; times: number };
      /** Files that changed after they were chosen, which a browser won't open. */
      unread: string[];
    };

async function* chunksOf(file: File): AsyncGenerator<Uint8Array> {
  // Safari can't loop over a stream directly.
  const reader = file.stream().getReader();
  for (let next = await reader.read(); !next.done; next = await reader.read()) yield next.value;
}

const tell = (report: Report) => self.postMessage(report);

self.onmessage = async ({ data: { files, year } }: MessageEvent<Job>) => {
  const logs = files.map(
    ({ path, file }): Log => ({
      path,
      size: file.size,
      modified: file.lastModified,
      chunks: () => chunksOf(file),
      slice: async (from, to) => new Uint8Array(await file.slice(from, to).arrayBuffer()),
    }),
  );
  let shown = -1;
  const survey = await read(logs, { year, exclude: [] }, (done, total) => {
    const percent = Math.floor((done / Math.max(1, total)) * 100);
    if (percent !== shown) tell({ state: "counting", done: percent });
    shown = percent;
  });
  tell({
    state: "counted",
    sessions: survey.finish(),
    phrase: survey.favoritePhrase(),
    unread: survey.unread,
  });
};
