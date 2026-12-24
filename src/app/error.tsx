"use client";

import Link from "next/link";
import { ErrorCard } from "@/components/page-error";
import { BAR, pageClass } from "@/components/page-frame";
import { Logo } from "@/components/ui";

// Pages without the signed-in frame (sign in, invite). The others catch it inside PageShell and keep their whole green bar.
export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <>
      <header className="sticky top-0 z-10 bg-brand-500 text-white shadow-sm">
        <div className={`${BAR} flex h-14 items-center`}>
          <Link href="/"><Logo className="[&>span:first-child]:bg-white [&>span:first-child]:text-brand-600" /></Link>
        </div>
      </header>
      <main className={pageClass()}><ErrorCard digest={error.digest} retry={reset} /></main>
    </>
  );
}
