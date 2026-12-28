import type { CSSProperties } from "react";
import { YEAR } from "../lib/site.ts";
import { Logo } from "../ui/Logo.tsx";
import { SignIn } from "./sign-in.tsx";

export default function Home() {
  return (
    <main className="home">
      <header>
        <Logo />
        <span>{YEAR} edition</span>
      </header>
      <section className="welcome">
        <h1>
          How{" "}
          <span className="letters">
            <span className="sr">cooked</span>
            {Array.from("COOKED").map((char, i) => {
              const letter = char.charCodeAt(0) - 65;
              return (
                <i
                  aria-hidden="true"
                  key={"COOKED".slice(0, i + 1)}
                  style={
                    {
                      "--col": letter % 13,
                      "--row": i % 5,
                      "--sheet": Math.floor(letter / 13),
                      animationDelay: `${0.1 + 0.075 * i}s`,
                    } as CSSProperties
                  }
                />
              );
            })}
          </span>{" "}
          are you?
        </h1>
        <div className="invitation">
          <h2>Your year with agents.</h2>
          <p>
            Claude Code, Codex or Claude Cowork. Sign in, pick your folder and press play. Nothing
            to install.
          </p>
          <div className="start">
            <SignIn />
            <a href="/demo" className="sample">
              Watch the demo
            </a>
          </div>
        </div>
      </section>
      <footer>
        <p>
          Prompts, code and file names never leave your computer. Your story is private until you
          share it.
        </p>
      </footer>
    </main>
  );
}
