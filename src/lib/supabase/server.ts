import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { connection } from "next/server";
import { cache } from "react";
import type { Database } from "@/lib/database.types";

// Create a new client per request (never share one across requests).
export async function createClient() {
  // Supabase reads the clock (Date.now) while checking the session. With Cache Components,
  // that's only allowed at request time, so mark this as request-time work first.
  await connection();
  const cookieStore = await cookies();

  return createServerClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, options),
            );
          } catch {
            // Called from a Server Component, where cookies are read-only.
            // The proxy refreshes the session, so this is safe to ignore.
          }
        },
      },
    },
  );
}

// Returns the signed-in user's id and profile, or null. Asked for in three places on every page (the menu, the demo strip and the
// page itself): cache() makes that one trip to the database per page (2026-12-24).
export const getCurrentUser = cache(async () => {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const userId = data?.claims?.sub;
  if (!userId) return null;

  const { data: profile } = await supabase
    .from("profiles")
    .select("id, email, display_name, default_currency")
    .eq("id", userId)
    .single();

  return {
    id: userId,
    email: profile?.email ?? "",
    displayName: profile?.display_name ?? "",
    defaultCurrency: profile?.default_currency ?? "USD",
    // Name-only accounts ("Start now" / invite links, 2026-11-15) are Supabase anonymous users: no email, no password.
    // They live in this browser only until they add an email on the profile page.
    nameOnly: data.claims.is_anonymous === true && !profile?.email,
  };
});
