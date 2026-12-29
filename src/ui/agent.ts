export type Computer = "mac" | "windows" | "linux" | "phone";

export function computerOf(agent: string, touches = 0): Computer {
  // An iPad says it's a Mac, but no Mac has a touch screen.
  if (/iPhone|iPad|Android/i.test(agent) || (/Mac/.test(agent) && touches > 1)) return "phone";
  return /Windows/.test(agent) ? "windows" : /Mac/.test(agent) ? "mac" : "linux";
}
