"use client";

import { useSearchParams } from "next/navigation";
import { useEffect } from "react";
import { SectionTitle } from "./ui";

// Groups | Friends. Both lists come with the page and the tab switches on the phone (Brian, 2026-12-22: it asked the server
// each time, about a second on his phone). Still plain links, so they work before the script has loaded; the address
// follows, so Back and a shared link keep working.
// Computers (P7, 2026-12-24): both lists stand on the page, each under its own title. This sits in the grid of app/page.tsx.
export function HomeTabs({ groups, friends, groupsLabel, friendsLabel }: { groups: React.ReactNode; friends: React.ReactNode; groupsLabel: string; friendsLabel: string }) {
  const tab = useSearchParams().get("tab") === "friends" ? "friends" : "groups";
  useEffect(() => {
    document.title = `${tab === "friends" ? "Friends" : "Your groups"} | Split Tea`;
  }, [tab]);
  return (
    <>
      <h2 className="sr-only lg:hidden">{tab === "friends" ? "Your friends" : "Your groups"}</h2>
      <nav aria-label="Groups or friends" className="mb-3 flex gap-1.5 rounded-xl bg-gray-100 p-1 lg:hidden">
        {([["groups", "/", groupsLabel], ["friends", "/?tab=friends", friendsLabel]] as const).map(([key, href, label]) => (
          <a
            key={key}
            href={href}
            onClick={(e) => {
              if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return; // open in a new tab as usual
              e.preventDefault();
              if (tab !== key) window.history.pushState(null, "", href);
            }}
            aria-current={tab === key ? "page" : undefined}
            className={`flex-1 rounded-lg px-3 py-2.5 text-center font-semibold transition ${tab === key ? "bg-surface text-brand-700 shadow-sm ring-1 ring-field" : "text-gray-600 hover:text-gray-900"}`}
          >
            {label}
          </a>
        ))}
      </nav>
      <div className={`min-w-0 lg:col-start-1 lg:row-span-2 lg:row-start-1 ${tab === "groups" ? "" : "max-lg:hidden"}`}>
        <div className="max-lg:hidden"><SectionTitle>{groupsLabel}</SectionTitle></div>
        {groups}
      </div>
      <div className={`min-w-0 lg:col-start-2 ${tab === "friends" ? "" : "max-lg:hidden"}`}>
        <div className="max-lg:hidden"><SectionTitle>{friendsLabel}</SectionTitle></div>
        {friends}
      </div>
    </>
  );
}
