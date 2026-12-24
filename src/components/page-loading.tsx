import { AppHeader } from "./app-header";
import { pageClass, type Wide } from "./page-frame";

// Shown the moment a link is tapped, while the page is on its way (2026-12-22). Same frame as PageShell, so nothing jumps.
export function PageLoading({ wide }: { wide?: Wide }) {
  return (
    <>
      <AppHeader />
      <main className={pageClass(wide)}>
        <p className="text-gray-500" role="status">Loading…</p>
      </main>
    </>
  );
}
