import { type Log, read } from "../../collector/read.ts";
import type { SessionSample } from "../lib/wire.ts";

/** Counts logs in the browser, off the main thread. Nothing here can send anything. */
export interface Job {
  files: { path: string; file: File }[];
  year: number;
}
export type Report =
  | { state: "counting"; done: number }
  | { state: "retry"; index: number }
  | {
      state: "counted";
      sessions: SessionSample[];
      local: { phrase: string; count: number }[];
      skipped: number;
      /** Files that changed after they were chosen, which a browser won't open. */
      unread: string[];
    };

function reopen(index: number) {
  return new Promise<File | undefined>((resolve) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = ({ data }: MessageEvent<File | undefined>) => {
      port1.close();
      resolve(data);
    };
    self.postMessage({ state: "retry", index } satisfies Report, { transfer: [port2] });
  });
}

async function* chunksOf(file: File, index: number): AsyncGenerator<Uint8Array> {
  // Safari can't loop over a stream directly.
  let reader = file.stream().getReader();
  const first = await reader.read().catch(async (error) => {
    // Retry once before yielding any bytes. Replaying a partially read log would duplicate turns.
    const fresh = await reopen(index);
    if (!fresh) throw error;
    reader = fresh.stream().getReader();
    return reader.read();
  });
  for (let next = first; !next.done; next = await reader.read()) yield next.value;
}

const tell = (report: Report) => self.postMessage(report);

self.onmessage = async ({ data: { files, year } }: MessageEvent<Job>) => {
  const logs = files.map(
    ({ path, file }, index): Log => ({
      path,
      size: file.size,
      modified: file.lastModified,
      chunks: () => chunksOf(file, index),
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
    local: survey.localFavorites(),
    skipped: survey.linesSkipped,
    unread: survey.unread,
  });
};
