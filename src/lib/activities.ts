import type { Tool } from "./names.ts";

/** What someone's time with an agent can go to, in words that mean something to anyone. */
export const ACTIVITIES = [
  "Coding",
  "Testing",
  "Shipping",
  "Reading",
  "Research",
  "Managing agents",
  "Planning",
  "Productivity",
  "Running things",
  "Everything else",
] as const;
export type Activity = (typeof ACTIVITIES)[number];

const BY_TOOL: Record<Tool, Activity> = {
  Shell: "Running things",
  Read: "Reading",
  Search: "Reading",
  Images: "Reading",
  Edit: "Coding",
  Web: "Research",
  Subagents: "Managing agents",
  Planning: "Planning",
  Questions: "Planning",
  Skills: "Productivity",
  MCP: "Productivity",
  Other: "Everything else",
};

/** The first match wins. Quoted text is gone by now, so a search for "git push" isn't one. */
const BY_COMMAND: [RegExp, Activity][] = [
  [
    /\bgit\b[^\n;&|]*\s(?:add|commit|push|merge|rebase|cherry-pick|tag)\b|\bgh\s+(?:pr|release)\s+(?:create|merge|edit|ready)|(?:^|[\s/])(?:gt|vercel|fly|terraform|pulumi)\s/,
    "Shipping",
  ],
  [
    /<<|\bapply_patch\b|\b(?:sed|perl)\s+-\w*i|\btee\s|(?:^|[^\d&>])>>?\s*(?![\s&]|\/dev\/)/,
    "Coding",
  ],
  [
    /\b(?:pytest|vitest|jest|playwright|tsc|mypy|pyright|ruff|biome|eslint|xcodebuild|gradlew?|make)\b|\b(?:cargo|go|bun|npm|pnpm|yarn|uv|swift|dotnet)\b[^\n;&|]*\b(?:test|check|lint|build|typecheck|clippy|vet|ci|e2e)\b/,
    "Testing",
  ],
  [/\b(?:curl|wget)\s/, "Research"],
  [
    /(?:^|[;&|(]\s*)(?:rg|grep|cat|sed|awk|head|tail|less|ls|find|fd|tree|wc|jq|diff|stat|file|git|gh)\s/m,
    "Reading",
  ],
];

/** Text in quotes or a heredoc is a message or a search, not a command that runs. */
const runnable = (command: string) =>
  command
    .replace(/<<-?\s*(["']?)(\w+)\1([^\n]*)\n[\s\S]*?\n\s*\2(?=\s|$)/g, "<<$3")
    .replace(/'[^']*'|"(?:\\[\s\S]|[^"\\])*"/g, "_");

/** Agents do most things through a shell, so a command says more than the tool that ran it. */
export function activityFor(tool: Tool, command?: string): Activity {
  if (tool !== "Shell" || !command) return BY_TOOL[tool];
  const plain = runnable(command);
  return BY_COMMAND.find(([pattern]) => pattern.test(plain))?.[1] ?? BY_TOOL.Shell;
}
