import { PendingExpenses } from "@/components/pending-expenses";
import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import { ActionButton } from "@/components/action-button";
import { GroupTimeZone } from "@/components/group-time-zone";
import { LiveRefresh } from "@/components/live-refresh";
import { PageShell } from "@/components/page-shell";
import { Avatar, BackLink, ButtonLink, Card, Chevron, FormMessage, Input, Label, SectionTitle, Select, formatDate } from "@/components/ui";
import { simplifiedTransfers, type Transfer } from "@/lib/balances";
import { CATEGORIES, categoryOf } from "@/lib/categories";
import { convertBalances, oneCurrencyTransfers, rowAmount, type SettleRow } from "@/lib/convert";
import { filterExpenses, filterPayments, hasFilters, parseFilters, type LedgerFilters } from "@/lib/filters";
import { loadGroup, type GroupData } from "@/lib/group-data";
import { currencyLabel, formatMoney, shownCode, toDecimalString } from "@/lib/money";
import { getRates } from "@/lib/rates";
import { reminderText } from "@/lib/remind";
import { RemindButton } from "@/components/remind-button";
import { isSolo, nothingLogged, showFullInvite } from "@/lib/group-view";
import { deletePayment } from "../payment-actions";
import { CopyCode, InviteLink } from "../copy-code";
import { AddStandInForm } from "../settings-form";
import { addStandIn } from "../standin-actions";

// ST-01: a fixed title per page. The group's name would need a second database trip (loadGroup isn't cached).
export const metadata: Metadata = { title: "Group" };

export default function GroupPage({ params, searchParams }: PageProps<"/groups/[id]">) {
  return (
    <PageShell fallback="Loading group…">
      <GroupDetail params={params} searchParams={searchParams} />
    </PageShell>
  );
}

const notices: Record<string, string> = {
  "deleted=expense": "Expense deleted.",
  "deleted=payment": "Payment deleted.",
  "paid=1": "Payment recorded.",
  "joined=1": "You joined the group. Welcome!",
  "claimed=1": "You're in! Everything logged for you is now yours.",
  "added=1": "Added. They can take over their spot from the invite link.",
};

// Balances and suggested payments, either per currency or converted into one.
type BalanceView = {
  converted: boolean;
  currency: string | null; // set when converted
  rows: Map<string, { cur: string; cents: number }[]>; // user -> lines
  transfers: (Transfer | SettleRow)[];
  note?: React.ReactNode;
};

