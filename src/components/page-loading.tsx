import { AppHeader } from "./app-header";

// Shown the moment a link is tapped, while the page is on its way (2026-12-22). Same frame as PageShell, so nothing jumps.
export function PageLoading() {
  return (
    <>
      <AppHeader />
      <main className="mx-auto w-full max-w-3xl flex-1 space-y-6 px-4 py-6">
        <p className="text-gray-500" role="status">Loading…</p>
      </main>
    </>
  );
}
