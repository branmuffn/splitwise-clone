import type { Metadata } from "next";
import Link from "next/link";
import { cookies } from "next/headers";
import { OwedLines } from "@/components/owed-lines";
import { PageShell } from "@/components/page-shell";
import { SafeForm } from "@/components/safe-form";
import { Avatar, Card, FormMessage } from "@/components/ui";
import { computeBalances, netFor } from "@/lib/balances";
import { convertMinor } from "@/lib/convert";
import { buildFriends, MEMBER_SELECT } from "@/lib/friend-data";
import type { Friend } from "@/lib/friends";
import { formatMoney, shownCode } from "@/lib/money";
import { getRates } from "@/lib/rates";
import { createClient, getCurrentUser } from "@/lib/supabase/server";
import { CreateGroupForm, JoinGroupForm } from "./groups/group-forms";
import { hideEmailTip } from "./profile/actions";

// ST-01: the root layout's title template skips its own page, so the suffix is written out. Switching the Groups /
// Friends tab changes the title, so screen readers hear that too.
export async function generateMetadata({ searchParams }: PageProps<"/">): Promise<Metadata> {
  const { tab } = await searchParams;
  return { title: { absolute: `${tab === "friends" ? "Friends" : "Your groups"} | Split Tea` } };
}

export default function HomePage({ searchParams }: PageProps<"/">) {
  return (
    <PageShell fallback="Loading your groups…">
      <Dashboard searchParams={searchParams} />
    </PageShell>
  );
}

