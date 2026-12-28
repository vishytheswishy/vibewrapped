export function doneness(value: number | null) {
  if (value === null) return null;
  if (value < 50) return "raw";
  if (value < 100) return "medium";
  if (value < 200) return "well done";
  if (value < 500) return "charred";
  return "ash";
}
