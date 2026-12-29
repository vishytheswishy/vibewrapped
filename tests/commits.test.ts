import { expect, test } from "bun:test";
import { commitKind, commitsIn } from "../src/lib/commits.ts";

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
    'git commit -m "$MESSAGE"',
    "git commit -F /tmp/message",
    "ls",
  ])
    expect(commitsIn(command)).toEqual([]);
});
