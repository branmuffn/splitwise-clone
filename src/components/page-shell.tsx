import { Suspense } from "react";
import { AppHeader } from "./app-header";
import { FreshCheck } from "./fresh-check";
import { PageErrors } from "./page-error";
import { pageClass, type Wide } from "./page-frame";

const now = () => Date.now();

// Header + centered column; the dynamic (cookie-reading) content streams in behind Suspense. wide: room for two columns.
export function PageShell({ children, fallback = "Loading…", wide }: { children: React.ReactNode; fallback?: string; wide?: Wide }) {
  return (
    <>
      <AppHeader />
      <main className={pageClass(wide)}>
        <PageErrors><Suspense fallback={<p className="text-gray-500">{fallback}</p>}>{children}</Suspense></PageErrors>
      </main>
      <FreshCheck at={now()} />
    </>
  );
}
