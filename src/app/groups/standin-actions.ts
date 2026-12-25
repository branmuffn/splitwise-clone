"use server";

import { createClient as createPlainClient } from "@supabase/supabase-js";
import type { FormState } from "@/app/auth/actions";
import type { Database } from "@/lib/database.types";
import { parseName } from "@/lib/names";
import { createClient } from "@/lib/supabase/server";
import { go } from "@/lib/go";

// Stand-ins (Brian, 2026-11-15): add someone by name before they join. The app signs in a fresh anonymous account for
// them on a throwaway client (its session is dropped right away), then the member who asked marks it as a stand-in in
// this group (add_standin checks the account is brand new and in no group).
async function newStandIn(supabase: Awaited<ReturnType<typeof createClient>>, groupId: string, formData: FormData): Promise<{ id: string } | { error: string }> {
  const { name, error: nameError } = parseName(formData.get("name"));
  if (!name) return { error: nameError ?? "Please enter a name." };
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims?.sub) go("/login");

  const throwaway = createPlainClient<Database>(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const { data, error } = await throwaway.auth.signInAnonymously({ options: { data: { display_name: name } } });
  if (error || !data.user) {
    return { error: error?.status === 429 ? "Too many new people at once. Please try again in a few minutes." : (error?.message ?? "Could not add that person.") };
  }
  const { error: addError } = await supabase.rpc("add_standin", { gid: groupId, sid: data.user.id });
  await throwaway.auth.signOut(); // nobody keeps the stand-in's session
  if (addError) return { error: addError.message };
  return { id: data.user.id };
}

export async function addStandIn(groupId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const added = await newStandIn(await createClient(), groupId, formData);
  if ("error" in added) return added;
  // Added from the group page's "Who are you splitting with?" card: go back there (second look point 1, 2026-12-16).
  if (formData.get("back") === "group") go(`/groups/${groupId}?added=1`);
  go(`/groups/${groupId}/settings?saved=standin#members`);
}

// "That's me" for someone already in the group: everything logged for the stand-in becomes yours.
export async function claimStandIn(groupId: string, standinId: string): Promise<FormState> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("claim_standin", { sid: standinId });
  if (error) return { error: error.message };
  go(`/groups/${groupId}?claimed=1`);
}

// "Hand over" (Brian, 2026-12-25): everything logged for someone who left moves to a member, or to a new name. From Group
// settings, or from the expense that couldn't be deleted (then expenseId says where to go back to).
export async function handOver(groupId: string, fromId: string, expenseId: string | null, _prev: FormState, formData: FormData): Promise<FormState> {
  const to = String(formData.get("to") ?? "");
  if (!to) return { error: "Choose who takes over." };
  const supabase = await createClient();
  let toId = to;
  if (to === "new") {
    const added = await newStandIn(supabase, groupId, formData);
    if ("error" in added) return added;
    toId = added.id;
  }
  const { error } = await supabase.rpc("hand_over", { gid: groupId, from_id: fromId, to_id: toId });
  if (error) {
    if (to === "new") await supabase.rpc("remove_member", { gid: groupId, uid: toId }); // don't leave the new name behind
    return { error: error.message };
  }
  go(expenseId ? `/groups/${groupId}/expenses/${expenseId}?handed=1` : `/groups/${groupId}/settings?saved=handed#members`);
}
