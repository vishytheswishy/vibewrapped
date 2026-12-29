"use client";
import { useEffect, useState } from "react";
import { authClient } from "../../lib/auth-client.ts";

export function Copy({ text, label }: { text: string; label: string }) {
  const [said, setSaid] = useState(label);
  useEffect(() => {
    if (said === label) return;
    const timer = setTimeout(() => setSaid(label), 2000);
    return () => clearTimeout(timer);
  }, [said, label]);
  return (
    <div className="copy">
      <code>{text}</code>
      <button
        type="button"
        className="button"
        onClick={() =>
          navigator.clipboard.writeText(text).then(
            () => setSaid("Copied"),
            () => setSaid("Select it and copy"),
          )
        }
      >
        <span aria-live="polite">{said}</span>
      </button>
    </div>
  );
}

export function LinkAccount({ id, name, label }: { id: string; name: string; label?: string }) {
  const [problem, setProblem] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      className="button quiet"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        try {
          const { error } = await authClient.linkSocial({
            provider: id,
            callbackURL: "/me",
            errorCallbackURL: "/me?linkFailed=1",
            ...(id === "github" && { additionalParams: { prompt: "select_account" } }),
          });
          setProblem(Boolean(error));
        } catch {
          setProblem(true);
        } finally {
          setBusy(false);
        }
      }}
    >
      {busy
        ? `Opening ${name}…`
        : problem
          ? `${name} didn't open. Try again`
          : (label ?? `Also sign in with ${name}`)}
    </button>
  );
}

export function SignOut() {
  return (
    <button
      type="button"
      className="button quiet"
      onClick={async () => {
        await authClient.signOut();
        window.location.assign("/");
      }}
    >
      Sign out
    </button>
  );
}

export function DeleteAccount() {
  const [sure, setSure] = useState(false);
  const [problem, setProblem] = useState<string>();
  if (!sure)
    return (
      <button type="button" className="button quiet" onClick={() => setSure(true)}>
        Delete account
      </button>
    );
  return (
    <fieldset>
      <legend>Delete account</legend>
      <p>
        This deletes your account, every number you uploaded and your share link. It can't be
        undone.
      </p>
      <button
        type="button"
        className="button danger"
        onClick={async () => {
          const { error } = await authClient.deleteUser();
          if (!error) window.location.assign("/");
          else
            setProblem(
              error.code === "SESSION_EXPIRED" || error.code === "SESSION_NOT_FRESH"
                ? "You signed in a while ago. Sign out, sign in again, then delete."
                : "That didn't work, and nothing was deleted. Try again.",
            );
        }}
      >
        Delete everything
      </button>
      <button type="button" className="button quiet" onClick={() => setSure(false)}>
        Keep it
      </button>
      {problem && <p role="alert">{problem}</p>}
    </fieldset>
  );
}
