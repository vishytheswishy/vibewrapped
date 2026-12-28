import type { CSSProperties } from "react";
import { Credit, Logo, repository } from "../ui/Logo.tsx";
import { SignIn } from "./sign-in.tsx";

export default function Home() {
  return (
    <main className="home">
      <header>
        <Logo />
        <Credit />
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
          Your chats, prompts, code and file names stay on your computer. Your story is private
          until you share it.
        </p>
        <nav aria-label="More">
          <a href="/leaderboard">Leaderboard</a>
          <a href="/privacy">Privacy</a>
          <a href={repository} target="_blank" rel="noreferrer">
            Source on GitHub
          </a>
        </nav>
      </footer>
    </main>
  );
}
