import type { SessionSample } from "../lib/wire.ts";

/** Counts that wait in this browser while someone signs in to save them. */
interface Kept {
  at: number;
  sessions: SessionSample[];
}

const HOUR = 3_600_000;

const answer = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

async function store(mode: IDBTransactionMode): Promise<IDBObjectStore> {
  const opening = indexedDB.open("vibewrapped", 1);
  opening.onupgradeneeded = () => opening.result.createObjectStore("kept");
  return (await answer(opening)).transaction("kept", mode).objectStore("kept");
}

export async function keep(sessions: SessionSample[]): Promise<void> {
  await answer((await store("readwrite")).put({ at: Date.now(), sessions } satisfies Kept, "last"));
}

/** What was kept in the last hour. Anything older may be somebody else's. */
export async function kept(): Promise<SessionSample[]> {
  const last: Kept | undefined = await answer((await store("readonly")).get("last"));
  return last && Date.now() - last.at < HOUR ? last.sessions : [];
}

export async function forget(): Promise<void> {
  await answer((await store("readwrite")).clear());
}
