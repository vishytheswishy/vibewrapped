"use client";
import { useState } from "react";
import { authClient } from "../lib/auth-client.ts";

export function SignInButtons({
  providers,
  next,
}: {
  providers: { id: string; name: string }[];
  next: string;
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
  return (
    <div className="actions">
      {providers.map(({ id, name }, i) => (
        <button
          key={id}
          type="button"
          className={i === 0 ? "button" : "button quiet"}
          disabled={going !== undefined}
          onClick={() => go(id)}
        >
          {going === id ? `Opening ${name}…` : `Continue with ${name}`}
        </button>
      ))}
      {problem && <p role="alert">{problem}</p>}
    </div>
  );
}
