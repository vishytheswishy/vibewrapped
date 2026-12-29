"use client";
import { useState } from "react";
import type { Provider } from "../lib/auth.ts";
import { authClient } from "../lib/auth-client.ts";

export function SignInButtons({
  providers,
  next = "/me/story",
  say = "Continue with",
  quiet = false,
}: {
  providers: Provider[];
  /** Where to land. Someone without a story yet goes on to `/me` from there. */
  next?: string;
  say?: string;
  quiet?: boolean;
}) {
  const [problem, setProblem] = useState<string>();
  const [going, setGoing] = useState<string>();
  async function go(provider: string) {
    setGoing(provider);
    setProblem(undefined);
    const { error } = await authClient.signIn.social({ provider, callbackURL: next });
    if (!error) return;
    setGoing(undefined);
    setProblem("Sign-in didn't start. Try again in a moment.");
  }
  if (providers.length === 0) return <p>Sign-in isn't set up on this copy yet.</p>;
  return (
    <div className="actions">
      {providers.map(({ id, name }, i) => (
        <button
          key={id}
          type="button"
          className={i === 0 && !quiet ? "button" : "button quiet"}
          disabled={going !== undefined}
          onClick={() => go(id)}
        >
          {going === id ? `Opening ${name}…` : `${say} ${name}`}
        </button>
      ))}
      {problem && <p role="alert">{problem}</p>}
    </div>
  );
}
