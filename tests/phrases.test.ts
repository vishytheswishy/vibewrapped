import { expect, test } from "bun:test";
import { uploadsOf } from "../collector/receipt.ts";
import { Survey } from "../collector/survey.ts";
import { demoSamples } from "../src/lib/demo.ts";
import {
  ACTIVE_PHRASES,
  bestPhrases,
  type Hit,
  hearPrompt,
  PHRASES,
  patternsOf,
  printed,
  zero,
} from "../src/lib/phrases.ts";
import { onlyScenes, tellStory } from "../src/lib/story.ts";
import { vocabulary } from "../src/lib/vocabulary.ts";
import { sessionSample, upload } from "../src/lib/wire.ts";
import { phraseContrast } from "../src/story/words.ts";

const at = Date.UTC(2026, 6, 1);
function count(texts: string[]) {
  const survey = new Survey({ year: 2026, exclude: [] });
  const chat = survey.session("codex", "s1", "session");
  for (const [i, text] of texts.entries()) chat.prompt(at + i * 1000, text);
  return survey;
}

test("demo phrase counts agree with the words in each chat and show a real rate difference", () => {
  const samples = demoSamples();
  const consistent = samples.every(({ patterns, spoken }) =>
    (patterns?.hits ?? []).every(([id, count]) =>
      Object.keys(vocabulary(PHRASES[id] ?? "").words).every(
        (word) => (spoken.words[word] ?? 0) >= count,
      ),
    ),
  );
  expect(consistent).toBe(true);
  const patterns = patternsOf(samples);
  expect(patterns && phraseContrast(patterns)).toContain("as often in Claude as in Codex");
});

test("the public phrase catalog is unique, readable and stable for saved IDs", () => {
  const original = PHRASES.slice(0, 186).join("\n");
  expect(new Bun.CryptoHasher("sha256").update(original).digest("hex")).toBe(
    "77e7719be64d5dd8462b1c5c0964ae14cc9c90f3ab60dba88bb1ba42cc51f58e",
  );
  expect(new Set(PHRASES).size).toBe(PHRASES.length);
  for (const [id, phrase] of PHRASES.entries()) {
    const hits = new Map<number, Hit>();
    hearPrompt(phrase, hits, new Map());
    if (ACTIVE_PHRASES.has(phrase)) expect(hits.get(id)).toEqual({ count: 1, starts: 1, whole: 1 });
    else expect(hits.has(id)).toBe(false);
  }
});

test("each phrase counts once per prompt and can be its opening or its entire text", () => {
  const survey = count(["Ship it, SHIP IT!", "ship it!", "okay ship it", "Ship it."]);
  const [sample] = survey.finish();
  expect(sample?.patterns).toMatchObject({ eligible: 4, short: 3, questions: 0 });
  expect(sample?.patterns?.hits).toContainEqual([PHRASES.indexOf("ship it"), 4, 3, 2]);
  expect(patternsOf(survey.finish())?.top[0]).toEqual({
    phrase: "ship it",
    count: 4,
    starts: 3,
    whole: 2,
  });
});

test("filler never wins, even as the most common opener or the entire prompt", () => {
  const survey = count([
    ...Array(12).fill("Can you?"),
    ...Array(6).fill("Could we please?"),
    ...Array(5).fill("we want"),
    ...Array(4).fill("Can you ship it?"),
    ...Array(3).fill("ship it!"),
  ]);
  const sessions = survey.finish();
  const [sample] = sessions;
  expect(sample?.patterns?.hits).toEqual([[PHRASES.indexOf("ship it"), 7, 3, 3]]);
  expect(patternsOf(sessions)).toMatchObject({
    eligible: 30,
    top: [{ phrase: "ship it", count: 7, starts: 3, whole: 3 }],
    opener: { phrase: "ship it", count: 3 },
  });
  expect(survey.localFavorites()).toEqual([]);
});

test("an older save can contain retired filler IDs without putting them back on cards", () => {
  const [sample] = count(Array(12).fill("ok")).finish();
  if (!sample?.patterns) throw new Error("Missing session");
  sample.patterns.hits = [
    [PHRASES.indexOf("can you"), 9, 9, 9],
    [PHRASES.indexOf("i think"), 3, 3, 3],
  ];
  expect(sessionSample.safeParse(sample).success).toBe(true);
  expect(patternsOf([sample])).toMatchObject({ eligible: 12, top: [], opener: null });
  expect(patternsOf(count(Array(3).fill("could you")).finish())).toBeNull();
});

test("keep natural commands intact and never join words across a filler", () => {
  const survey = count(
    ["ship can you it", "ship it", "full send", "fix this", "run the tests"].flatMap((phrase) =>
      Array(3).fill(phrase),
    ),
  );
  const patterns = patternsOf(survey.finish());
  expect(patterns?.top.map((p) => p.phrase).sort()).toEqual([
    "fix this",
    "full send",
    "run the tests",
    "ship it",
  ]);
  expect(patterns?.top.find((p) => p.phrase === "ship it")?.count).toBe(3);
  expect(survey.localFavorites().some((p) => p.phrase.includes("can you"))).toBe(false);
});