async function GroupDetail({ params, searchParams }: Pick<PageProps<"/groups/[id]">, "params" | "searchParams">) {
  const { id } = await params;
  const sp = await searchParams;
  const notice = Object.entries(notices).find(([k]) => {
    const [key, value] = k.split("=");
    return sp[key] === value;
  })?.[1];
  const filters = parseFilters(sp);
  const wantConverted = sp.view === "converted";
  const data = await loadGroup(id);
  const { group, members, user, balances } = data;
  const currencies = [...balances.keys()];

  let view: BalanceView = {
    converted: false,
    currency: null,
    rows: new Map(members.map((m) => [m.id, [...balances].map(([cur, map]) => ({ cur, cents: map.get(m.id) ?? 0 })).filter((x) => x.cents)])),
    transfers: data.transfers,
  };
  if (wantConverted) {
    const rates = await getRates();
    if (!rates) {
      view.note = <span className="text-owe">Exchange rates are unavailable right now, so balances are shown per currency.</span>;
    } else {
      const target = group.default_currency;
      const { net, missing } = convertBalances(balances, target, rates.rates);
      view = {
        converted: true,
        currency: target,
        rows: new Map(members.map((m) => [m.id, net.get(m.id) ? [{ cur: target, cents: net.get(m.id)! }] : []])),
        // Brian 12-18 (2b): the same rows as Settle up's "All in", so its Mark paid settles each currency in full
        transfers: oneCurrencyTransfers(data.transfers, target, rates.rates) ?? simplifiedTransfers(new Map([[target, net]])),
        note: (
          <>
            Approximate, converted to {shownCode(target)} at today&apos;s rates ({rates.updated.replace(/ \d\d:\d\d:\d\d.*$/, "")}).{" "}
            {missing.length > 0 && <>No rate for {missing.map(shownCode).join(", ")}. </>}
            <a href="https://www.exchangerate-api.com" target="_blank" rel="noopener noreferrer" className="underline">Rates by Exchange Rate API</a>
          </>
        ),
      };
    }
  }

  const h = await headers();
  const origin = `${h.get("x-forwarded-proto") ?? "http"}://${h.get("host")}`;
  const filterQuery = new URLSearchParams(Object.entries(filters).filter(([, v]) => v) as [string, string][]).toString();
  // Second look (Brian, 2026-12-16): point 1, a group with only you asks "Who are you splitting with?" and an empty group
  // says "No expenses yet" instead of "settled up"; point 5, the full invite block only while it is needed.
  const solo = isSolo(members);
  const empty = nothingLogged(data.expenses, data.payments);
  const inviteUrl = `${origin}/join/${group.join_code}`;

  return (
    <>
      <div className="flex items-center justify-between">
        <BackLink href="/">All groups</BackLink>
        <LiveRefresh groupId={id} />
        {group.created_by === user.id && <GroupTimeZone groupId={id} />}
      </div>
      {notice && <FormMessage state={{ message: notice }} />}

      <Card className="space-y-4">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <h1 className="break-words hyphens-auto text-2xl font-semibold">{group.name}</h1>
            <p className="text-sm text-gray-500">
              {members.length} {members.length === 1 ? "member" : "members"} · {shownCode(group.default_currency)}
              {group.simplify_debts ? " · simplified debts" : ""}
            </p>
            <YourBalance view={view} userId={user.id} empty={empty} />
          </div>
          {/* Just you: the invite lives in the "Who are you splitting with?" card below. Someone not joined yet: the full
              block. Everyone in: one small button; the code and link stay in Settings. */}
          {solo ? null : showFullInvite(members) ? (
            <div className="sm:text-right">
              <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-gray-500">Invite friends</p>
              <div className="flex flex-wrap items-center gap-2 sm:justify-end">
                <InviteLink url={inviteUrl} groupName={group.name} />
                <CopyCode code={group.join_code} />
              </div>
              <Link href={`/groups/${id}/settings#add-person`} className="mt-1.5 -my-2 inline-block py-2 text-sm font-medium text-brand-600 hover:underline">+ Add people by name</Link>
            </div>
          ) : (
            <ButtonLink href={`/groups/${id}/settings#invite`} variant="secondary" className="self-start px-3 py-1.5 max-sm:py-2">
              Invite
            </ButtonLink>
          )}
        </div>
        {/* Phones (Brian picked S2, 2026-11-14): Add expense moves to the round + button, Settle up goes full width, and
            Charts / Activity / Settings become one row of tabs. Tablets and laptops: unchanged. */}
        <div className="flex flex-wrap gap-2">
          <ButtonLink href={`/groups/${id}/expenses/new`} prefetch className="max-sm:hidden">+ Add expense</ButtonLink>
          <ButtonLink href={`/groups/${id}/settle`} prefetch variant="owe" className="max-sm:w-full max-sm:py-3">Settle up</ButtonLink>
          <div className="flex flex-wrap gap-2 max-sm:w-full max-sm:flex-nowrap max-sm:gap-0 max-sm:border-b max-sm:border-gray-200 max-sm:*:flex-1 max-sm:*:rounded-none max-sm:*:border-0 max-sm:*:bg-transparent max-sm:*:py-3 max-sm:*:shadow-none">
            <ButtonLink href={`/groups/${id}/stats`} prefetch variant="secondary">Charts</ButtonLink>
            <ButtonLink href={`/groups/${id}/activity`} prefetch variant="secondary">Activity</ButtonLink>
            <ButtonLink href={`/groups/${id}/settings`} prefetch variant="secondary">Settings</ButtonLink>
          </div>
        </div>
      </Card>

      {(currencies.length > 1 || (currencies.length === 1 && currencies[0] !== group.default_currency) || wantConverted) && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-gray-500">Show balances:</span>
          {/* ST-19: the selected view is announced (aria-current), not only shown by the white background. */}
          <div className="inline-flex rounded-lg bg-gray-100 p-1">
            <Link href={`/groups/${id}${filterQuery ? `?${filterQuery}` : ""}`} prefetch aria-current={!view.converted ? "true" : undefined} className={`tap-pad rounded-md px-3 py-1 font-medium ${!view.converted ? "bg-surface text-brand-700 shadow-sm ring-1 ring-field" : "text-gray-600"}`}>
              By currency
            </Link>
            <Link href={`/groups/${id}?view=converted${filterQuery ? `&${filterQuery}` : ""}`} prefetch aria-current={view.converted ? "true" : undefined} className={`tap-pad rounded-md px-3 py-1 font-medium ${view.converted ? "bg-surface text-brand-700 shadow-sm ring-1 ring-field" : "text-gray-600"}`}>
              All in {shownCode(group.default_currency)}
            </Link>
          </div>
        </div>
      )}
      {view.note && <p className="-mt-3 text-xs text-gray-500">{view.note}</p>}

      {solo ? (
        <Card id="add-people" className="space-y-4">
          <div>
            <h2 className="text-lg font-semibold">Who are you splitting with?</h2>
            <p className="text-sm text-gray-500">Add them by name, or send them the invite link to join.</p>
          </div>
          <AddStandInForm action={addStandIn.bind(null, id)} back="group" />
          <div className="flex flex-wrap items-center gap-2 border-t border-gray-100 pt-4">
            <InviteLink url={inviteUrl} groupName={group.name} />
            <CopyCode code={group.join_code} />
          </div>
        </Card>
      ) : (
        <div className="grid gap-6 sm:grid-cols-2">
          <Balances data={data} view={view} empty={empty} />
          <Suggested data={data} view={view} origin={origin} empty={empty} />
        </div>
      )}

      <Ledger data={data} filters={filters} keepView={wantConverted} filterQuery={filterQuery} solo={solo} />

      {/* Phones: a round + button for a new expense, always within thumb reach (Brian picked S2, a bit bigger than the
          mockup), plus room at the bottom so it never covers the last row. Tablets and laptops use the header button. */}
      <Link
        href={`/groups/${id}/expenses/new`}
        prefetch
        aria-label="Add expense"
        className="fixed bottom-[calc(1.25rem+env(safe-area-inset-bottom))] right-5 z-40 grid h-[68px] w-[68px] place-items-center rounded-full bg-brand-500 text-4xl font-light leading-none text-white shadow-lg shadow-black/25 transition active:scale-95 sm:hidden"
      >
        +
      </Link>
      <div aria-hidden className="h-16 sm:hidden" />
    </>
  );
}

