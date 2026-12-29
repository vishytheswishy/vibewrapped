import { expect, test } from "bun:test";
import { commitKind, commitsIn } from "../src/lib/commits.ts";
import { commitsMade, movesWork, writtenBy } from "../src/lib/shell.ts";

test("a commit's first words say whether it built or fixed something", () => {
  for (const subject of ["Add dark mode", "feat(ui)!: tabs", "console: show the queue", "Made it"])
    expect(commitKind(subject)).toBe("features");
  for (const subject of [
    "fix: login",
    "Fixes the build",
    "api: handle empty lists",
    "Stop the leak",
    'Revert "Add dark mode"',
    "Work around a bug in Safari",
  ])
    expect(commitKind(subject)).toBe("fixes");
  for (const subject of ["docs: fix a typo", "Merge branch 'main'", "chore: add lint", "wip", ""])
    expect(commitKind(subject)).toBe("other");
});

test("commits are found in the ways agents write them", () => {
  expect(commitsIn('git add -A && git commit -m "Fix the build"')).toEqual(["fixes"]);
  expect(commitsIn("git -C ../app commit -qam 'Add tabs'; git push")).toEqual(["features"]);
  expect(
    commitsIn(
      `git commit -m "$(cat <<'EOF'\nAdd "tabs" that don't break\n\nFix nothing; promise.\nEOF\n)" && git push`,
    ),
  ).toEqual(["features"]);
  expect(commitsIn("git commit -F - <<'EOF'\nfix: a leak\n\nMore.\nEOF\ngit status")).toEqual([
    "fixes",
  ]);
  expect(commitsIn('git commit -m "Add a"\ngit commit --message="Fix b"')).toEqual([
    "features",
    "fixes",
  ]);
});

test("talking about a commit, or changing the last one, isn't a new one", () => {
  for (const command of [
    'rg "git commit -m" docs',
    "git log --grep 'git commit'",
    'git commit --amend -m "Add tabs"',
    "gt modify -m 'fix: tweak'",
    "echo git commit -m 'fix: typo'",
    "git log --oneline --grep 'commit'",
    "ls",
  ])
    expect(commitsIn(command)).toEqual([]);
});

test("successful commits use the subject git printed, including file messages and Graphite", () => {
  const seen = new Set<string>();
  const printed = "[main 7fede32] Fix the bug\n 1 file changed, 4 insertions(+)";
  expect(commitsMade("git commit -F msg", printed, seen)).toEqual(["fixes"]);
  expect(commitsMade("gt create -m 'Add tabs'", printed, seen)).toEqual([]);
  expect(commitsMade("gt c -am 'Add tabs'", "", seen)).toEqual(["features"]);
  expect(commitsMade("gt modify -c -m 'fix: typo'", "", seen)).toEqual(["fixes"]);
  expect(commitsMade("git commit -qF msg", "", seen)).toEqual(["other"]);
  expect(commitsMade('git commit -m "$MSG"', "", seen)).toEqual(["other"]);
  expect(commitsMade("git commit --amend", printed, new Set())).toEqual([]);
  expect(commitsMade("git checkout main", printed, new Set())).toEqual([]);
  expect(commitsMade('rg "git commit" logs', printed, new Set())).toEqual([]);
  expect(
    commitsMade(
      "git commit -m 'Add tabs' || true",
      "nothing to commit, working tree clean",
      new Set(),
    ),
  ).toEqual([]);
  expect(commitsMade("gt modify", printed, new Set())).toEqual([]);
  expect(commitsMade("gt create", printed, new Set())).toEqual(["fixes"]);
  expect(
    commitsMade("git commit -m 'fix: one' && git commit -m 'Add two'", printed, new Set()),
  ).toEqual(["fixes", "features"]);
});

test("git operations count only when invoked", () => {
  expect(movesWork("git -C '/tmp/repo' restore app.ts")).toBe(true);
  expect(movesWork("cd repo && gt co dashboard")).toBe(true);
  expect(movesWork("git log --grep='git checkout foo'")).toBe(false);
  expect(movesWork("git commit -m 'Fix merge conflicts'")).toBe(false);
  expect(movesWork("cat > deploy.sh <<END\ngit pull\nEND")).toBe(false);
});

test("shell writes need a complete document and a code destination", () => {
  const command = [
    "cat > a.ts <<'END'",
    "a",
    "",
    "  b",
    "END",
    'cat <<"EOF" >> b.py',
    "a",
    "b",
    "EOF",
    "tee -a c.rs <<-EOF",
    "\tlet a = 1;",
    "\tEOF",
    "cat >/tmp/d.ts <<EOF",
    "a",
    "EOF",
    "cat > notes.md <<EOF",
    "a",
    "EOF",
    "cat > e.ts <<EOF",
    "never closed",
  ].join("\n");
  expect(writtenBy(command)).toEqual([
    { path: "a.ts", lines: 3 },
    { path: "b.py", lines: 2 },
    { path: "c.rs", lines: 1 },
  ]);
});
