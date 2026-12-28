import Link from "next/link";
import { providers, viewer } from "../lib/auth.ts";
import { SignInButtons } from "./sign-in-buttons.tsx";

/** Sign-in buttons for the providers that are set up, or a way in for someone signed in. */
export async function SignIn({ next = "/me" }: { next?: string }) {
  if (await viewer())
    return (
      <Link className="button" href={next}>
        See how you fared
      </Link>
    );
  if (providers.length === 0) return <p>Sign-in isn't set up on this copy yet.</p>;
  return <SignInButtons providers={providers} next={next} />;
}
