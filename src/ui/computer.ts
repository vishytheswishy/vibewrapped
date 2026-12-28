export type Computer = "mac" | "windows" | "linux" | "phone";

export function thisComputer(): Computer {
  const agent = navigator.userAgent;
  // An iPad says it's a Mac, but no Mac has a touch screen.
  if (/iPhone|iPad|Android/i.test(agent) || (/Mac/.test(agent) && navigator.maxTouchPoints > 1))
    return "phone";
  return /Windows/.test(agent) ? "windows" : /Mac/.test(agent) ? "mac" : "linux";
}
