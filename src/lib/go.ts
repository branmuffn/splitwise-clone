import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

// Every action that saved something ends with this instead of redirect(). Pages one tap away are loaded ahead (2026-12-22),
// and without the first line the phone would show the one from before the save. src/lib/go.test.ts checks that they all do.
export function go(path: string): never {
  revalidatePath("/", "layout");
  redirect(path);
}