async function Dashboard({ searchParams }: Pick<PageProps<"/">, "searchParams">) {
  const sp = await searchParams;
  const user = await getCurrentUser();
  if (!user) return null;
  const supabase = await createClient();
  // Add any recurring expenses that have come due before computing balances.
  const { data: myGroups } = await supabase.from("group_members").select("group_id").eq("user_id", user.id);
  await Promise.all((myGroups ?? []).map((g) => supabase.rpc("materialize_recurring", { gid: g.group_id })));
  const [{ data: groups }, { data: expenses }, { data: payments }, { data: memberRows }, rates] = await Promise.all([
    supabase.from("groups").select("id, name, simplify_debts, join_code, group_members(count)").order("created_at", { ascending: false }),
    supabase.from("expenses").select("group_id, amount_cents, currency, paid_by, expense_splits(user_id, share_cents)"),
    supabase.from("payments").select("group_id, from_user, to_user, amount_cents, currency"),
    supabase.from("group_members").select(MEMBER_SELECT).order("joined_at"),
    getRates(),
  ]);
  // Friends tab (Brian picked F1, 2026-11-15): everyone you share a group with, totals across all groups.
  const tab = sp.tab === "friends" ? "friends" : "groups";
  const friends = buildFriends(user.id, groups ?? [], memberRows ?? [], expenses ?? [], payments ?? [], user.defaultCurrency);

  const perGroup = new Map(
    (groups ?? []).map((g) => [
      g.id,
      netFor(
        computeBalances(
          (expenses ?? []).filter((e) => e.group_id === g.id).map((e) => ({ ...e, splits: e.expense_splits })),
          (payments ?? []).filter((p) => p.group_id === g.id),
        ),
        user.id,
      ),
    ]),
  );

  // Totals across all groups, per currency.
  const owed = new Map<string, number>();
  const owe = new Map<string, number>();
  for (const lines of perGroup.values()) {
    for (const { currency, cents } of lines) {
      const target = cents > 0 ? owed : owe;
      target.set(currency, (target.get(currency) ?? 0) + Math.abs(cents));
    }
  }
  const list = (m: Map<string, number>) =>
    m.size === 0 ? <span className="text-gray-400">{formatMoney(0, user.defaultCurrency)}</span> : [...m].map(([c, v]) => <span key={c} className="block">{formatMoney(v, c)}</span>);

  // One approximate overall number in the user's default currency, when there's more than one currency.
  const home = user.defaultCurrency;
  const allCurrencies = new Set([...owed.keys(), ...owe.keys()]);
  let overall: number | null = null;
  if (rates && (allCurrencies.size > 1 || (allCurrencies.size === 1 && !allCurrencies.has(home)))) {
    overall = 0;
    for (const [c, v] of owed) overall += convertMinor(v, c, home, rates.rates) ?? 0;
    for (const [c, v] of owe) overall -= convertMinor(v, c, home, rates.rates) ?? 0;
  }

  const notice = sp.left ? "You left the group." : sp.deleted ? "Group deleted." : null;
  // Second look point 1 (Brian, 2026-12-16): with no groups yet, "Start a new group" comes first. The $0.00 totals and
  // the Groups (0) / Friends (0) tabs only show once there is something to total.
  const noGroups = (groups ?? []).length === 0;
  // A group where nothing was logged says "no expenses yet", not "settled up".
  const logged = new Set([...(expenses ?? []).map((e) => e.group_id), ...(payments ?? []).map((p) => p.group_id)]);

  return (
    <>
      {notice && <FormMessage state={{ message: notice }} />}
      <h1 className="text-2xl font-semibold">Hi, {user.displayName} 👋</h1>
      {user.nameOnly && (sp.welcome || (await cookies()).get("email_tip")?.value !== "hidden") && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <b>Keep your account safe.</b> It lives in this browser only. Add an email so you can sign in on another
          phone or after clearing your browser.{" "}
          <Link href="/profile#add-email" className="font-semibold text-brand-700 underline">Add email</Link>
          {" · "}
          <SafeForm action={hideEmailTip} className="inline">
            <button type="submit" className="font-semibold text-brand-700 underline">Not now</button>
          </SafeForm>
        </div>
      )}

      {noGroups ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <CreateGroupForm defaultCurrency={user.defaultCurrency} />
          <JoinGroupForm />
        </div>
      ) : (
        <>
          <Card className="grid grid-cols-2 divide-x divide-gray-100 p-0 text-center">
            <div className="px-4 py-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">You are owed</p>
              <p className="mt-1 text-lg font-semibold text-brand-600">{list(owed)}</p>
            </div>
            <div className="px-4 py-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">You owe</p>
              <p className="mt-1 text-lg font-semibold text-owe">{list(owe)}</p>
            </div>
            {overall !== null && (
              <p className="col-span-2 border-t border-gray-100 px-4 py-2 text-sm text-gray-600">
                Overall: {overall === 0 ? "settled up" : overall > 0 ? "you are owed" : "you owe"}{" "}
                {overall !== 0 && <b className={overall > 0 ? "text-brand-600" : "text-owe"}>≈ {formatMoney(Math.abs(overall), home)}</b>}
                <span className="block text-xs text-gray-400">
                  Converted to {shownCode(home)} at today&apos;s rates ·{" "}
                  <a href="https://www.exchangerate-api.com" target="_blank" rel="noopener noreferrer" className="underline">Rates by Exchange Rate API</a>
                </span>
              </p>
            )}
          </Card>

          <section>
            <h2 className="sr-only">{tab === "friends" ? "Your friends" : "Your groups"}</h2>
            <nav aria-label="Groups or friends" className="mb-3 flex gap-1.5 rounded-xl bg-gray-100 p-1">
              {([
                ["groups", "/", `Groups (${groups?.length ?? 0})`],
                ["friends", "/?tab=friends", `Friends (${friends.length})`],
              ] as const).map(([key, href, label]) => (
                <Link
                  key={key}
                  href={href}
                  aria-current={tab === key ? "page" : undefined}
                  className={`flex-1 rounded-lg px-3 py-2.5 text-center font-semibold transition ${tab === key ? "bg-surface text-brand-700 shadow-sm ring-1 ring-field" : "text-gray-600 hover:text-gray-900"}`}
                >
                  {label}
                </Link>
              ))}
            </nav>
            {tab === "friends" ? (
              <FriendList friends={friends} />
            ) : (
              <Card className="divide-y divide-gray-100 p-0">
                {(groups ?? []).map((g) => {
                  const lines = perGroup.get(g.id) ?? [];
                  return (
                    <Link key={g.id} href={`/groups/${g.id}`} className="flex items-center justify-between gap-3 px-5 py-4 transition hover:bg-gray-50 max-sm:flex-wrap max-sm:gap-y-1">
                      <span className="flex min-w-0 items-center gap-3">
                        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-brand-100 font-semibold text-brand-700">
                          {g.name.charAt(0).toUpperCase()}
                        </span>
                        <span className="min-w-0">
                          <span className="block break-words hyphens-auto font-medium">{g.name}</span>
                          <span className="text-xs text-gray-500">{g.group_members[0]?.count ?? 0} {g.group_members[0]?.count === 1 ? "member" : "members"}</span>
                        </span>
                      </span>
                      <span className="shrink-0 text-right text-sm max-sm:w-full max-sm:pl-13 max-sm:text-left">
                        {lines.length === 0 ? (
                          <span className="text-gray-400">{logged.has(g.id) ? "settled up" : "no expenses yet"}</span>
                        ) : (
                          lines.map(({ currency, cents }) => (
                            <span key={currency} className={`block ${cents > 0 ? "text-brand-600" : "text-owe"}`}>
                              {cents > 0 ? "you are owed " : "you owe "}
                              <b>{formatMoney(Math.abs(cents), currency)}</b>
                            </span>
                          ))
                        )}
                      </span>
                    </Link>
                  );
                })}
              </Card>
            )}
          </section>

          <div className="grid gap-4 sm:grid-cols-2">
            <CreateGroupForm defaultCurrency={user.defaultCurrency} />
            <JoinGroupForm />
          </div>
        </>
      )}
    </>
  );
}

function FriendList({ friends }: { friends: Friend[] }) {
  if (friends.length === 0) {
    return <Card className="text-center text-gray-500">No friends yet. People you share a group with show up here.</Card>;
  }
  return (
    <Card className="divide-y divide-gray-100 p-0">
      {friends.map((f) => (
        <Link key={f.id} href={`/friends/${f.id}`} className="flex items-center justify-between gap-3 px-5 py-4 transition hover:bg-gray-50 max-sm:flex-wrap max-sm:gap-y-1">
          <span className="flex min-w-0 items-center gap-3">
            <Avatar name={f.name} id={f.id} size="lg" />
            <span className="min-w-0">
              <span className="block break-words hyphens-auto font-medium">{f.name}</span>
              <span className="text-xs text-gray-500">
                {f.standin && "not joined yet · "}
                {f.groups.length === 1 ? `In ${f.groups[0].groupName}` : `In ${f.groups.length} groups`}
              </span>
            </span>
          </span>
          <span className="shrink-0 text-right text-sm max-sm:w-full max-sm:pl-13 max-sm:text-left">
            <OwedLines lines={f.totals} />
          </span>
        </Link>
      ))}
    </Card>
  );
}
