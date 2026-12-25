"use server";

import { headers } from "next/headers";
import { createDemoAccount } from "@/lib/demo";
import { parseName } from "@/lib/names";
import { createClient } from "@/lib/supabase/server";
import { go } from "@/lib/go";

// left: refused because someone who left is on it, so the page can offer "Hand over" (2026-12-25).
export type FormState = { error?: string; message?: string; left?: boolean } | undefined;

export async function signUp(_prev: FormState, formData: FormData): Promise<FormState> {
  const displayName = String(formData.get("name") ?? "").trim();
  const email = String(formData.get("email") ?? "").trim();
  const password = String(formData.get("password") ?? "");

  if (!displayName) return { error: "Please enter your name." };
  if (!email) return { error: "Please enter your email." };
  if (password.length < 6) return { error: "Password must be at least 6 characters." };

  const h = await headers();
  const origin = `${h.get("x-forwarded-proto") ?? "http"}://${h.get("host")}`;

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: {
      data: { display_name: displayName },
      emailRedirectTo: `${origin}/auth/callback`,
    },
  });

  if (error) return { error: error.message };
  if (!data.session) {
    return { message: "Check your email for a confirmation link, then sign in." };
  }
  go("/");
}

export async function signIn(_prev: FormState, formData: FormData): Promise<FormState> {
  const email = String(formData.get("email") ?? "").trim();
  const password = String(formData.get("password") ?? "");

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) return { error: error.message };
  go("/");
}

export async function signOut(formData?: FormData) {
  const supabase = await createClient();
  await supabase.auth.signOut();
  go(formData?.get("next") === "/signup" ? "/signup" : "/login");
}

export async function requestPasswordReset(_prev: FormState, formData: FormData): Promise<FormState> {
  const email = String(formData.get("email") ?? "").trim();
  if (!email) return { error: "Please enter your email." };

  const h = await headers();
  const origin = `${h.get("x-forwarded-proto") ?? "http"}://${h.get("host")}`;
  const supabase = await createClient();
  const { error } = await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: `${origin}/auth/callback?next=/reset-password`,
  });
  // Don't reveal whether the email has an account; only surface rate limits.
  if (error && error.status === 429) return { error: "Too many emails sent. Please try again later." };
  return { message: "If that email has an account, a reset link is on its way." };
}

// One click: create a private demo sandbox, sign in as it, and open the sample group.
export async function startDemo(): Promise<FormState> {
  const supabase = await createClient();
  let tripId: string;
  try {
    ({ tripId } = await createDemoAccount(supabase));
  } catch (e) {
    console.error("Demo setup failed:", e);
    // If the demo user was created but seeding failed part-way, they're still signed in.
    const { data } = await supabase.auth.getClaims();
    if (data?.claims?.sub) go("/");
    return { error: "The demo couldn't be set up right now. Please try again in a minute." };
  }
  go(`/groups/${tripId}?demo=1`);
}

// "Start now": a name-only account (Supabase anonymous sign-in). No email or password; it lives in this browser
// until the person adds an email on their profile.
export async function startNameOnly(_prev: FormState, formData: FormData): Promise<FormState> {
  const { name, error: nameError } = parseName(formData.get("name"));
  if (!name) return { error: nameError };
  const supabase = await createClient();
  const { error } = await supabase.auth.signInAnonymously({ options: { data: { display_name: name } } });
  if (error) return { error: error.message };
  go("/?welcome=1");
}
