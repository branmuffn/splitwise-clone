import type { Metadata } from "next";
import { PageShell } from "@/components/page-shell";
import { BackLink, Card, SectionTitle } from "@/components/ui";
import { loadGroup } from "@/lib/group-data";
import { orderSuggestions, paymentWords } from "@/lib/group-view";
import { formatMoney, isCurrency, toDecimalString } from "@/lib/money";
import { recordPayment } from "../../payment-actions";
import { MarkPaidButton, SettleForm } from "../../settle-form";

// Second look point 4 (Brian, 2026-12-16): one name for one action. The orange "Settle up" button opens "Settle up"
// (was "Record a payment"), the person's own suggested payments come first with "Mark as paid", and the free form sits
// under "Record a different payment".
export const metadata: Metadata = { title: "Settle up" };

export default function SettlePage({ params, searchParams }: PageProps<"/groups/[id]/settle">) {
  return (
    <PageShell>
      <Settle params={params} searchParams={searchParams} />
    </PageShell>
  );
}

async function Settle({ params, searchParams }: Pick<PageProps<"/groups/[id]/settle">, "params" | "searchParams">) {
  const { id } = await params;
  const sp = await searchParams;
  const { group, members, user, transfers, nameOf } = await loadGroup(id);
  const str = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : "");
  const isMember = (uid: string) => members.some((m) => m.id === uid);

  // The form below is for a payment that isn't suggested. It starts from you, unless a link picked a payment (the
  // group page's "Mark paid", a friend page's "Record payment"); that payment is then the first row above, too.
  const from = isMember(str("from")) ? str("from") : user.id;
  const to = isMember(str("to")) ? str("to") : (members.find((m) => m.id !== from)?.id ?? user.id);
  const currency = isCurrency(str("currency")) ? str("currency") : group.default_currency;
  const amount = /^[\d.]+$/.test(str("amount")) ? str("amount") : "";
  const picked = str("from") ? { from, to, currency } : undefined;
  const rows = orderSuggestions(transfers, user.id, picked);
  const today = new Date().toISOString().slice(0, 10);

  return (
    <>
      <BackLink href={`/groups/${id}`}>{group.name}</BackLink>
      <h1 className="text-2xl font-semibold">Settle up</h1>
      {members.length < 2 ? (
        <Card className="text-gray-500">Invite someone to the group first.</Card>
      ) : (
        <>
          <section>
            <SectionTitle>Suggested payments</SectionTitle>
            <Card className="p-0">
              {rows.length === 0 ? (
                <p className="px-5 py-6 text-center text-gray-500">Nothing to settle right now.</p>
              ) : (
                <ul className="divide-y divide-gray-100">
                  {rows.map((t) => {
                    const mine = t.from === user.id || t.to === user.id;
                    const isPicked = picked && t.from === picked.from && t.to === picked.to && t.currency === picked.currency;
                    return (
                      <li
                        key={`${t.currency}-${t.from}-${t.to}`}
                        className={`flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-5 py-3 ${isPicked ? "bg-brand-50" : ""}`}
                      >
                        <span className={`min-w-0 break-words text-sm ${mine ? "font-medium" : ""}`}>
                          {paymentWords(t, user.id, nameOf)} <span className="whitespace-nowrap font-semibold">{formatMoney(t.cents, t.currency)}</span>
                        </span>
                        <MarkPaidButton
                          action={recordPayment.bind(null, id)}
                          payment={{ from: t.from, to: t.to, amount: toDecimalString(t.cents, t.currency), currency: t.currency, date: today }}
                          label={`Mark as paid: ${paymentWords(t, user.id, nameOf)} ${formatMoney(t.cents, t.currency)}`}
                        />
                      </li>
                    );
                  })}
                </ul>
              )}
            </Card>
            <p className="mt-2 px-1 text-xs text-gray-500">
              Mark as paid only records that money changed hands outside the app. No real payment is made.
            </p>
          </section>

          <section>
            <SectionTitle>Record a different payment</SectionTitle>
            <SettleForm
              key={`${from}-${to}-${amount}-${currency}`}
              action={recordPayment.bind(null, id)}
              members={members}
              currentUserId={user.id}
              defaults={{ from, to, amount, currency, date: today }}
            />
          </section>
        </>
      )}
    </>
  );
}
