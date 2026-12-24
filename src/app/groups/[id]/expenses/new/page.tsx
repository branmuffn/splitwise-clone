import type { Metadata } from "next";
import { PageShell } from "@/components/page-shell";
import { PageTop } from "@/components/ui";
import { loadGroup } from "@/lib/group-data";
import { saveExpense } from "../../../expense-actions";
import { ExpenseForm } from "../../../expense-form";

export const metadata: Metadata = { title: "Add an expense" };

export default function NewExpensePage({ params }: PageProps<"/groups/[id]/expenses/new">) {
  return (
    <PageShell wide="computer">
      <NewExpense params={params} />
    </PageShell>
  );
}

async function NewExpense({ params }: Pick<PageProps<"/groups/[id]/expenses/new">, "params">) {
  const { id } = await params;
  const { group, members, user } = await loadGroup(id);
  return (
    <>
      <PageTop href={`/groups/${id}`} back={group.name} />
      <h1 className="text-2xl font-semibold">Add an expense</h1>
      <ExpenseForm
        action={saveExpense.bind(null, id, null)}
        expenseId={null}
        offline={{ groupId: id, base: null }}
        members={members}
        currentUserId={user.id}
        defaults={{
          description: "",
          amount: "",
          currency: group.default_currency,
          paidBy: user.id,
          category: "general",
          notes: "",
          date: new Date().toISOString().slice(0, 10),
          splitType: "equal",
          included: members.map((m) => m.id),
          values: {},
          items: [0, 1, 2].map(() => ({ name: "", price: "", who: members.map((m) => m.id) })),
          tax: "",
          tip: "",
          repeat: "none",
          hasReceipt: false,
        }}
      />
    </>
  );
}
