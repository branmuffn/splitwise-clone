import Link from "next/link";
import { Suspense } from "react";
import { isDemoEmail } from "@/lib/demo";
import { getCurrentUser } from "@/lib/supabase/server";
import { OfflineBar } from "./offline-bar";
import { BAR } from "./page-frame";
import { SessionMark } from "./session-mark";
import { SignOutForm } from "./sign-out-form";
import { Button, Logo } from "./ui";

export function AppHeader() {
  return (
    <header className="sticky top-0 z-10 bg-brand-500 text-white shadow-sm">
      <div className={`${BAR} flex h-14 items-center justify-between`}>
        <Link href="/">
          <Logo className="[&>span:first-child]:bg-white [&>span:first-child]:text-brand-600" />
        </Link>
        <Suspense fallback={null}>
          <UserMenu />
        </Suspense>
      </div>
      <Suspense fallback={null}>
        <DemoBanner />
      </Suspense>
      <OfflineBar />
    </header>
  );
}

// Shown to one-click demo accounts so reviewers know the data is a private sample.
async function DemoBanner() {
  const user = await getCurrentUser();
  if (!user || !isDemoEmail(user.email)) return null;
  return (
    <div data-demo-banner className="bg-amber-50 text-amber-900">
      <div className={`${BAR} py-2 text-xs sm:text-sm`}>
        <span className="sm:hidden">👋 <b>Demo account</b> · sample data only.</span>
        <span className="max-sm:hidden">
          👋 <b>You&apos;re in a demo account.</b> Sam and Riley are sample friends, and everything here is a private sandbox:
          add, edit, or delete anything. Signing out ends the demo.
        </span>{" "}
        <SignOutForm next="/signup" className="inline" forever>
          <button type="submit" className="-my-2.5 py-2.5 font-semibold underline">Create a real account</button>
        </SignOutForm>
      </div>
    </div>
  );
}

async function UserMenu() {
  const user = await getCurrentUser();
  if (!user) return null;
  return (
    <div className="flex items-center gap-3">
      <SessionMark id={user.id} />
      {/* ST-05: on phones only the initial shows, so the link was named "A". The name starts with the visible text.
          V1-5 (2026-12-09): the badge is white with a dark teal letter (was white on see-through white, 3.3:1). */}
      <Link
        href="/profile"
        prefetch={false}
        aria-label={`${user.displayName || user.email}, your profile`}
        className="flex items-center gap-2 rounded-lg px-2 py-1 text-sm hover:bg-white/15"
        title="Your profile"
      >
        <span aria-hidden className="grid h-7 w-7 place-items-center rounded-full bg-white font-semibold text-[#0b6b59]">
          {(user.displayName || user.email).charAt(0).toUpperCase()}
        </span>
        <span className="hidden opacity-90 sm:inline">{user.displayName || user.email}</span>
      </Link>
      {user.nameOnly ? (
        // No email = no way back in, so explain first (profile page) instead of signing out at once.
        <Link href="/profile?signout=1#signout" className="rounded-lg px-3 py-1.5 text-sm font-semibold text-white hover:bg-white/15">
          Sign out
        </Link>
      ) : (
        <SignOutForm forever={isDemoEmail(user.email)}>
          <Button variant="ghost" className="text-white hover:bg-white/15">
            Sign out
          </Button>
        </SignOutForm>
      )}
    </div>
  );
}
