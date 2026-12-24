import type { Metadata } from "next";
import Link from "next/link";
import { LiveRefresh } from "@/components/live-refresh";
import { TWO } from "@/components/page-frame";
import { PageShell } from "@/components/page-shell";
import { PaymentList, PaymentRow } from "@/components/payment-row";
import { Card, FormMessage, PageTop, SectionTitle } from "@/components/ui";
import { needsOneCurrencyChoice, oneCurrencyTransfers, rowAmount } from "@/lib/convert";
import { loadGroup } from "@/lib/group-data";
import { firstRows, orderSuggestions, paymentLine, paymentWords } from "@/lib/group-view";
import { formatMoney, isCurrency, shownCode, toDecimalString } from "@/lib/money";
import { getRates } from "@/lib/rates";
import { recordPayment } from "../../payment-actions";
import { MarkPaidButton, SettleForm } from "../../settle-form";

// Second look point 4 (Brian, 2026-12-16): one name for one action. The orange "Settle up" button opens "Settle up"
// (was "Record a payment"), the person's own suggested payments come first with "Mark as paid", and the free form sits
// under "Record a different payment", folded since P4 (2026-12-24).
export const metadata: Metadata = { title: "Settle up" };

export default function SettlePage({ params, searchParams }: PageProps<"/groups/[id]/settle">) {
  return (
    <PageShell wide="computer">
      <Settle params={params} searchParams={searchParams} />
    </PageShell>
  );
}

// Computers start with the form open. Before the page is drawn, so it never jumps open (SettleForm does the same after a tap).
const OPEN_WIDE = `if(matchMedia("(min-width:64rem)").matches)document.querySelectorAll("[data-settle-form] details").forEach(function(d){d.open=true})`;

