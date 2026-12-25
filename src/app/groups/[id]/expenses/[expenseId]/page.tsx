import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionButton } from "@/components/action-button";
import { LiveRefresh } from "@/components/live-refresh";
import { LocalTime } from "@/components/local-time";
import { TWO } from "@/components/page-frame";
import { PageShell } from "@/components/page-shell";
import { Avatar, ButtonLink, Card, FormMessage, PageTop, SectionTitle, formatDate } from "@/components/ui";
import { categoryOf } from "@/lib/categories";
import { loadGroup } from "@/lib/group-data";
import { formatMoney } from "@/lib/money";
import { splitHeading } from "@/lib/splits";
import { createClient } from "@/lib/supabase/server";
import { addComment, deleteComment, deleteExpense, stopRepeating } from "../../../expense-actions";
import { HandOver } from "../../../hand-over";
import { handOver } from "../../../standin-actions";
import { firstName } from "@/lib/hand-over";
import { CommentForm } from "../../../comment-form";
import { REPEAT_OPTIONS } from "@/lib/recurring";

export const metadata: Metadata = { title: "Expense" };

export default function ExpensePage({ params, searchParams }: PageProps<"/groups/[id]/expenses/[expenseId]">) {
  return (
    <PageShell wide="computer">
      <ExpenseDetail params={params} searchParams={searchParams} />
    </PageShell>
  );
}

type Details = { items?: { name: string; price_cents: number; user_ids: string[] }[]; tax_cents?: number; tip_cents?: number };

// ST-15: the start of a comment, to tell its Delete button apart from the others for screen readers.
function excerpt(body: string) {
  const one = body.replace(/\s+/g, " ").trim();
  return one.length > 40 ? `${one.slice(0, 40).trimEnd()}…` : one;
}

