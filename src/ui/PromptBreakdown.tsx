import { APPS, type Story } from "../lib/story.ts";
import { count, n, phraseContrast } from "../story/words.ts";

const rate = new Intl.NumberFormat("en-US", { style: "percent", maximumFractionDigits: 1 });

export function PromptBreakdown({ patterns }: { patterns: NonNullable<Story["phrases"]> }) {
  const { top, opener, eligible, short, questions, byApp } = patterns;
  const first = top[0];
  const comparison = phraseContrast(patterns);
  return (
    <>
      {first && byApp.length > 1 && (
        <>
          <p>{comparison ?? `How often you used “${first.phrase}” in each app`}</p>
          <dl className="phrase-rates">
            {byApp.map(({ app, count, eligible }) => (
              <div key={app}>
                <dt>{APPS[app]}</dt>
                <dd>
                  {n(count)} of {n(eligible)} ·{" "}
                  {count && count / eligible < 0.001 ? "under 0.1%" : rate.format(count / eligible)}
                </dd>
              </div>
            ))}
          </dl>
        </>
      )}
      <h3>In {count(eligible, "prompt")}</h3>
      {first && (
        <table className="phrase-counts">
          <caption className="sr">
            Prompts that contained each phrase, started with it or used it alone
          </caption>
          <thead>
            <tr>
              <th scope="col">Phrase</th>
              <th scope="col">Used</th>
              <th scope="col">Opened</th>
              <th scope="col">Alone</th>
            </tr>
          </thead>
          <tbody>
            {top.map(({ phrase, count, starts, whole }) => (
              <tr key={phrase}>
                <th scope="row">“{phrase}”</th>
                <td>{n(count)}</td>
                <td>{n(starts)}</td>
                <td>{n(whole)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <dl>
        {opener && (
          <div>
            <dt>Started with “{opener.phrase}”</dt>
            <dd>{n(opener.count)}</dd>
          </div>
        )}
        <div>
          <dt>Three words or fewer</dt>
          <dd>{n(short)}</dd>
        </div>
        <div>
          <dt>Had a question mark</dt>
          <dd>{n(questions)}</dd>
        </div>
      </dl>
    </>
  );
}