function YourBalance({ view, userId, empty }: { view: BalanceView; userId: string; empty: boolean }) {
  const mine = view.rows.get(userId) ?? [];
  if (mine.length === 0) return <p className="mt-2 text-sm font-medium text-gray-500">{empty ? "No expenses yet." : "You are all settled up."}</p>;
  return (
    <div className="mt-2 space-y-0.5 text-sm font-medium">
      {mine.map(({ cur, cents }) => (
        <p key={cur} className={cents > 0 ? "text-brand-600" : "text-owe"}>
          {cents > 0 ? "You are owed " : "You owe "}
          {view.converted && "≈ "}
          {formatMoney(Math.abs(cents), cur)}
        </p>
      ))}
    </div>
  );
}

function Balances({ data, view, empty }: { data: GroupData; view: BalanceView; empty: boolean }) {
  const { members, user, group } = data;
  return (
    <section>
      <SectionTitle>Balances</SectionTitle>
      <Card className="divide-y divide-gray-100 p-0">
        {members.map((m) => {
          const lines = view.rows.get(m.id) ?? [];
          return (
            /* T25 (Brian, 2026-11-28): "Alex (demo) … (you)" was cut while the row edges sat empty. Tighter edges on
               phones, the amount's "gets back" / "owes" sits small above the number (a narrow column), and a long
               name wraps to a second line instead of "…". */
            <div key={m.id} className="flex items-center justify-between gap-2 px-4 py-3 sm:gap-3 sm:px-5">
              <span className="flex min-w-0 items-center gap-2.5 sm:gap-3">
                <Avatar name={m.name} id={m.id} />
                <span className="min-w-0 break-words leading-snug">
                  {m.name}
                  {m.id === user.id && <span className="whitespace-nowrap text-gray-400"> (you)</span>}
                  {m.standin && <span className="ml-1 inline-block whitespace-nowrap rounded-full bg-gray-100 px-2 py-0.5 text-xs text-gray-500">not joined yet</span>}
                </span>
              </span>
              <span className="shrink-0 text-right text-sm leading-tight">
                {lines.length === 0 && <span className="text-gray-400">{empty ? formatMoney(0, group.default_currency) : "settled up"}</span>}
                {lines.map(({ cur, cents }) => (
                  <span key={cur} className={`block ${cents > 0 ? "text-brand-600" : "text-owe"} [&+&]:mt-1`}>
                    <span className="block text-xs">{cents > 0 ? "gets back" : "owes"}</span>
                    <span className="font-semibold">{view.converted && "≈"}{formatMoney(Math.abs(cents), cur)}</span>
                  </span>
                ))}
              </span>
            </div>
          );
        })}
      </Card>
    </section>
  );
}

