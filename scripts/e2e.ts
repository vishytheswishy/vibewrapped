/**
 * Walks the whole product: drop a folder, watch, sign in, save, share, delete.
 * Everything is local and invented. Run `bun run build` first, then `bun scripts/e2e.ts`.
 */
import { Database } from "bun:sqlite";
import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import pg from "pg";
import { chromium, devices, type Page, webkit } from "playwright";

const SITE = "http://localhost:3911";
const ISSUER = "http://localhost:3912";
const PG_PORT = "54329";
const root = mkdtempSync(join(tmpdir(), "vibewrapped-e2e-"));
const shots = join(process.cwd(), "shots/e2e");
mkdirSync(shots, { recursive: true });

const running: ChildProcess[] = [];
const run = (command: string, args: string[], env: Record<string, string> = {}) => {
  const { status, stderr, stdout } = spawnSync(command, args, {
    env: { ...process.env, ...env },
    encoding: "utf8",
  });
  if (status !== 0) throw new Error(`${command} failed\n${stdout}\n${stderr}`);
};
function check(what: string, ok: unknown): void {
  if (!ok) throw new Error(`Failed: ${what}`);
  console.log(`  ok  ${what}`);
}

/** Stands in for a sign-in provider. Whoever `person` names is who signs in. */
let person = { sub: "ann", name: "Ann Example" };
let github = { id: 101, login: "example-work", totalContributions: 7 };

/** The same mock issuer handles the GitHub endpoints used by the server. */
async function githubResponse(request: Request, path: string) {
  const { id, login, totalContributions } = github;
  const email = `${login}@example.com`;
  if (path === "/login/oauth/access_token")
    return Response.json({
      access_token: "fixture",
      token_type: "bearer",
      scope: "read:user,user:email",
    });
  if (path === "/user") return Response.json({ id, login, name: "Gail Example", email });
  if (path === "/user/emails") return Response.json([{ email, primary: true, verified: true }]);
  if (path === "/graphql") {
    const { query } = (await request.json()) as { query: string };
    const contributionsCollection = query.includes("contributionCalendar")
      ? {
          contributionCalendar: {
            totalContributions,
            weeks: [
              { contributionDays: [{ date: "2026-01-05", contributionCount: totalContributions }] },
            ],
          },
        }
      : query.includes("pullRequestReviewContributions")
        ? {
            pullRequestReviewContributions: {
              nodes: [],
              pageInfo: { hasNextPage: false, endCursor: null },
            },
          }
        : { totalRepositoriesWithContributedCommits: 0, commitContributionsByRepository: [] };
    return Response.json({ data: { viewer: { id: String(id), login, contributionsCollection } } });
  }
  return new Response("Unexpected route", { status: 404 });
}

