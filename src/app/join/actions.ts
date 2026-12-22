"use server";

import type { FormState } from "@/app/auth/actions";
import { parseName } from "@/lib/names";
import { demoJoinError } from "@/lib/demo";
import { createClient, getCurrentUser } from "@/lib/supabase/server";
import { go } from "@/lib/go";

// Invite link (/join/<code>). Signed-out visitors type a name and get a name-only account first; then everyone
// joins with the same join_group RPC the join-code form uses.
export async function joinByInvite(code: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const inDemo = demoJoinError((await getCurrentUser())?.email);
  // T6 B (Brian, 2026-12-22): the invite page asks for a name and leaves the demo in the same tap.
  if (inDemo && formData.get("leave_demo") !== "1") return { error: inDemo };
  const supabase = await createClient();
  // "Which one are you?": a stand-in the group added by name (re-checked against this group's list).
  const pickedId = String(formData.get("standin") ?? "");
  const picked = pickedId ? ((await supabase.rpc("group_standins", { code })).data ?? []).find((s) => s.id === pickedId) : undefined;
  if (pickedId && !picked) return { error: "That person has already joined. Pick another name, or join as someone new." };
  const { data: claims } = await supabase.auth.getClaims();
  if (inDemo || !claims?.claims?.sub) {
    const email = inDemo ? "" : String(formData.get("email") ?? "").trim();
    if (email) {
      // "Have an account? Sign in" on the invite page: sign in with email, then join.
      const { error } = await supabase.auth.signInWithPassword({ email, password: String(formData.get("password") ?? "") });
      if (error) return { error: error.message };
    } else {
      const { name, error: nameError } = parseName(picked ? picked.name : formData.get("name"));
      if (!name) return { error: nameError };
      const { error } = await supabase.auth.signInAnonymously({ options: { data: { display_name: name } } });
      if (error) return { error: error.message };
    }
  }
  const { data: groupId, error } = await supabase.rpc("join_group", { code });
  if (error) {
    return { error: /No group found/.test(error.message) ? "This invite link doesn't work anymore. Ask your friend for a new one." : error.message };
  }
  if (picked) {
    const { error: claimError } = await supabase.rpc("claim_standin", { sid: picked.id });
    if (claimError) return { error: `You joined, but taking over ${picked.name}'s spot failed: ${claimError.message}` };
    go(`/groups/${groupId}?claimed=1`);
  }
  go(`/groups/${groupId}?joined=1`);
}
