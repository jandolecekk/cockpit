"use server";

import { revalidatePath } from "next/cache";
import { restoreDropped } from "@/lib/dropped";

/** "Restore" on a dropped task (Tasks page): back to the open status it had before the drop. */
export async function restoreTask(fd: FormData) {
  const id = Number(fd.get("id"));
  if (!Number.isInteger(id) || id <= 0) return;
  restoreDropped(id);
  revalidatePath("/", "layout");
}
