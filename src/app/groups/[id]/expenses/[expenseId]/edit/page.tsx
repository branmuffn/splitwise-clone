import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PageShell } from "@/components/page-shell";
import { PageTop } from "@/components/ui";
import { loadGroup } from "@/lib/group-data";
import { editDefaults } from "@/lib/expense-input";
import { joinAnd } from "@/lib/remind";
import { formerPeople } from "@/lib/save-expense";
import { createClient } from "@/lib/supabase/server";
import { saveExpense } from "../../../../expense-actions";
import { ExpenseForm, type LeftInExpense } from "../../../../expense-form";

export const metadata: Metadata = { title: "Edit expense" };

export default function EditExpensePage({ params }: PageProps<"/groups/[id]/expenses/[expenseId]/edit">) {
  return (
    <PageShell wide="computer">
      <EditExpense params={params} />
    </PageShell>
  );
}

async function EditExpense({ params }: Pick<PageProps<"/groups/[id]/expenses/[expenseId]/edit">, "params">) {
  const { id, expenseId } = await params;
  const { members, user, expenses } = await loadGroup(id);
  const e = expenses.find((x) => x.id === expenseId);
  if (!e) notFound();

  const memberIds = members.map((m) => m.id);
  // H2 (2026-12-22): someone in it left the group. The form keeps showing the stored payer and shares, and only the parts
  // that aren't money can be saved (saveExpenseCore checks it).
  const gone = [...new Set([e.paid_by, ...e.splits.map((s) => s.user_id)])].filter((uid) => !memberIds.includes(uid));
  let left: LeftInExpense | undefined;
  if (gone.length > 0) {
    const payerLeft = gone.includes(e.paid_by);
    const who = payerLeft ? [e.paid_by] : gone;
    const { people } = await formerPeople(await createClient(), id, gone);
    const names = people.filter((p) => who.includes(p.id)).map((p) => p.name);
    left = {
      payer: payerLeft ? e.paid_by : null,
      who: names.length === who.length ? joinAnd(names) : undefined,
      people: gone.map((uid) => ({ id: uid, name: people.find((p) => p.id === uid)?.name ?? "Former member" })),
      shares: Object.fromEntries(e.splits.map((s) => [s.user_id, s.share_cents])),
    };
  }

  return (
    <>
      <PageTop href={`/groups/${id}/expenses/${e.id}`} back="Back to expense" />
      <h1 className="text-2xl font-semibold">Edit expense</h1>
      <ExpenseForm
        action={saveExpense.bind(null, id, e.id)}
        expenseId={e.id}
        offline={{ groupId: id, base: e.updated_at }}
        members={members}
        currentUserId={user.id}
        left={left}
        defaults={editDefaults(e, memberIds)}
      />
    </>
  );
}
