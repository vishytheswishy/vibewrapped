import { SITE_URL } from "../../lib/site.ts";
import { repository } from "../../ui/Logo.tsx";

/** The runtime for computers that don't have one, straight from its makers and checked against these. */
const BUN = "bun-v1.4.4";
const SUMS = {
  "darwin-aarch64": "c240d7f0ccb90c263a849fcdb09b7ee62630d921348ed6aafda86b9d577bc510",
  "darwin-x64-baseline": "d4a155adfbfd09155eb3ba05c9e3a544f39297d7a68616d3c7759f67ab5c47dc",
  "linux-aarch64": "baa6bb36f51d6e58561e02bbea825038a9df454f673d6d776e8bbf86f8c7850e",
  "linux-x64-baseline": "e0446eb55995772eb9894bebae9a6be368d985a8b9271ee124486f9946eedd76",
};

const cases = Object.entries(SUMS)
  .map(([build, sum]) => {
    const [system, chip] = build.split("-");
    const uname = `${system === "darwin" ? "Darwin" : "Linux"}-${
      chip === "x64" ? "x86_64" : system === "darwin" ? "arm64" : "aarch64"
    }`;
    return `    ${uname}) build=${build} sum=${sum} ;;`;
  })
  .join("\n");

const script = `#!/bin/sh
# vibewrapped: counts the chats that Claude, Codex, OpenCode and Antigravity saved on this
# computer, and sends the counts to the page you copied this from. It never sends prompts,
# replies, code, file names or project names. It installs nothing and cleans up after itself.
# Source: ${repository}
set -eu

main() {
  site='${SITE_URL}'
  code="\${1:-}"
  [ -n "$code" ] || { echo "Copy the whole line from $site/me, with the code at the end." >&2; exit 1; }
  work=$(mktemp -d)
  trap 'rm -rf "$work"' EXIT
  curl -fsSL "$site/count.js" -o "$work/count.mjs"

  if command -v node >/dev/null 2>&1 && node -e 'process.exit(parseInt(process.versions.node) >= 20 ? 0 : 1)'; then
    node "$work/count.mjs" "$site" "$code"
    return
  fi
  case "$(uname -s)-$(uname -m)" in
${cases}
    *) echo "This computer isn't supported yet. Pick your folder on the page instead." >&2; exit 1 ;;
  esac
  echo "Fetching Bun to run the counter. It's deleted right after."
  curl -fsSL "https://github.com/oven-sh/bun/releases/download/${BUN}/bun-$build.zip" -o "$work/bun.zip"
  if command -v shasum >/dev/null 2>&1; then
    echo "$sum  $work/bun.zip" | shasum -a 256 -c - >/dev/null
  else
    echo "$sum  $work/bun.zip" | sha256sum -c - >/dev/null
  fi
  unzip -q "$work/bun.zip" -d "$work"
  "$work/bun-$build/bun" "$work/count.mjs" "$site" "$code"
}

# Nothing runs until the whole file has arrived.
main "$@"
`;

export const dynamic = "force-dynamic";

export const GET = () =>
  new Response(script, { headers: { "content-type": "text/plain; charset=utf-8" } });
