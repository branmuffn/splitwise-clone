import type { Metadata } from "next";
import Link from "next/link";
import { cookies } from "next/headers";
import { HomeTabs } from "@/components/home-tabs";
import { Owed, OwedLines } from "@/components/owed-lines";
import { TWO } from "@/components/page-frame";
import { PageShell } from "@/components/page-shell";
import { SafeForm } from "@/components/safe-form";
import { Avatar, Card, FormMessage } from "@/components/ui";
import { computeBalances, netFor } from "@/lib/balances";
import { convertMinor } from "@/lib/convert";
import { everyRow } from "@/lib/every-row";
import { buildFriends, MEMBER_SELECT } from "@/lib/friend-data";
import type { Friend } from "@/lib/friends";
import { formatMoney, shownCode } from "@/lib/money";
import { getRates } from "@/lib/rates";
import { createClient, getCurrentUser } from "@/lib/supabase/server";
import { FirstGroup, NewGroupButton } from "./groups/group-forms";
import { hideEmailTip } from "./profile/actions";

// ST-01: the root layout's title template skips its own page, so the suffix is written out. Switching the Groups /
// Friends tab changes the title, so screen readers hear that too.
export async function generateMetadata({ searchParams }: PageProps<"/">): Promise<Metadata> {
  const { tab } = await searchParams;
  return { title: { absolute: `${tab === "friends" ? "Friends" : "Your groups"} | Split Tea` } };
}

export default function HomePage({ searchParams }: PageProps<"/">) {
  return (
    <PageShell fallback="Loading your groups…" wide="computer">
      <Dashboard searchParams={searchParams} />
    </PageShell>
  );
}