async function provider() {
  const { publicKey, privateKey } = await generateKeyPair("RS256");
  const jwk = { ...(await exportJWK(publicKey)), kid: "one", alg: "RS256", use: "sig" };
  const codes = new Map<string, { nonce: string | null; person: typeof person }>();
  return Bun.serve({
    port: 3912,
    async fetch(request) {
      const url = new URL(request.url);
      if (url.pathname.startsWith("/github/"))
        return githubResponse(request, url.pathname.slice(7));
      if (url.pathname === "/.well-known/openid-configuration")
        return Response.json({
          issuer: ISSUER,
          authorization_endpoint: `${ISSUER}/authorize`,
          token_endpoint: `${ISSUER}/token`,
          userinfo_endpoint: `${ISSUER}/me`,
          jwks_uri: `${ISSUER}/jwks`,
          response_types_supported: ["code"],
          subject_types_supported: ["public"],
          id_token_signing_alg_values_supported: ["RS256"],
        });
      if (url.pathname === "/jwks") return Response.json({ keys: [jwk] });
      if (url.pathname === "/authorize") {
        const code = crypto.randomUUID();
        codes.set(code, { nonce: url.searchParams.get("nonce"), person });
        const back = new URL(url.searchParams.get("redirect_uri") ?? "");
        back.searchParams.set("code", code);
        back.searchParams.set("state", url.searchParams.get("state") ?? "");
        return Response.redirect(back.href);
      }
      if (url.pathname === "/token") {
        const form = new URLSearchParams(await request.text());
        const given = codes.get(form.get("code") ?? "");
        if (!given) return Response.json({ error: "invalid_grant" }, { status: 400 });
        // Like OpenAI, this one leaves the email out.
        const claims = { ...given.person, ...(given.nonce ? { nonce: given.nonce } : {}) };
        const idToken = await new SignJWT(claims)
          .setProtectedHeader({ alg: "RS256", kid: "one" })
          .setIssuer(ISSUER)
          .setAudience("test")
          .setIssuedAt()
          .setExpirationTime("5m")
          .sign(privateKey);
        return Response.json({
          access_token: given.person.sub,
          id_token: idToken,
          token_type: "Bearer",
          expires_in: 300,
        });
      }
      if (url.pathname === "/me") return Response.json(person);
      return new Response("Not found", { status: 404 });
    },
  });
}

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const write = (file: string, rows: unknown[]) => {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${rows.map((row) => JSON.stringify(row)).join("\n")}\n`);
};

/** Three invented weeks of Claude logs. Cowork and Claude Code write the same kind of file. */
function inventClaude(folderOf: (session: string) => string, path: string, first = 0): void {
  for (let day = 1; day <= 20; day += 1) {
    const sessionId = id(first + day);
    const base = { sessionId, cwd: "/work/hush-hush" };
    const at = (minute: number) => new Date(Date.UTC(2026, 9, day, 15, minute)).toISOString();
    const rows: unknown[] = [];
    for (let turn = 0; turn < 12; turn += 1) {
      const call = `${first}-${day}-${turn}`;
      const user = { ...base, type: "user" };
      rows.push(
        {
          ...user,
          timestamp: at(turn * 4),
          message: {
            role: "user",
            content:
              turn % 2 ? "ship it!" : "Can you please simplify the mobile button for hush-hush?",
          },
        },
        {
          ...base,
          type: "assistant",
          timestamp: at(turn * 4 + 1),
          message: {
            id: call,
            model: "claude-opus-5-6",
            content: [
              {
                type: "tool_use",
                id: call,
                name: "Write",
                input: { file_path: path, content: "line\n".repeat(90) },
              },
            ],
            usage: { input_tokens: 9, output_tokens: 6_000, cache_read_input_tokens: 90_000 },
          },
        },
        {
          ...user,
          timestamp: at(turn * 4 + 2),
          message: { role: "user", content: [{ type: "tool_result", tool_use_id: call }] },
        },
      );
    }
    write(join(folderOf(sessionId), `${sessionId}.jsonl`), rows);
  }
}

function inventCodex(folder: string): void {
  const row = (minute: number, type: string, payload: unknown) => ({
    timestamp: new Date(Date.UTC(2026, 10, 2, 15, minute)).toISOString(),
    type,
    payload,
  });
  const said = [{ type: "text", text: "fix the hush-hush sheet" }];
  write(join(folder, "2026/11/02/rollout-2026-11-02-one.jsonl"), [
    row(0, "session_meta", { id: id(900), cwd: "/work/hush-hush" }),
    row(0, "turn_context", { model: "gpt-6.3-astra" }),
    row(1, "event_msg", { type: "item_completed", item: { type: "UserMessage", content: said } }),
    row(2, "token_usage_record", {
      response_id: "r1",
      usage: { input_tokens: 100, output_tokens: 5_000 },
    }),
  ]);
}

/** OpenCode's database as it looks while OpenCode is open: everything new is in the second file. */
function inventOpenCode(folder: string) {
  mkdirSync(folder, { recursive: true });
  const db = new Database(join(folder, "opencode.db"));
  db.run("pragma journal_mode = wal");
  db.run("create table session (id text, parent_id text, directory text, time_created integer)");
  db.run("create table message (id text, session_id text, data text)");
  db.run("create table part (id text, message_id text, data text)");
  let made = 0;
  const ask = (text: string) => {
    made += 1;
    const began = Date.UTC(2026, 10, 3, 15, made);
    const say = (id: string, data: unknown, part: unknown) => {
      db.run("insert into message values (?, ?, ?)", [id, `s${made}`, JSON.stringify(data)]);
      db.run("insert into part values (?, ?, ?)", [`p${id}`, id, JSON.stringify(part)]);
    };
    db.run("insert into session values (?, null, '/work/hush-hush', ?)", [`s${made}`, began]);
    say(`q${made}`, { role: "user", time: { created: began } }, { type: "text", text });
    say(
      `a${made}`,
      {
        role: "assistant",
        modelID: "kimi-k2.5",
        time: { created: began + 1_000, completed: began + 50_000 },
        tokens: { input: 9, output: 900, reasoning: 0, cache: { read: 0, write: 0 } },
      },
      { type: "text", text: "Done." },
    );
  };
  ask("fix the hush-hush door");
  return { ask, close: () => db.close() };
}

function inventAntigravity(folder: string): void {
  const step = (minute: number, source: string, type: string, content: string) => ({
    step_index: minute,
    source,
    type,
    status: "DONE",
    created_at: new Date(Date.UTC(2026, 10, 4, 15, minute)).toISOString(),
    content,
  });
  write(join(folder, `antigravity/brain/${id(950)}/.system_generated/logs/transcript.jsonl`), [
    step(0, "USER_EXPLICIT", "USER_INPUT", "<USER_REQUEST>hush-hush, please</USER_REQUEST>"),
    step(1, "MODEL", "PLANNER_RESPONSE", "Done."),
  ]);
}

/** Drops a real folder on the page, the way a file manager does. */
async function dropFolder(page: Page, folder: string) {
  const box = await page.locator(".drop").boundingBox();
  if (!box) throw new Error("There is nowhere to drop a folder.");
  const devtools = await page.context().newCDPSession(page);
  for (const type of ["dragEnter", "dragOver", "drop"] as const)
    await devtools.send("Input.dispatchDragEvent", {
      type,
      x: box.x + box.width / 2,
      y: box.y + 40,
      data: { items: [], files: [folder], dragOperationsMask: 1 },
    });
}

const signIn = async (page: Page) => {
  await page.goto(SITE);
  await page.locator(".more > summary").click();
  await page
    .getByRole("button", { name: /ChatGPT/ })
    .first()
    .click();
  await page.waitForURL("**/me");
};

const byHand = async (page: Page) => {
  await page.getByText("Or pick one app's folder").click();
};

try {
  const data = join(root, "pg");
  run("initdb", ["-D", data, "-U", "postgres", "--auth=trust"]);
  running.push(spawn("postgres", ["-D", data, "-p", PG_PORT, "-k", root], { stdio: "ignore" }));
  const DATABASE_URL = `postgres://postgres@localhost:${PG_PORT}/postgres`;
  for (
    let i = 0;
    spawnSync("pg_isready", ["-h", "localhost", "-p", PG_PORT]).status !== 0;
    i += 1
  ) {
    if (i > 50) throw new Error("Postgres didn't start.");
    await Bun.sleep(200);
  }
  run("bun", ["scripts/migrate.ts"], { DATABASE_URL, DATABASE_URL_UNPOOLED: DATABASE_URL });
  const oidc = await provider();
  const fixture = join(root, "github.cjs");
  writeFileSync(
    fixture,
    `
    const original = global.fetch;
    global.fetch = (input, init) => {
      const url = new URL(input.url ?? input);
      if (["github.com","api.github.com"].includes(url.hostname))
        return original("${ISSUER}/github" + url.pathname, init);
      return original(input, init);
    };`,
  );
  const server = spawn(
    "node",
    [
      "--require",
      fixture,
      "node_modules/next/dist/bin/next",
      "start",
      "-p",
      "3911",
      "-H",
      "127.0.0.1",
    ],
    {
      env: {
        ...process.env,
        DATABASE_URL,
        BETTER_AUTH_URL: SITE,
        BETTER_AUTH_SECRET: "only-for-this-test-only-for-this-test",
        GITHUB_CLIENT_ID: "test",
        GITHUB_CLIENT_SECRET: "test",
        GOOGLE_CLIENT_ID: "",
        CHATGPT_CLIENT_ID: "test",
        CHATGPT_CLIENT_SECRET: "test",
        CHATGPT_DISCOVERY_URL: `${ISSUER}/.well-known/openid-configuration`,
      },
      stdio: ["ignore", "inherit", "inherit"],
    },
  );
  running.push(server);
  for (let i = 0; !(await fetch(SITE).catch(() => null))?.ok; i += 1) {
    if (i > 100) throw new Error("The site didn't start.");
    await Bun.sleep(200);
  }

  const browser = await chromium.launch();
  const ann = await (
    await browser.newContext({ viewport: { width: 1280, height: 900 } })
  ).newPage();
  const problems: string[] = [];
  ann.on("pageerror", (error) => problems.push(error.message));

  await signIn(ann);
  check("a new person signs in without an email", await ann.getByText("Ann Example").count());
  await ann.screenshot({ path: join(shots, "me-empty.png"), fullPage: true });

  const db = new pg.Client(DATABASE_URL);
  await db.connect();
  const { rows } = await db.query(
    "select count(*)::int as n, count(coalesce(access_token, refresh_token, id_token))::int as keys from account",
  );
  check("the sign-in provider's keys aren't kept", rows[0].n === 1 && rows[0].keys === 0);
  // Every upload the page makes, to compare with what's on disk.
  const sent: string[] = [];
  ann.on("request", (request) => {
    if (request.url().endsWith("/api/upload")) sent.push(request.postData() ?? "");
  });
  const home = join(root, "home");
  const code = join(home, ".claude/projects");
  const codex = join(home, ".codex/sessions");
  const cowork = join(home, "Library/Application Support/Claude/local-agent-mode-sessions");
  inventClaude(() => join(code, "-work-app"), "/work/hush-hush/app.ts");
  inventCodex(codex);
  inventClaude(
    (session) => join(cowork, id(801), id(802), `local_${session}`, ".claude/projects/-sessions-x"),
    "/work/hush-hush/report.md",
    100,
  );
  const receipt = ann.locator(".receipt");
  const pick = (page: Page, folder: string) =>
    page.locator('input[type="file"]').setInputFiles(folder);

  await byHand(ann);
  await pick(ann, shots);
  await ann.getByText("There are no chats in there").waitFor();
  check("the wrong folder says so", sent.length === 0);
  await pick(ann, code);
  await receipt.getByText("20 sessions").waitFor();
  await dropFolder(ann, codex);
  await receipt.getByText("21 sessions").waitFor();
  check("picking one app and dropping another adds them up", true);
  appendFileSync(join(codex, "2026/11/02/rollout-2026-11-02-one.jsonl"), "\n");
  await dropFolder(ann, code);
  await ann.getByText("Counting on your computer").waitFor({ state: "detached" });
  await receipt.getByText("21 sessions").waitFor();
  check("the same folder twice counts once", true);
  check(
    "a changed rollout is reopened without dropping it again",
    !(await receipt.getByRole("status").count()),
  );
  const opencode = join(home, ".local/share/opencode");
  const open = inventOpenCode(opencode);
  await pick(ann, opencode);
  await receipt.getByText("22 sessions").waitFor();
  open.ask("and again");
  await pick(ann, opencode);
  await receipt.getByText("23 sessions").waitFor();
  open.close();
  check("an OpenCode database counts, and choosing it again picks up what's new", true);
  const gemini = join(home, ".gemini");
  inventAntigravity(gemini);
  await pick(ann, gemini);
  // OpenCode closed since it was picked, so its file changed and the browser won't open it.
  await receipt.getByText("One file changed after").waitFor();
  await receipt.getByText("22 sessions").waitFor();
  check("a file that changed is left out and named, and the rest still counts", true);
  await pick(ann, opencode);
  await receipt.getByText("24 sessions").waitFor();
  check("choosing it again adds it back, beside Antigravity's hidden folders", true);
  check("nothing is sent before Send", sent.length === 0);
  await receipt.getByText("More phrases, only on this computer").click();
  check(
    "local five-word combinations are counted",
    await receipt.getByText(/please simplify the mobile button/).count(),
  );
  await ann.screenshot({ path: join(shots, "receipt.png"), fullPage: true });
  await receipt.getByRole("button", { name: /send/i }).click();
  await ann.waitForURL(`${SITE}/me/story`, { timeout: 15_000 });
  check("Send goes straight into the story", sent.length === 1);
  check(
    "no prompt, phrase, path or project name was sent",
    !/hush|work|please simplify|ship it/i.test(sent.join()),
  );
  check(
    "only fixed phrase IDs and counts were sent",
    JSON.parse(sent[0] ?? "{}").sessions.some((s: { patterns?: { hits: number[][] } }) =>
      s.patterns?.hits.some((h) => h.length === 4 && h.every(Number.isInteger)),
    ),
  );
  await ann.goto(`${SITE}/me`);
  await ann.getByText("See exact counts by app").click();
  check(
    "the owner can verify coverage for every app",
    (await ann.locator(".sources .source").count()) === 4,
  );
  await ann.screenshot({ path: join(shots, "me.png"), fullPage: true });
  await db.query("UPDATE sample SET data = data - 'patterns' WHERE source = 'claude-code'");
  await ann.reload();
  await ann.getByText("Recount those chats").click();
  check("a legacy save points to the recount", ann.url().endsWith("/me#chats"));
  await byHand(ann);
  await pick(ann, code);
  await receipt.getByText("20 sessions").waitFor();
  await receipt.getByRole("button", { name: /send/i }).click();
  await ann.waitForURL(`${SITE}/me/story`);
  await ann.goto(`${SITE}/me`);
  check(
    "recounting upgrades the same chats once and keeps other apps",
    (await ann.getByText("Recount those chats").count()) === 0 &&
      (await ann.getByText(/24 chats .*244 prompts/).count()),
  );

  const poster = await ann.request.get(`${SITE}/api/poster`);
  check("the poster is a PNG", poster.headers()["content-type"] === "image/png");
  writeFileSync(join(shots, "poster.png"), await poster.body());
  const cards = await Promise.all(
    ["books", "words", "phrases", "nonsense"].map((card) =>
      ann.request.get(`${SITE}/api/poster?card=${card}`),
    ),
  );
  check(
    "each card has its own picture",
    cards.map((card) => card.status()).join() === "200,200,200,404" &&
      !(await cards[0]?.body())?.equals((await cards[1]?.body()) ?? Buffer.of()),
  );
  if (cards[2]) writeFileSync(join(shots, "phrases.png"), await cards[2].body());
  await ann.goto(`${SITE}/me/story`);
  check("the story plays", await ann.getByText(/Ann Example|2026/).count());
  for (let i = 0; i < 18 && !(await ann.locator("#phrases").count()); i++) {
    await ann.getByRole("button", { name: "Next card" }).click();
  }
  await ann
    .getByRole("heading", { name: /ship it 120 prompts in 20 chats/i })
    .waitFor({ state: "attached" });
  await ann.getByRole("button", { name: "How we counted" }).click();
  check(
    "openings skip filler and keep two-word commands",
    (await ann
      .getByRole("dialog")
      .getByText(/Started with “ship it”/)
      .count()) &&
      !(await ann
        .getByRole("dialog")
        .getByText(/can you/i)
        .count()),
  );
  const row = ann.getByRole("row").filter({ hasText: "ship it" });
  check(
    "each phrase shows its prompt, opening and standalone counts",
    (await row.getByRole("cell").allTextContents()).join() === "120,120,120",
  );

  await ann.goto(`${SITE}/me`);
  const phrases = ann.locator('input[value="phrases"]');
  check("prompt patterns are private by default", !(await phrases.isChecked()));
  check(
    "notes are off by default",
    !(await ann
      .locator('input[value="notes"]')
      .isChecked()
      .catch(() => false)),
  );
  await ann.getByRole("button", { name: /make a link/i }).click();
  const address = ann.getByText(`${SITE}/s/`);
  await address.waitFor();
  const link = (await address.textContent())?.trim() ?? "";
  const stranger = await (await browser.newContext()).newPage();
  const shared = await stranger.goto(link);
  check("a stranger can watch the link", shared?.status() === 200);
  check(
    "no phrases or per-app coverage reach the default link",
    !/ship it|oldPrompts/i.test((await shared?.text()) ?? ""),
  );
  await phrases.check();
  await Promise.all([
    ann.waitForResponse((r) => r.request().method() === "POST" && r.url() === `${SITE}/me`),
    ann.getByRole("button", { name: "Save cards" }).click(),
  ]);
  check(
    "the same link can include patterns by choice",
    /ship it/i.test((await (await stranger.reload())?.text()) ?? ""),
  );
  const image = await stranger.locator('meta[property="og:image"]').first().getAttribute("content");
  const preview = await stranger.request.get(image ?? "");
  check("the link unfurls with an image", preview.headers()["content-type"] === "image/png");
  writeFileSync(join(shots, "preview.png"), await preview.body());
  check(
    "a stranger can't get the poster",
    (await stranger.request.get(`${SITE}/api/poster`)).status() === 401,
  );
  for (const origin of ["https://evil.example", "null", ""])
    check(
      `another site can't upload as you (${origin || "no origin"})`,
      (
        await ann.request.post(`${SITE}/api/upload`, {
          data: sent[0],
          headers: { "content-type": "application/json", ...(origin && { origin }) },
        })
      ).status() === 403,
    );

  person = { sub: "bob", name: "Bob Example" };
  const bob = await (await browser.newContext()).newPage();
  await signIn(bob);
  check(
    "someone else sees none of it",
    (await bob.getByRole("link", { name: /play it/i }).count()) === 0,
  );
  await byHand(bob);
  await pick(bob, cowork);
  await bob.locator(".receipt").getByText("20 sessions").waitFor();
  await bob.getByRole("button", { name: /send/i }).click();
  await bob.waitForURL(`${SITE}/me/story`, { timeout: 15_000 });
  await bob.goto(`${SITE}/me`);
  check(
    "someone who only uses Cowork gets a story with no engineers in it",
    (await bob.locator('input[value="cooked"]').count()) === 1 &&
      (await bob.locator('input[value="today"]').count()) === 0 &&
      (await bob.getByRole("button", { name: /leaderboard/i }).count()) === 0,
  );

  /** What signing in with GitHub would have written down for the newest person. */
  const onGitHub = async (login: string) => {
    await db.query(
      `insert into account (id, account_id, provider_id, user_id, login, github)
       select $1, $1, 'github', id, $1, $2 from "user" where name = $3`,
      [
        login,
        JSON.stringify({
          contributions: 2_000,
          streak: { days: 9, first: "2026-04-01", last: "2026-04-09" },
          daysOff: 120,
          features: 30,
          fixes: 45,
          lines: { shipped: 16_000, reviewed: 700 },
        }),
        person.name,
      ],
    );
  };

  // Dan drops his whole home folder before he has an account.
  person = { sub: "dan", name: "Dan Example" };
  const dan = await (
    await browser.newContext({ extraHTTPHeaders: { "x-forwarded-for": "203.0.113.7" } })
  ).newPage();
  const saved: string[] = [];
  dan.on("request", (request) => {
    if (request.method() === "POST") saved.push(request.url());
  });
  await dan.goto(SITE);
  await dan.getByText("want your chats in it too").click();
  const bare = join(root, "bare");
  mkdirSync(join(bare, "Library"), { recursive: true });
  await dropFolder(dan, bare);
  await dan.getByText("There are no chats in there").waitFor();
  check("a home folder without chats says so", true);
  await dropFolder(dan, home);
  await dan.locator(".whole .player").waitFor();
  await dan.waitForTimeout(3_000);
  await dan.screenshot({ path: join(shots, "signed-out.png") });
  check("dropping a home folder plays a story, signed out and with nothing sent", !saved.length);
  await dan.getByRole("button", { name: "How we counted" }).click();
  await dan.getByRole("button", { name: "Close explanation" }).click();
  await dan.locator(".whole .player").waitFor();
  check(
    "closing the explanation keeps the preview open",
    await dan.locator(".whole[open]").count(),
  );
  await dan.getByRole("button", { name: "Close story" }).click();
  await dan.getByText("What saving sends").click();
  await dan.getByText("44 sessions").waitFor();
  check("it found every app", true);
  await dan.screenshot({ path: join(shots, "ready.png"), fullPage: true });
  await dan.getByRole("button", { name: "Save with ChatGPT" }).click();
  await dan.waitForURL(`${SITE}/me/story`, { timeout: 15_000 });
  check(
    "saving it takes one sign-in",
    saved.filter((url) => url.endsWith("/api/upload")).length === 1,
  );
  await dan.goto(`${SITE}/me`);
  check(
    "and logged tokens and lines are on the page",
    (await dan.getByText("Tokens logged").count()) &&
      (await dan.getByText("Lines written").count()),
  );
  await dan.goto(`${SITE}/me?save=1`);
  await dan.getByRole("alert").filter({ hasText: "didn’t keep the counts" }).waitFor();
  check("an expired preview explains how to recover", true);

  // Cat uses the terminal instead, on a computer with every app.
  person = { sub: "cat", name: "Cat Example" };
  const cat = await (
    await browser.newContext({ extraHTTPHeaders: { "x-forwarded-for": "203.0.113.8" } })
  ).newPage();
  await signIn(cat);
  await cat.getByText("Rather use a terminal?").click();
  const command = cat.getByText(/^curl .* sh -s \w+$/);
  await command.waitFor();
  const line = (await command.textContent()) ?? "";
  check("the terminal line is ready", line.startsWith(`curl -fsSL ${SITE}/count | sh -s `));
  await cat.screenshot({ path: join(shots, "terminal.png"), fullPage: true });
  // Not `run`, which would hold up the sign-in provider this process is standing in for.
  const counting = Bun.spawn(["sh", "-c", `${line} 2>&1`], {
    env: { PATH: process.env.PATH, HOME: home, TZ: "UTC" },
  });
  const counter = await new Response(counting.stdout).text();
  await cat.waitForURL(`${SITE}/me/story`, { timeout: 15_000 });
  check("one line counts every app, and the page starts the story itself", true);
  check(
    "the counter says whose page it is and what it sent",
    /Cat Example's page/.test(counter) && /44 sessions/.test(counter),
  );
  check("the counter prints nothing out of a chat", !/hush|please build/i.test(counter));
  check(
    "a made-up code is refused",
    (
      await fetch(`${SITE}/api/upload`, {
        method: "POST",
        headers: { authorization: `Bearer ${"0".repeat(32)}`, "content-type": "application/json" },
        body: sent[0],
      })
    ).status === 401,
  );

  // Four sign-ins this quickly from one address would be refused, so the phone gets its own.
  person = { sub: "eve", name: "Eve Example" };
  const phone = await (
    await browser.newContext({
      ...devices["iPhone 15"],
      extraHTTPHeaders: { "x-forwarded-for": "203.0.113.9" },
    })
  ).newPage();
  await phone.goto(SITE);
  check(
    "a phone gets one button and is never asked for a folder",
    (await phone.locator(".start button:visible").count()) === 1 &&
      (await phone.locator(".drop").count()) === 0,
  );
  await signIn(phone);
  check(
    "a phone says where the chats are",
    await phone.getByText("Your chats are on your computer, not your phone").count(),
  );
  await onGitHub("eve-gh");
  await phone.goto(`${SITE}/me/story`);
  await phone
    .getByRole("heading", { name: "Your longest GitHub streak" })
    .waitFor({ state: "attached" });
  check("a year on GitHub is a story on a phone", true);
  await phone.waitForTimeout(3_000);
  await phone.screenshot({ path: join(shots, "phone-story.png") });
  await phone.goto(`${SITE}/me`);
  await phone.screenshot({ path: join(shots, "phone-me.png"), fullPage: true });

  person = { sub: "fay", name: "Fay Example" };
  const mac = await webkit.launch();
  const safari = await (
    await mac.newContext({ extraHTTPHeaders: { "x-forwarded-for": "203.0.113.10" } })
  ).newPage();
  await signIn(safari);
  await byHand(safari);
  await safari.getByRole("button", { name: "Claude Cowork" }).click();
  check(
    "Safari sends Cowork people to Chrome",
    await safari.getByText("Open this page in Chrome or Edge").count(),
  );
  await safari.getByRole("button", { name: "Claude Code" }).click();
  await pick(safari, code);
  await safari.locator(".receipt").getByText("20 sessions").waitFor();
  check("Safari reads Claude Code", true);
  await mac.close();

  const gail = await (
    await browser.newContext({
      extraHTTPHeaders: { "x-forwarded-for": "203.0.113.11" },
      viewport: { width: 390, height: 844 },
    })
  ).newPage();
  const authorizations: URLSearchParams[] = [];
  await gail.route("https://github.com/login/oauth/authorize**", async (route) => {
    const params = new URL(route.request().url()).searchParams;
    authorizations.push(params);
    const back = new URL(params.get("redirect_uri") ?? "");
    back.searchParams.set("code", crypto.randomUUID());
    back.searchParams.set("state", params.get("state") ?? "");
    await route.fulfill({ status: 302, headers: { location: back.href } });
  });
  await gail.goto(SITE);
  await gail.getByRole("button", { name: "Find out with GitHub" }).click();
  await gail.getByText("@example-work").waitFor();
  check(
    "a low-activity account explains its GitHub count",
    await gail.getByText(/Only 7 contributions/).count(),
  );
  await byHand(gail);
  await pick(gail, codex);
  await gail.getByRole("button", { name: /send these numbers/i }).click();
  await gail.waitForURL(`${SITE}/me/story`);
  await gail.goto(`${SITE}/me`);
  const switchGitHub = async (account: typeof github) => {
    github = account;
    await gail.getByText("Refresh or switch GitHub").click();
    await gail.getByRole("button", { name: "Choose GitHub account" }).click();
    await gail
      .getByText(`${account.totalContributions.toLocaleString("en-US")} GitHub contributions`)
      .waitFor();
  };
  await switchGitHub({ id: 102, login: "example-personal", totalContributions: 1830 });
  check(
    "switching GitHub keeps the same saved chats",
    (await gail.getByText(/1 chat .*1 prompt/).count()) &&
      (await gail.getByText("@example-personal").count()),
  );
  await gail.screenshot({ path: join(shots, "switch.png"), fullPage: true });
  await switchGitHub({ ...github, totalContributions: 1837 });
  await switchGitHub({ id: 101, login: "example-work", totalContributions: 8 });
  check(
    "switching back selects the latest refresh with no repo permissions",
    authorizations.length === 4 &&
      authorizations.every(
        (p, i) =>
          p.get("scope") === "read:user user:email" && (!i || p.get("prompt") === "select_account"),
      ),
  );
  const accounts =
    await db.query(`SELECT count(*)::int AS n, count(distinct user_id)::int AS people, count(coalesce(access_token, refresh_token, id_token))::int AS keys
     FROM account WHERE provider_id='github' AND login IN ('example-work','example-personal')`);
  check(
    "two linked accounts, one person, no provider tokens",
    accounts.rows[0].n === 2 && accounts.rows[0].people === 1 && accounts.rows[0].keys === 0,
  );

  const onBoard = async () => {
    await stranger.goto(`${SITE}/leaderboard`);
    return stranger.locator(".leaderboard li", { hasText: "Ann Example" }).count();
  };
  person = { sub: "ann", name: "Ann Example" };
  await onGitHub("ann-gh");
  await ann.reload();
  await ann.screenshot({ path: join(shots, "me-github.png"), fullPage: true });
  check("nobody is on the leaderboard without asking", (await onBoard()) === 0);
  await ann.getByRole("button", { name: "Put me on the leaderboard" }).click();
  await ann.getByRole("button", { name: "Take me off" }).waitFor();
  check("anyone can see the leaderboard once they join", (await onBoard()) === 1);
  await stranger.screenshot({ path: join(shots, "leaderboard.png"), fullPage: true });
  await ann.getByRole("button", { name: "Take me off" }).click();
  await ann.getByRole("button", { name: "Put me on the leaderboard" }).waitFor();
  check("and it forgets them when they leave", (await onBoard()) === 0);

  await ann.getByRole("button", { name: /turn off/i }).click();
  await ann.getByRole("button", { name: /make a link/i }).waitFor();
  check("a link that's turned off stops working", (await stranger.goto(link))?.status() === 404);

  await ann.getByRole("button", { name: "Delete account" }).click();
  await ann.getByRole("button", { name: "Delete everything" }).click();
  await ann.waitForURL(`${SITE}/`);
  person = { sub: "ann", name: "Ann Example" };
  await signIn(ann);
  check(
    "deleting an account deletes its numbers",
    (await ann.getByRole("link", { name: /play it/i }).count()) === 0,
  );
  check(`no page errors ${problems.join("; ")}`, problems.length === 0);
  await db.end();
  await browser.close();
  oidc.stop(true);
} finally {
  for (const child of running) child.kill();
  await Bun.sleep(500);
  rmSync(root, { recursive: true, force: true });
}
process.exit(0);
