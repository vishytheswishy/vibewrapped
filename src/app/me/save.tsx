"use client";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { send } from "../../ui/folders.ts";
import { forget, kept } from "../../ui/kept.ts";

/** Saves what this browser counted before its owner signed in, because they asked it to. */
export function Save({ year }: { year: number }) {
  const router = useRouter();
  const [problem, setProblem] = useState<string>();
  const begun = useRef(false);
  const save = useCallback(async () => {
    setProblem(undefined);
    try {
      const sessions = await kept().catch(() => []);
      if (!sessions.length) {
        router.replace("/me?recount=1#chats");
        return;
      }
      await send(sessions, year);
      await forget().catch(() => {});
      router.replace("/me/story");
    } catch (error) {
      setProblem(error instanceof Error ? error.message : "That didn't work. Try again.");
    }
  }, [router, year]);
  useEffect(() => {
    if (begun.current) return;
    begun.current = true;
    void save();
  }, [save]);
  return problem ? (
    <>
      <p role="alert">{problem}</p>
      <button type="button" className="button" onClick={save}>
        Try again
      </button>
    </>
  ) : (
    <div role="status">
      <p>Saving your numbers…</p>
      <progress className="meter" />
    </div>
  );
}
