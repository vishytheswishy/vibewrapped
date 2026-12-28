/**
 * The only model and tool names that may leave someone's computer. Custom names
 * can reveal an employer's internal systems, so anything else becomes "other".
 */

export const TOOLS = [
  "Shell",
  "Read",
  "Edit",
  "Search",
  "Web",
  "Subagents",
  "Planning",
  "Questions",
  "Skills",
  "Images",
  "MCP",
  "Other",
] as const;
export type Tool = (typeof TOOLS)[number];

const TOOL_BY_NAME: Record<string, Tool> = {
  // Claude Code
  Bash: "Shell",
  BashOutput: "Shell",
  KillShell: "Shell",
  Monitor: "Shell",
  Read: "Read",
  NotebookRead: "Read",
  Edit: "Edit",
  MultiEdit: "Edit",
  Write: "Edit",
  NotebookEdit: "Edit",
  Grep: "Search",
  Glob: "Search",
  LS: "Search",
  ToolSearch: "Search",
  WebFetch: "Web",
  WebSearch: "Web",
  Agent: "Subagents",
  Task: "Subagents",
  Workflow: "Subagents",
  SendMessage: "Subagents",
  EnterPlanMode: "Planning",
  ExitPlanMode: "Planning",
  TodoWrite: "Planning",
  TaskCreate: "Planning",
  TaskUpdate: "Planning",
  AskUserQuestion: "Questions",
  Skill: "Skills",
  // Codex
  exec: "Shell",
  exec_command: "Shell",
  shell: "Shell",
  shell_command: "Shell",
  local_shell: "Shell",
  write_stdin: "Shell",
  CommandExecution: "Shell",
  apply_patch: "Edit",
  FileChange: "Edit",
  web_search: "Web",
  spawn_agent: "Subagents",
  followup_task: "Subagents",
  SubAgentActivity: "Subagents",
  CollabAgentToolCall: "Subagents",
  update_plan: "Planning",
  request_user_input: "Questions",
  request_user_input_async: "Questions",
  view_image: "Images",
  ImageView: "Images",
  McpToolCall: "MCP",
  // OpenCode
  bash: "Shell",
  read: "Read",
  write: "Edit",
  edit: "Edit",
  patch: "Edit",
  multiedit: "Edit",
  glob: "Search",
  grep: "Search",
  list: "Search",
  webfetch: "Web",
  websearch: "Web",
  task: "Subagents",
  subagent: "Subagents",
  todowrite: "Planning",
  todoread: "Planning",
  plan_exit: "Planning",
  question: "Questions",
  skill: "Skills",
  generate_image: "Images",
  // Antigravity
  run_command: "Shell",
  command_status: "Shell",
  send_command_input: "Shell",
  view_file: "Read",
  view_file_outline: "Read",
  view_code_item: "Read",
  read_file: "Read",
  write_to_file: "Edit",
  write_file: "Edit",
  edit_file: "Edit",
  replace_file_content: "Edit",
  multi_replace_file_content: "Edit",
  list_dir: "Search",
  grep_search: "Search",
  codebase_search: "Search",
  find_by_name: "Search",
  search_web: "Web",
  read_url_content: "Web",
  browser_subagent: "Web",
};

export function toolFor(name: string): Tool {
  if (name.startsWith("mcp__")) return "MCP";
  return Object.hasOwn(TOOL_BY_NAME, name) ? (TOOL_BY_NAME[name] ?? "Other") : "Other";
}

const CLAUDE_TIERS = ["Opus", "Sonnet", "Haiku", "Fable"];
const FAMILIES = [
  "GPT",
  "Gemini",
  "Grok",
  "Kimi",
  "GLM",
  "Qwen",
  "DeepSeek",
  "MiniMax",
  "Mistral",
  "Inkling",
];
const VARIANTS = [
  "Astra",
  "Sol",
  "Codex",
  "Mini",
  "Nano",
  "Max",
  "Pro",
  "Turbo",
  "Flash",
  "Ultra",
  "Argon",
  "Code",
  "Coder",
];

export const MODEL_LABEL = new RegExp(
  `^(?:other|(?:Claude (?:${CLAUDE_TIERS.join("|")})|${FAMILIES.join("|")}) \\d{1,2}(?:\\.\\d{1,2})?(?: (?:${VARIANTS.join("|")}))?)$`,
);

const pick = (list: string[], word: string) =>
  list.find((item) => item.toLowerCase() === word.toLowerCase());

export function modelFor(raw: string): string {
  const id = raw
    .toLowerCase()
    .replace(/^.*\//, "")
    .replace(/\[.*$/, "")
    .replace(/-20\d{6}.*$/, "")
    .replace(/-20\d\d-\d\d-\d\d.*$/, "")
    // Where it runs and how hard it thinks don't make it another model.
    .replace(/(?:[-:](?:free|preview|latest|thinking|minimal|low|medium|high|xhigh))+$/, "");
  const claude =
    /^claude-(?<tier>[a-z]+)-(?<major>\d{1,2})(?:[-.](?<minor>\d{1,2}))?$/.exec(id) ??
    /^claude-(?<major>\d)(?:[-.](?<minor>\d))?-(?<tier>[a-z]+)$/.exec(id);
  if (claude?.groups) {
    const { tier = "", major, minor } = claude.groups;
    const known = pick(CLAUDE_TIERS, tier);
    return known ? `Claude ${known} ${major}${minor ? `.${minor}` : ""}` : "other";
  }
  const family =
    /^(?<family>[a-z]+)-?[kmv]?(?<version>\d{1,2}(?:\.\d{1,2})?)(?:-(?<variant>[a-z]+))?$/.exec(id);
  if (!family?.groups) return "other";
  const { family: name = "", version, variant } = family.groups;
  const known = pick(FAMILIES, name);
  const flavor = variant ? pick(VARIANTS, variant) : undefined;
  if (!known || (variant && !flavor)) return "other";
  return `${known} ${version}${flavor ? ` ${flavor}` : ""}`;
}