async function Settle({ params, searchParams }: Pick<PageProps<"/groups/[id]/settle">, "params" | "searchParams">) {
  const { id } = await params;
  const sp = await searchParams;
  const { group, members, user, transfers: byCurrency, balances, nameOf } = await loadGroup(id);
  const str = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : "");
  const isMember = (uid: string) => members.some((m) => m.id === uid);

  // The form below is for a payment that isn't suggested. It starts from you, unless a link picked a payment (the
  // group page's "Mark paid", a friend page's "Record payment"); that payment is then the first row above, too.
  const from = isMember(str("from")) ? str("from") : user.id;
  const to = isMember(str("to")) ? str("to") : (members.find((m) => m.id !== from)?.id ?? user.id);
  const currency = isCurrency(str("currency")) ? str("currency") : group.default_currency;
  const picked = isMember(str("from")) && isMember(str("to")) ? { from, to, currency } : undefined;
  // Brian 12-17 (option A): when debts are in more than one currency, settle them all in the group's currency by
  // default (one payment per person), with "By currency" one tap away. No rates: fall back to by currency, and say so.
  const target = group.default_currency;
  const choice = needsOneCurrencyChoice(balances, target);
  // A "Mark paid" link for one currency's payment (group page, By currency) opens that view, so its row stays on top.
  const isPicked = (t: { from: string; to: string; currency: string }) => Boolean(picked && t.from === picked.from && t.to === picked.to && t.currency === picked.currency);
  let wantByCurrency = str("pay") === "currency" || (picked !== undefined && picked.currency !== target);
  const rates = choice && !wantByCurrency ? await getRates() : null;
  let oneCurrency = rates ? oneCurrencyTransfers(byCurrency, target, rates.rates) : null;
  // The same when that one payment is part of a pair that nets out the other way in one currency.
  if (oneCurrency && !oneCurrency.some(isPicked) && byCurrency.some(isPicked)) {
    wantByCurrency = true;
    oneCurrency = null;
  }
  const transfers = oneCurrency ?? byCurrency;
  const rows = orderSuggestions(transfers, user.id, picked);
  const pickedRow = rows.find(isPicked);
  // An old link (a reminder, a page left open) can point to a payment that isn't owed anymore: say so and fill in nothing,
  // instead of offering to record it a second time (M2, 2026-12-22). Otherwise the form gets today's amount, not the link's.
  const stale = str("from") !== "" && str("amount") !== "" && !pickedRow;
  // A picked one-currency row is paid with its own Mark as paid (each currency in full), so the form below isn't
  // filled with its converted amount (that would record one payment and leave cents behind).
  const formAmount = pickedRow && !oneCurrency ? toDecimalString(pickedRow.cents, pickedRow.currency) : "";
  const rowOf = (t: { from: string; to: string }) => oneCurrency?.find((r) => r.from === t.from && r.to === t.to);
  const partsOf = (t: { from: string; to: string }) =>
    rowOf(t)?.parts.map(({ from, to, cents, currency }) => ({ from, to, cents, currency }));
  const tab = (on: boolean) =>
    `tap-pad rounded-md px-2.5 py-1 font-medium ${on ? "bg-surface text-brand-700 shadow-sm ring-1 ring-field" : "text-gray-600"}`;
  const today = new Date().toISOString().slice(0, 10);

  return (
    <>
      <PageTop href={`/groups/${id}`} back={group.name}>
        <LiveRefresh groupId={id} />
      </PageTop>
      <h1 className="text-2xl font-semibold">Settle up</h1>
      {members.length < 2 ? (
        <Card className="text-gray-500">Invite someone to the group first.</Card>
      ) : (
        <>
          {stale && <FormMessage state={{ message: "That payment isn't owed anymore. This is what is left to settle:" }} />}
          {/* Computers (P8): the form for another payment stands open beside the suggestions, level with their list. */}
          <div className={`space-y-4 sm:space-y-6 ${TWO.form} lg:grid-rows-[auto_auto_1fr]`}>
          <section className="lg:contents">
            <div><SectionTitle
              action={choice && (
                <nav aria-label="Pay in" className="inline-flex rounded-lg bg-gray-100 p-1 text-sm max-sm:text-[0.8125rem]">
                  <Link href={`/groups/${id}/settle`} aria-current={!wantByCurrency ? "true" : undefined} className={tab(!wantByCurrency)}>
                    All in {shownCode(target)}
                  </Link>
                  <Link href={`/groups/${id}/settle?pay=currency`} aria-current={wantByCurrency ? "true" : undefined} className={tab(wantByCurrency)}>
                    By currency
                  </Link>
                </nav>
              )}
            >
              Suggested payments
            </SectionTitle></div>
            <Card pad="p-0" className="overflow-hidden lg:col-start-1">
              {rows.length === 0 ? (
                <p className="px-4 py-6 text-center text-gray-500">Nothing to settle right now.</p>
              ) : (
                <PaymentList
                  first={firstRows(rows.length, 8)}
                  rows={rows.map((t) => {
                    const row = rowOf(t);
                    const amount = row ? rowAmount(row) : formatMoney(t.cents, t.currency);
                    return (
                      <PaymentRow key={`${t.currency}-${t.from}-${t.to}`} line={paymentLine(t, user.id, nameOf, "pay")} amount={amount} picked={isPicked(t)}>
                        <MarkPaidButton
                          action={recordPayment.bind(null, id)}
                          payment={{ from: t.from, to: t.to, amount: toDecimalString(t.cents, t.currency), currency: t.currency, date: today }}
                          label={`Mark as paid: ${paymentWords(t, user.id, nameOf)} ${amount}`}
                          parts={partsOf(t)}
                        />
                      </PaymentRow>
                    );
                  })}
                />
              )}
            </Card>
            <div className="mt-2 space-y-1 px-1 text-xs text-gray-500 lg:col-start-1">
              {oneCurrency && rates && (
                <p>
                  ≈ converted to {shownCode(target)} at today&apos;s rates ({rates.updated.replace(/ \d\d:\d\d:\d\d.*$/, "")}). Each currency is
                  settled in full.
                </p>
              )}
              {choice && !wantByCurrency && !oneCurrency && (
                <p className="text-owe">Exchange rates are unavailable right now, so payments are shown per currency.</p>
              )}
              {rows.length > 0 && <p>This only records it. No real payment is made.</p>}
            </div>
          </section>

          {/* Folded, unless the link that led here asks for a payment that isn't in the list above. */}
          <div className="lg:col-start-2 lg:row-span-2 lg:row-start-2">
          <SettleForm
            key={`${from}-${to}-${formAmount}-${currency}`}
            action={recordPayment.bind(null, id)}
            members={members}
            currentUserId={user.id}
            defaults={{ from, to, amount: formAmount, currency, date: today }}
            open={Boolean(picked && !pickedRow && !stale)}
          />
          <script dangerouslySetInnerHTML={{ __html: OPEN_WIDE }} />
          </div>
          </div>
        </>
      )}
    </>
  );
}