async function Dashboard({ searchParams }: Pick<PageProps<"/">, "searchParams">) {
  const sp = await searchParams;
  const supabase = await createClient();
  const read = () => Promise.all([
    supabase.from("groups").select("id, name, simplify_debts, join_code, group_members(count)").order("created_at", { ascending: false }),
    everyRow((from, to) => supabase.from("expenses").select("id, group_id, amount_cents, currency, paid_by, expense_splits(user_id, share_cents)").order("id").range(from, to)),
    everyRow((from, to) => supabase.from("payments").select("id, group_id, from_user, to_user, amount_cents, currency").order("id").range(from, to)),
    supabase.from("group_members").select(MEMBER_SELECT).order("joined_at"),
    getRates(),
  ]);
  // Read at once, while the repeating expenses that have come due are added; read again only when there were any (2026-12-24).
  const first = read();
  first.catch(() => {});
  // The database only shows the groups this person is in.
  const [user, { data: myGroups }] = await Promise.all([getCurrentUser(), supabase.from("groups").select("id")]);
  if (!user) return null;
  const added = await Promise.all((myGroups ?? []).map((g) => supabase.rpc("materialize_recurring", { gid: g.id })));
  const [{ data: groups, error: groupsError }, expenses, payments, { data: memberRows, error: membersError }, rates] = added.some((r) => r.data) ? await read() : await first;
  if (groupsError || membersError) throw new Error(`Could not load the groups: ${(groupsError ?? membersError)?.message}`); // never "no groups yet"
  // Friends tab (Brian picked F1, 2026-11-15): everyone you share a group with, totals across all groups.
  const friends = buildFriends(user.id, groups ?? [], memberRows ?? [], expenses, payments, user.defaultCurrency);

  const perGroup = new Map(
    (groups ?? []).map((g) => [
      g.id,
      netFor(
        computeBalances(
          expenses.filter((e) => e.group_id === g.id).map((e) => ({ ...e, splits: e.expense_splits })),
          payments.filter((p) => p.group_id === g.id),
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
      <div className="flex items-center justify-between gap-3">
        <h1 className="min-w-0 break-words text-2xl font-semibold">Hi, {user.displayName} 👋</h1>
        {!noGroups && <NewGroupButton defaultCurrency={user.defaultCurrency} />}
      </div>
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
        <div className="lg:max-w-3xl"><FirstGroup defaultCurrency={user.defaultCurrency} /></div>
      ) : (
        // Computers (P7): the groups left, the balance and the friends at the right, so there is nothing to switch.
        <div className={`space-y-4 sm:space-y-6 ${TWO.side} lg:grid-rows-[auto_1fr] lg:gap-y-6`}>
          <Card pad="p-0" className="grid grid-cols-2 text-center lg:col-start-2">
            {/* The line between the two is this box's own: divide-x also drew one right of "You owe" when the Overall row follows. */}
            <div className="border-r border-gray-100 px-2 py-3 sm:py-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">You are owed</p>
              <p className="mt-1 text-lg font-semibold text-brand-600">{list(owed)}</p>
            </div>
            <div className="px-2 py-3 sm:py-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">You owe</p>
              <p className="mt-1 text-lg font-semibold text-owe">{list(owe)}</p>
            </div>
            {overall !== null && (
              <p className="col-span-2 border-t border-gray-100 px-3 py-2 text-sm text-gray-600">
                Overall: {overall === 0 ? "settled up" : overall > 0 ? "you are owed" : "you owe"}{" "}
                {overall !== 0 && <b className={overall > 0 ? "text-brand-600" : "text-owe"}>≈ {formatMoney(Math.abs(overall), home)}</b>}
                <span className="block text-xs text-gray-400">
                  In {shownCode(home)}, today&apos;s rates ·{" "}
                  <a href="https://www.exchangerate-api.com" target="_blank" rel="noopener noreferrer" className="underline">Rates by Exchange Rate API</a>
                </span>
              </p>
            )}
          </Card>

          <section className="lg:contents">
            <HomeTabs
              groupsLabel={`Groups (${groups?.length ?? 0})`}
              friendsLabel={`Friends (${friends.length})`}
              friends={<FriendList friends={friends} />}
              groups={
              <Card pad="p-0" className="divide-y divide-gray-100">
                {(groups ?? []).map((g, i) => {
                  const lines = perGroup.get(g.id) ?? [];
                  return (
                    <Link key={g.id} href={`/groups/${g.id}`} prefetch={i < 6 || undefined} className="flex items-center justify-between gap-3 px-4 py-2.5 transition hover:bg-gray-50 sm:px-5 sm:py-4">
                      <span className="flex min-w-0 items-center gap-3">
                        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-brand-100 font-semibold text-brand-700">
                          {g.name.charAt(0).toUpperCase()}
                        </span>
                        <span className="min-w-0">
                          <span className="block break-words hyphens-auto font-medium">{g.name}</span>
                          <span className="block text-xs text-gray-500">{g.group_members[0]?.count ?? 0} {g.group_members[0]?.count === 1 ? "member" : "members"}</span>
                        </span>
                      </span>
                      <span className="shrink-0 text-right text-sm">
                        {lines.length === 0 ? (
                          <span className="text-gray-400">{logged.has(g.id) ? "settled up" : "no expenses yet"}</span>
                        ) : (
                          lines.map(({ currency, cents }) => (
                            <Owed key={currency} cents={cents} currency={currency} label={cents > 0 ? "you are owed" : "you owe"} />
                          ))
                        )}
                      </span>
                    </Link>
                  );
                })}
              </Card>
              }
            />
          </section>
        </div>
      )}
    </>
  );
}

function FriendList({ friends }: { friends: Friend[] }) {
  if (friends.length === 0) {
    return <Card className="text-center text-gray-500">No friends yet. People you share a group with show up here.</Card>;
  }
  return (
    <Card pad="p-0" className="divide-y divide-gray-100">
      {friends.map((f) => (
        <Link key={f.id} href={`/friends/${f.id}`} prefetch={false} className="flex items-center justify-between gap-3 px-4 py-2.5 transition hover:bg-gray-50 sm:px-5 sm:py-4">
          <span className="flex min-w-0 items-center gap-3">
            <Avatar name={f.name} id={f.id} size="lg" />
            <span className="min-w-0">
              <span className="block break-words hyphens-auto font-medium">{f.name}</span>
              <span className="block text-xs text-gray-500">
                {f.standin && "not joined yet · "}
                {f.groups.length === 1 ? `In ${f.groups[0].groupName}` : `In ${f.groups.length} groups`}
              </span>
            </span>
          </span>
          <span className="shrink-0 text-right text-sm">
            <OwedLines lines={f.totals} />
          </span>
        </Link>
      ))}
    </Card>
  );
}
