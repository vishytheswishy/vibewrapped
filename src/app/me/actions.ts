"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db } from "../../db/index.ts";
import { viewer } from "../../lib/auth.ts";
import { YEAR } from "../../lib/site.ts";
import {
  closeShare,
  joinLeaders,
  leaveLeaders,
  openShare,
  removeUploads,
} from "../../lib/store.ts";
import { SCENES } from "../../lib/story.ts";
import { openTicket } from "../../lib/tickets.ts";

async function owner(): Promise<string> {
  const person = await viewer();
  if (!person) redirect("/");
  return person.id;
}

const picked = z.array(z.enum(SCENES)).min(1).max(SCENES.length);

export async function share(form: FormData): Promise<void> {
  const scenes = picked.safeParse(form.getAll("scene"));
  if (scenes.success) await openShare(db, await owner(), YEAR, scenes.data);
  revalidatePath("/me");
}

export async function unshare(): Promise<void> {
  await closeShare(db, await owner(), YEAR);
  revalidatePath("/me");
}

export async function joinBoard(): Promise<void> {
  await joinLeaders(db, await owner(), YEAR);
  revalidatePath("/me");
}

export async function leaveBoard(): Promise<void> {
  await leaveLeaders(db, await owner(), YEAR);
  revalidatePath("/me");
}

export async function removeNumbers(): Promise<void> {
  await removeUploads(db, await owner());
  revalidatePath("/me");
}

/** A code that lets the counter on this person's computer add to their page. */
export async function newTicket(): Promise<string> {
  return openTicket(db, await owner());
}