function Suggested({ data, view, origin, empty }: { data: GroupData; view: BalanceView; origin: string; empty: boolean }) {
  const { user, youOr, group, members } = data;
  const memberOf = (uid: string) => members.find((m) => m.id === uid);
  const me = memberOf(user.id)?.name ?? "me";
  return (
    <section>
      <SectionTitle>{view.converted || group.simplify_debts ? "Suggested payments" : "Who owes whom"}</SectionTitle>
      <Card className="p-0">
        {view.transfers.length === 0 ? (
          <p className="px-5 py-6 text-center text-gray-500">{empty ? "No expenses yet" : "Everyone is settled up 🎉"}</p>
        ) : (
          <ul className="divide-y divide-gray-100">
            {view.transfers.map((t) => {
              const amount = formatMoney(t.cents, t.currency);
              const shown = "parts" in t ? rowAmount(t) : `${view.converted ? "≈" : ""}${amount}`;
              const settleUrl = `/groups/${group.id}/settle?from=${t.from}&to=${t.to}&amount=${toDecimalString(t.cents, t.currency)}&currency=${t.currency}`;
              // Remind whoever owes you: a drafted email if they have an address, else the share sheet / copy
              // (stand-ins get the invite link, since they can't open the group until they pick their name).
              const debtor = t.to === user.id && t.from !== user.id ? memberOf(t.from) : undefined;
              const remind = debtor
                ? reminderText({
                    to: debtor.name, from: me, amounts: [t.cents ? amount : shown], groupName: group.name, standin: debtor.standin,
                    link: debtor.standin ? `${origin}/join/${group.join_code}` : `${origin}${settleUrl}`,
                  })
                : null;
              return (
                <li key={`${t.currency}-${t.from}-${t.to}`} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-5 py-3">
                  <span className="min-w-0 text-sm">
                    <span className={t.from === user.id ? "font-semibold text-owe" : "font-medium"}>{youOr(t.from)}</span>
                    {t.from === user.id ? " owe " : " owes "}
                    <span className={t.to === user.id ? "font-semibold text-brand-600" : "font-medium"}>
                      {t.to === user.id ? "you" : youOr(t.to)}
                    </span>{" "}
                    <span className="font-semibold">{shown}</span>
                  </span>
                  <span className="flex shrink-0 gap-1">
                    {remind && debtor && (
                      <RemindButton
                        name={debtor.name}
                        email={debtor.email}
                        reminder={remind}
                        className="tap-pad rounded-md px-2 py-1 text-xs font-semibold text-gray-600 hover:bg-gray-100 max-sm:inline-flex max-sm:min-h-10 max-sm:items-center max-sm:rounded-lg max-sm:border max-sm:border-current max-sm:px-3.5 max-sm:text-sm"
                      />
                    )}
                    <Link href={settleUrl} className="tap-pad rounded-md px-2 py-1 text-xs font-semibold text-brand-600 hover:bg-brand-50 max-sm:inline-flex max-sm:min-h-10 max-sm:items-center max-sm:rounded-lg max-sm:border max-sm:border-current max-sm:px-3.5 max-sm:text-sm">
                      Mark paid
                    </Link>
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </section>
  );
}

function FilterBar({ data, filters, keepView }: { data: GroupData; filters: LedgerFilters; keepView: boolean }) {
  const currencies = [...new Set([...data.expenses.map((e) => e.currency), ...data.payments.map((p) => p.currency)])].sort();
  return (
    <details className="group rounded-2xl border border-line bg-surface shadow-sm" open={hasFilters(filters)}>
      <summary className="flex cursor-pointer list-none items-center justify-between px-5 py-3 text-sm font-medium text-gray-700 [&::-webkit-details-marker]:hidden">
        <span>🔍 Search &amp; filter</span>
        <Chevron dir="down" className="text-gray-400 transition group-open:rotate-180" />
      </summary>
      <form method="get" className="grid gap-3 border-t border-gray-100 px-5 py-4 sm:grid-cols-3">
        {keepView && <input type="hidden" name="view" value="converted" />}
        <div className="sm:col-span-3">
          <Label htmlFor="q">Search</Label>
          <Input id="q" name="q" type="search" defaultValue={filters.q ?? ""} placeholder="Description or notes" />
        </div>
        <div>
          <Label htmlFor="f-category">Category</Label>
          <Select id="f-category" name="category" defaultValue={filters.category ?? ""}>
            <option value="">Any</option>
            {CATEGORIES.map((c) => <option key={c.value} value={c.value}>{c.icon} {c.label}</option>)}
          </Select>
        </div>
        <div>
          <Label htmlFor="f-person">Person</Label>
          <Select id="f-person" name="person" defaultValue={filters.person ?? ""}>
            <option value="">Anyone</option>
            {data.members.map((m) => <option key={m.id} value={m.id}>{m.id === data.user.id ? `${m.name} (you)` : m.name}</option>)}
          </Select>
        </div>
        <div>
          <Label htmlFor="f-currency">Currency</Label>
          <Select id="f-currency" name="currency" defaultValue={filters.currency ?? ""}>
            <option value="">Any</option>
            {currencies.map((c) => <option key={c} value={c}>{currencyLabel(c, "short")}</option>)}
          </Select>
        </div>
        <div>
          <Label htmlFor="f-from">From</Label>
          <Input id="f-from" name="from" type="date" defaultValue={filters.from ?? ""} />
        </div>
        <div>
          <Label htmlFor="f-to">To</Label>
          <Input id="f-to" name="to" type="date" defaultValue={filters.to ?? ""} />
        </div>
        <div className="flex items-end gap-2">
          <button type="submit" className="rounded-lg bg-brand-500 px-4 py-2.5 text-sm font-semibold text-white hover:brightness-95">Apply</button>
          {hasFilters(filters) && (
            <Link href={`/groups/${data.group.id}${keepView ? "?view=converted" : ""}`} className="rounded-lg px-3 py-2.5 text-sm font-medium text-gray-600 hover:bg-gray-100">
              Clear
            </Link>
          )}
        </div>
      </form>
    </details>
  );
}

type Row =
  | { kind: "expense"; date: string; created: string; e: GroupData["expenses"][number] }
  | { kind: "payment"; date: string; created: string; p: GroupData["payments"][number] };

function Ledger({ data, filters, keepView, filterQuery, solo }: { data: GroupData; filters: LedgerFilters; keepView: boolean; filterQuery: string; solo: boolean }) {
  const { group, youOr, user } = data;
  const expenses = filterExpenses(data.expenses, filters);
  const payments = filterPayments(data.payments, filters);
  const filtered = hasFilters(filters);
  const rows: Row[] = [
    ...expenses.map((e) => ({ kind: "expense" as const, date: e.expense_date, created: e.created_at, e })),
    ...payments.map((p) => ({ kind: "payment" as const, date: p.paid_on, created: p.created_at, p })),
  ].sort((a, b) => b.date.localeCompare(a.date) || b.created.localeCompare(a.created));

  const months = new Map<string, Row[]>();
  for (const r of rows) {
    const key = formatDate(r.date, { month: "long", year: "numeric" });
    months.set(key, [...(months.get(key) ?? []), r]);
  }

  return (
    <section className="space-y-3">
      <SectionTitle
        action={
          <a href={`/groups/${group.id}/export${filterQuery ? `?${filterQuery}` : ""}`} className="-my-2.5 inline-block py-2.5 text-xs font-semibold text-brand-600 hover:underline" download>
            ⬇ Export CSV
          </a>
        }
      >
        Expenses &amp; payments
      </SectionTitle>
      <FilterBar data={data} filters={filters} keepView={keepView} />
      {filtered && (
        <p className="px-1 text-sm text-gray-500">
          {rows.length} {rows.length === 1 ? "result" : "results"}
          {expenses.length > 0 && (
            <> · expenses total {Object.entries(expenses.reduce<Record<string, number>>((acc, e) => ({ ...acc, [e.currency]: (acc[e.currency] ?? 0) + e.amount_cents }), {}))
              .map(([c, v]) => formatMoney(v, c)).join(" + ")}</>
          )}
        </p>
      )}
      <PendingExpenses groupId={group.id} userId={user.id} />
      {rows.length === 0 ? (
        <Card className="text-center text-gray-500">
          {filtered ? "Nothing matches these filters." : solo ? "No expenses yet. Add the people you split with first." : (
            <>
              No expenses yet.{" "}
              <Link href={`/groups/${group.id}/expenses/new`} className="font-semibold text-brand-600 hover:underline">
                Add the first one
              </Link>
            </>
          )}
        </Card>
      ) : (
        <div className="space-y-4">
          {[...months].map(([month, items]) => (
            <div key={month}>
              <p className="mb-1 px-1 text-xs font-semibold uppercase tracking-wide text-gray-400">{month}</p>
              <Card className="divide-y divide-gray-100 p-0">
                {items.map((r) => (r.kind === "expense" ? <ExpenseRow key={r.e.id} e={r.e} data={data} /> : (
                  <div key={r.p.id} className="flex items-center gap-3 px-4 py-3">
                    <DateBadge date={r.date} />
                    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-brand-50 text-lg max-[359px]:hidden">💸</span>
                    <div className="min-w-[5.5rem] flex-1 text-sm">
                      <p className="font-medium">
                        {youOr(r.p.from_user)} paid {r.p.to_user === user.id ? "you" : youOr(r.p.to_user)}{" "}
                        {formatMoney(r.p.amount_cents, r.p.currency)}
                      </p>
                      {r.p.note && <p className="break-words hyphens-auto text-gray-500">{r.p.note}</p>}
                    </div>
                    <ActionButton
                      action={deletePayment.bind(null, group.id, r.p.id)}
                      label={`Delete payment: ${youOr(r.p.from_user)} paid ${r.p.to_user === user.id ? "you" : youOr(r.p.to_user)} ${formatMoney(r.p.amount_cents, r.p.currency)}`}
                      confirmText="Delete this payment? Balances will change back."
                      variant="ghost"
                      className="px-2 py-1 text-xs max-sm:min-h-10 max-sm:px-3 max-sm:text-sm"
                      pendingText="…"
                    >
                      Delete
                    </ActionButton>
                  </div>
                )))}
              </Card>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function DateBadge({ date }: { date: string }) {
  return (
    <div className="w-9 shrink-0 text-center text-[11px] uppercase leading-tight text-gray-500">
      {formatDate(date, { month: "short" })}
      <div className="text-base font-semibold text-gray-700">{formatDate(date, { day: "numeric" })}</div>
    </div>
  );
}

function ExpenseRow({ e, data }: { e: GroupData["expenses"][number]; data: GroupData }) {
  const me = data.user.id;
  const myShare = e.splits.find((s) => s.user_id === me)?.share_cents ?? 0;
  const net = e.paid_by === me ? e.amount_cents - myShare : -myShare;
  const cat = categoryOf(e.category);
  const badges = [
    (e.repeat_interval !== "none" || e.recurring_source_id) && { icon: "🔁", label: "Recurring" },
    e.receipt_path && { icon: "📎", label: "Has receipt" },
    e.commentCount > 0 && { icon: `💬${e.commentCount}`, label: `${e.commentCount} ${e.commentCount === 1 ? "comment" : "comments"}` },
  ].filter(Boolean) as { icon: string; label: string }[];
  // ST-16 / ST-27 (2026-12-08): the row read "Beach house rental1 comments" (aria-label on a plain span is ignored or run
  // together). The icons are hidden from screen readers and a hidden ", 1 comment" follows the title. It sits between the
  // two lines, not inside the first line, so it can never stick out past the row. V2-2 (2026-12-09): both lines wrap
  // instead of ending in "...". The category icon is an image named
  // by its label.
  return (
    <Link href={`/groups/${data.group.id}/expenses/${e.id}`} className="flex items-center gap-3 px-4 py-3 transition hover:bg-gray-50">
      <DateBadge date={e.expense_date} />
      {/* V2-2: under 360 px the name column was 31 px wide and names broke mid-word; the picture hides there (screen readers still hear the category). */}
      <span role="img" aria-label={cat.label} className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-gray-100 text-lg max-[359px]:sr-only" title={cat.label}>{cat.icon}</span>
      {/* The name column keeps at least 5.5rem so words wrap whole; "you borrowed" wraps to two lines instead. */}
      <div className="min-w-[5.5rem] flex-1">
        <p className="break-words hyphens-auto font-medium">
          {e.description}
          {badges.map((b) => <span key={b.label} aria-hidden className="ml-1.5 text-xs font-normal text-gray-500" title={b.label}>{b.icon}</span>)}
        </p>
        {badges.length > 0 && <span className="sr-only">, {badges.map((b) => b.label).join(", ")}</span>}
        <p className="break-words hyphens-auto text-sm text-gray-500">
          {data.youOr(e.paid_by)} paid {formatMoney(e.amount_cents, e.currency)}
        </p>
      </div>
      <div className="text-right text-xs">
        {net === 0 ? (
          <span className="text-gray-400">not involved</span>
        ) : (
          <>
            <span className={net > 0 ? "text-brand-600" : "text-owe"}>{net > 0 ? "you lent" : "you borrowed"}</span>
            <span className={`block text-sm font-semibold ${net > 0 ? "text-brand-600" : "text-owe"}`}>
              {formatMoney(Math.abs(net), e.currency)}
            </span>
          </>
        )}
      </div>
    </Link>
  );
}
