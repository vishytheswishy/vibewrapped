import type { SceneId, Story } from "../lib/story.ts";

/** What goes in the post. The person can still edit it before it's sent. */
export const postText = (story: Story): string =>
  story.cooked?.percent != null
    ? `I'm ${story.cooked.percent.toLocaleString("en-US")}% cooked. How cooked are you?`
    : `My ${story.year} with coding agents, vibewrapped.`;

/** Sites that take a post through a link. Instagram has none, so it needs the picture. */
export function postLinks(text: string, url: string): { name: string; href: string }[] {
  const to = (base: string, query: Record<string, string>) =>
    `${base}?${new URLSearchParams(query)}`;
  const both = `${text} ${url}`;
  return [
    { name: "X", href: to("https://x.com/intent/post", { text, url }) },
    { name: "Threads", href: to("https://www.threads.net/intent/post", { text: both }) },
    { name: "Bluesky", href: to("https://bsky.app/intent/compose", { text: both }) },
    { name: "LinkedIn", href: to("https://www.linkedin.com/sharing/share-offsite/", { url }) },
    { name: "Reddit", href: to("https://www.reddit.com/submit", { title: text, url }) },
    { name: "WhatsApp", href: to("https://wa.me/", { text: both }) },
  ];
}

export async function cardPicture(scene: SceneId, year: number): Promise<File> {
  const response = await fetch(`/api/poster?card=${scene}`);
  if (!response.ok) throw new Error("The picture couldn't be made.");
  return new File([await response.blob()], `vibewrapped-${year}-${scene}.png`, {
    type: "image/png",
  });
}

/**
 * Opens the phone's share sheet with the picture, which is the way into Instagram stories.
 * Where there's no such sheet, it saves the picture instead. Fetch the picture before the
 * tap: phones refuse to open the sheet if the tap was too long ago.
 */
export async function sharePicture(
  picture: File,
  text: string,
): Promise<"shared" | "saved" | "closed"> {
  const sheet = { files: [picture], text };
  if (navigator.canShare?.(sheet) && window.matchMedia("(pointer: coarse)").matches) {
    try {
      await navigator.share(sheet);
      return "shared";
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return "closed";
    }
  }
  const address = URL.createObjectURL(picture);
  const link = Object.assign(document.createElement("a"), {
    href: address,
    download: picture.name,
  });
  link.click();
  setTimeout(() => URL.revokeObjectURL(address), 60_000);
  return "saved";
}
