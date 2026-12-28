/**
 * The only language names that may leave someone's computer. A file's ending picks
 * one; prose, data and anything unlisted counts as lines in no language.
 */
const ENDINGS = {
  TypeScript: "ts tsx mts cts",
  JavaScript: "js jsx mjs cjs",
  Python: "py pyi",
  Rust: "rs",
  Go: "go",
  Swift: "swift",
  Zig: "zig",
  C: "c h",
  "C++": "cc cpp cxx hh hpp hxx",
  "C#": "cs",
  "Objective-C": "m mm",
  Java: "java",
  Kotlin: "kt kts",
  Scala: "scala",
  Ruby: "rb",
  PHP: "php",
  Elixir: "ex exs",
  Erlang: "erl",
  Haskell: "hs",
  OCaml: "ml mli",
  Clojure: "clj cljs cljc",
  Dart: "dart",
  Lua: "lua",
  R: "r",
  Julia: "jl",
  Nix: "nix",
  Shell: "sh bash zsh fish",
  PowerShell: "ps1",
  SQL: "sql",
  Terraform: "tf",
  CUDA: "cu",
  Metal: "metal",
  GLSL: "glsl vert frag",
  HTML: "html",
  CSS: "css scss less",
  Vue: "vue",
  Svelte: "svelte",
  Astro: "astro",
} as const;
export type Language = keyof typeof ENDINGS;
export const LANGUAGES = Object.keys(ENDINGS) as Language[];

const BY_ENDING = new Map(
  Object.entries(ENDINGS).flatMap(([language, endings]) =>
    endings.split(" ").map((ending) => [ending, language as Language] as const),
  ),
);

export function languageOf(path: string): Language | undefined {
  return BY_ENDING.get(/\.([a-z0-9]+)$/i.exec(path)?.[1]?.toLowerCase() ?? "");
}