test("a hidden word, code block, link, sentence or pasted message cannot join two fragments", () => {
  const input = [
    "ship company it",
    "ship Acme123 it",
    "ship /work/a it",
    "ship [a] it",
    "ship https://example.com it",
    "ship `log` it",
    "ship <context>yes</context> it",
    "ship. it",
    "ship, it",
    "ship it ".repeat(150),
    "> ship it",
    "ship",
    "it",
    "constructor",
    "Context handoff (full_thread_summary): ship it",
    "[Historical user; user_message; x] ship it",
    "read\n```js\nship it\n```",
    "ship user@example.com it",
    "/full send",
  ];
  const [sample] = count(input).finish();
  expect(sample?.patterns?.hits).toEqual([]);
  expect(sample?.prompts.length).toBe(input.length - 2);
});

test("two through five word patterns stay local unless in the public catalog", () => {
  const survey = count(Array(4).fill("please simplify the mobile button"));
  expect(survey.localFavorites()[0]).toEqual({
    phrase: "please simplify the mobile button",
    count: 4,
  });
  const sessions = survey.finish();
  const [body] = uploadsOf(sessions, 2026);
  expect(upload.safeParse(body).success).toBe(true);
  expect(JSON.stringify(body)).not.toContain("please simplify");
  expect(JSON.stringify(body)).not.toContain("local");
  for (const invalid of [
    { eligible: 5, short: 1, questions: 1, hits: [] },
    { eligible: 3, short: 1, questions: 1, hits: [[1, 0, 0, 0]] },
    { eligible: 3, short: 1, questions: 1, hits: [["secret", 1, 1, 1]] },
    { eligible: 3, short: 1, questions: 1, hits: [[PHRASES.length, 1, 1, 1]] },
    {
      eligible: 3,
      short: 1,
      questions: 1,
      hits: [
        [1, 1, 1, 1],
        [1, 1, 1, 1],
      ],
    },
    { eligible: 3, short: 1, questions: 1, hits: [[1, 1, 1, 2]] },
    { eligible: 3, short: 1, questions: 1, hits: [[1, 4, 1, 1]] },
    { eligible: 3, short: 1, questions: 1, hits: [], text: "secret" },
  ])
    expect(sessionSample.safeParse({ ...sessions[0], patterns: invalid }).success).toBe(false);
});

test("compares catchphrase rates across apps with enough observations, excluding older uploads", () => {
  const survey = count([...Array(10).fill("ship it"), ...Array(90).fill("okay")]);
  const second = survey.session("claude-code", "s2", "session");
  for (let i = 0; i < 50; i++) second.prompt(at, i < 15 ? "ship it" : "yes");
  const patterns = patternsOf(survey.finish());
  if (!patterns) throw new Error("No patterns");
  expect(patterns.byApp).toEqual([
    { app: "codex", eligible: 100, count: 10 },
    { app: "claude-code", eligible: 50, count: 15 },
  ]);
  expect(phraseContrast(patterns)).toBe("You used “ship it” 3× as often in Claude as in Codex.");
  expect(
    phraseContrast({ ...patterns, byApp: patterns.byApp.map((a) => ({ ...a, eligible: 20 })) }),
  ).toBeUndefined();
});

test("longer phrases beat fragments, ties are deterministic and swears are masked", () => {
  const ranked = bestPhrases(
    ["fix it", "please fix it", "run it", "of the"].map((phrase) => ({
      ...zero(),
      phrase,
      count: 6,
    })),
    3,
  );
  expect(ranked.map((p) => p.phrase)).toEqual(["please fix it", "run it"]);
  expect(printed("i fucking love it")).toBe("I f**k love it");
  expect(patternsOf(count(Array(3).fill("what the fuck")).finish())?.top[0]?.phrase).toBe(
    "what the f**k",
  );
});

test("coverage survives adding a legacy upload, without inferring any word order", () => {
  const survey = count(["can you fix it?", "Can you fix it?", "can you fix it?"]);
  const other = survey.session("claude-code", "s2", "session");
  other.prompt(at, "Fix it");
  for (let i = 0; i < 10; i++) survey.session("codex", "a", "subagent").prompt(at, "go ahead");
  const sessions = survey.finish();
  const one = sessions.find((s) => s.kind === "session");
  if (!one) throw new Error("No session");
  const old = { ...one, id: "9".repeat(32), patterns: undefined, prompts: [one.start] };
  const mixed = [...sessions, old];
  expect(patternsOf([old])).toBeNull();
  expect(patternsOf(mixed)).toMatchObject({
    uncounted: 1,
    eligible: 4,
    questions: 3,
    chats: 2,
    opener: null,
    byApp: [
      { app: "codex", count: 3 },
      { app: "claude-code", count: 1 },
    ],
  });
  expect(patternsOf(mixed)?.top[0]?.phrase).toBe("fix it");
  const story = tellStory(mixed, { name: "a", timeZone: "UTC", year: 2026, github: null });
  if (!story) throw new Error("No story");
  expect(onlyScenes(story, ["words"]).phrases).toBeNull();
  expect(onlyScenes(story, ["words"]).coverage).toEqual([]);
  expect(onlyScenes(story, ["phrases"]).phrases?.byApp).toEqual([]);
  expect(onlyScenes(story, ["phrases", "app"]).phrases).toEqual(story.phrases);
});