async function ExpenseDetail({ params, searchParams }: Pick<PageProps<"/groups/[id]/expenses/[expenseId]">, "params" | "searchParams">) {
  const { id, expenseId } = await params;
  const sp = await searchParams;
  const supabase = await createClient();
  const [{ group, expenses, members, left, nameOf, youOr, youMid, user }, { data: comments }] = await Promise.all([
    loadGroup(id),
    supabase.from("expense_comments").select("*").eq("expense_id", expenseId).order("created_at"),
  ]);
  const e = expenses.find((x) => x.id === expenseId);
  if (!e) notFound();
  const cat = categoryOf(e.category);
  const someoneLeft = [e.paid_by, ...e.splits.map((s) => s.user_id)].some((uid) => !members.some((m) => m.id === uid));

  const leftHere = left.filter((p) => e.paid_by === p.id || e.splits.some((s) => s.user_id === p.id));

  const receiptUrl = e.receipt_path ? await supabase.storage.from("receipts").createSignedUrl(e.receipt_path, 600).then((r) => r.data?.signedUrl ?? null) : null;
  const isPdf = e.receipt_path?.endsWith(".pdf");
  const details = (e.split_details ?? {}) as Details;
  const source = e.recurring_source_id ? expenses.find((x) => x.id === e.recurring_source_id) : null;
  const repeatLabel = REPEAT_OPTIONS.find((o) => o.value === e.repeat_interval)?.label.toLowerCase();

  return (
    <>
      <PageTop href={`/groups/${id}`} back={group.name}>
        <LiveRefresh groupId={id} />
      </PageTop>
      {sp.receipt === "failed" && <FormMessage state={{ error: "The expense was saved, but the receipt couldn't be uploaded. Try again from Edit." }} />}
      {sp.stopped && <FormMessage state={{ message: "This expense will no longer repeat." }} />}
      {sp.handed && <FormMessage state={{ message: "Handed over. You can edit or delete this expense now." }} />}

      {/* Computers (P10): the comments stand beside the split. */}
      <div className={`space-y-4 sm:space-y-6 ${TWO.form}`}>
      <div className="min-w-0 space-y-4 sm:space-y-6">
      <Card className="space-y-4">
        <div className="flex items-start gap-4">
          <span className="grid h-14 w-14 shrink-0 place-items-center rounded-xl bg-gray-100 text-3xl">{cat.icon}</span>
          <div className="min-w-0">
            <h1 className="text-2xl font-semibold break-words">{e.description}</h1>
            <p className="text-3xl font-bold">{formatMoney(e.amount_cents, e.currency)}</p>
            <p className="mt-1 text-sm text-gray-500">
              {cat.label} · {formatDate(e.expense_date)}
            </p>
          </div>
        </div>
        {e.repeat_interval !== "none" && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-brand-50 px-3 py-2 text-sm text-brand-700">
            <span>
              {/* Only for someone who left before 2026-12-22: since then these stop by themselves (H4). */}
              {someoneLeft
                ? <>🔁 Set to repeat {repeatLabel}, but someone in it left the group. Stop repeating it, so nobody is charged by mistake.</>
                : <>🔁 Repeats {repeatLabel}. New copies are added automatically.</>}
            </span>
            <ActionButton action={stopRepeating.bind(null, id, e.id)} confirmText="Stop repeating this expense? Copies already added stay." variant="ghost" className="text-xs" pendingText="…">
              Stop repeating
            </ActionButton>
          </div>
        )}
        {e.recurring_source_id && (
          <p className="text-sm text-gray-500">
            🔁 Added automatically from a recurring expense
            {source && (
              <> (<Link href={`/groups/${id}/expenses/${source.id}`} className="text-brand-600 hover:underline">see original</Link>)</>
            )}
            .
          </p>
        )}
        <p className="text-sm text-gray-500">
          Added by {youMid(e.created_by)} on <LocalTime iso={e.created_at} />
          {new Date(e.updated_at).getTime() - new Date(e.created_at).getTime() > 1000 && (
            <> · edited <LocalTime iso={e.updated_at} /></>
          )}
        </p>
        <div className="flex flex-wrap gap-2">
          <ButtonLink href={`/groups/${id}/expenses/${e.id}/edit`} variant="secondary">Edit</ButtonLink>
          <ActionButton
            action={deleteExpense.bind(null, id, e.id)}
            confirmText={`Delete “${e.description}”? This can't be undone.`}
            variant="danger"
            pendingText="Deleting…"
            ifLeft={leftHere.map((p) => (
              <HandOver key={p.id} action={handOver.bind(null, id, p.id, e.id)} person={p} members={members} me={user.id}>
                Hand over {firstName(p.name)}&apos;s part to someone else
              </HandOver>
            ))}
          >
            Delete
          </ActionButton>
        </div>
      </Card>

      <section>
        <SectionTitle>{splitHeading(e.split_type)}</SectionTitle>
        <Card pad="p-0" className="divide-y divide-gray-100">
          <div className="flex items-center gap-3 px-4 py-3 sm:px-5">
            <Avatar name={nameOf(e.paid_by)} id={e.paid_by} />
            <span className="min-w-0 flex-1 break-words">
              <span className="font-medium">{youOr(e.paid_by)}</span> paid {formatMoney(e.amount_cents, e.currency)}
            </span>
          </div>
          {e.splits.map((s) => (
            <div key={s.user_id} className="flex items-center gap-3 py-3 pr-4 pl-12 sm:pr-5">
              <Avatar name={nameOf(s.user_id)} id={s.user_id} size="sm" />
              <span className="min-w-0 flex-1 break-words text-sm">
                {youOr(s.user_id)} {s.user_id === user.id ? "owe" : "owes"}{" "}
                <span className="font-semibold">{formatMoney(s.share_cents, e.currency)}</span>
              </span>
            </div>
          ))}
        </Card>
      </section>

      {e.split_type === "itemized" && details.items && (
        <section>
          <SectionTitle>Items</SectionTitle>
          <Card pad="p-0" className="divide-y divide-gray-100 text-sm">
            {details.items.map((item, i) => (
              <div key={i} className="flex justify-between gap-3 px-4 py-2.5 sm:px-5">
                <span className="min-w-0">
                  <span className="font-medium">{item.name || `Item ${i + 1}`}</span>
                  <span className="block text-xs text-gray-500">{item.user_ids.map((u, n) => (n ? youMid(u) : youOr(u))).join(", ")}</span>
                </span>
                <span className="shrink-0 tabular-nums">{formatMoney(item.price_cents, e.currency)}</span>
              </div>
            ))}
            {!!details.tax_cents && <div className="flex justify-between px-4 py-2.5 sm:px-5 text-gray-600"><span>Tax</span><span className="tabular-nums">{formatMoney(details.tax_cents, e.currency)}</span></div>}
            {!!details.tip_cents && <div className="flex justify-between px-4 py-2.5 sm:px-5 text-gray-600"><span>Tip</span><span className="tabular-nums">{formatMoney(details.tip_cents, e.currency)}</span></div>}
          </Card>
        </section>
      )}

      {e.notes && (
        <section>
          <SectionTitle>Notes</SectionTitle>
          <Card className="whitespace-pre-wrap text-sm">{e.notes}</Card>
        </section>
      )}

      {e.receipt_path && (
        <section>
          <SectionTitle>Receipt</SectionTitle>
          <Card>
            {!receiptUrl ? (
              <p className="text-sm text-gray-500">The receipt couldn&apos;t be loaded.</p>
            ) : isPdf ? (
              <a href={receiptUrl} target="_blank" rel="noopener noreferrer" className="font-semibold text-brand-600 hover:underline">📄 Open receipt (PDF)</a>
            ) : (
              <a href={receiptUrl} target="_blank" rel="noopener noreferrer" className="block">
                {/* eslint-disable-next-line @next/next/no-img-element -- short-lived signed URL from private storage */}
                <img src={receiptUrl} alt={`Receipt for ${e.description}`} className="max-h-[32rem] w-full rounded-lg object-contain" />
              </a>
            )}
          </Card>
        </section>
      )}

      </div>
      <section id="comments" className="min-w-0">
        <SectionTitle>Comments</SectionTitle>
        <Card className="space-y-4">
          {(comments ?? []).length === 0 && <p className="text-sm text-gray-500">No comments yet.</p>}
          {(comments ?? []).map((c) => (
            <div key={c.id} className="flex gap-3">
              <Avatar name={nameOf(c.user_id)} id={c.user_id} size="sm" />
              <div className="min-w-0 flex-1">
                <p className="text-xs text-gray-500">
                  <span className="font-semibold text-gray-700">{youOr(c.user_id)}</span> · <LocalTime iso={c.created_at} />
                </p>
                <p className="whitespace-pre-wrap break-words text-sm">{c.body}</p>
              </div>
              {c.user_id === user.id && (
                <ActionButton action={deleteComment.bind(null, id, e.id, c.id)} label={`Delete comment: ${excerpt(c.body)}`} confirmText="Delete this comment?" variant="ghost" className="text-xs" pendingText="…">
                  Delete
                </ActionButton>
              )}
            </div>
          ))}
          <CommentForm action={addComment.bind(null, id, e.id)} me={{ id: user.id, name: nameOf(user.id) }} />
        </Card>
      </section>
      </div>
    </>
  );
}
