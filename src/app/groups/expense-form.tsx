"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Announce } from "@/components/announce";
import { TwoVersions } from "@/components/two-versions";
import { TWO } from "@/components/page-frame";
import { SaveBar } from "@/components/save-bar";
import { Avatar, Button, Card, FoldCard, FormMessage, Input, Label, Select, Textarea } from "@/components/ui";
import { useSafeAction } from "@/components/use-safe-action";
import { CATEGORIES, categoryOf } from "@/lib/categories";
import { dayLabel, moreDetailsInUse } from "@/lib/expense-details";
import {
  cantRepeatMessage, leftNotice, moneyLockedMessage, payerLeftMessage, queuedDefaults, readDetails, readExpense, sameMoney, type ExpenseDefaults, type ItemRow,
} from "@/lib/expense-input";
import { CURRENCIES, currencyLabel, formatMoney, parseAmount, shownCode, toDecimalString } from "@/lib/money";
import { addToQueue, isOffline, readQueue, removeFromQueue, type QueuedExpense } from "@/lib/offline-queue";
import { REPEAT_OPTIONS } from "@/lib/recurring";
import type { ExpenseVersion } from "@/lib/save-expense";
import { splitSummary } from "@/lib/split-summary";
import { computeItemized, computeSplit, fillRemainder, SPLIT_TYPES, type SplitType } from "@/lib/splits";
import type { ExpenseFormState } from "./expense-actions";

type Member = { id: string; name: string };
// Someone in this expense left the group (H2, 2026-12-22): their stored payer and shares stay as they are.
export type LeftInExpense = { payer: string | null; who?: string; people: Member[]; shares: Record<string, number> };

const valueSuffix: Record<SplitType, string> = { equal: "", exact: "", percent: "%", shares: "share(s)", itemized: "" };
const MAX_RECEIPT_BYTES = 4 * 1024 * 1024;

// Shrink big photos in the browser so uploads stay small (phones produce 5–10 MB images).
async function shrinkImage(file: File): Promise<File> {
  if (!file.type.startsWith("image/") || file.type === "image/gif" || file.size < 1_000_000) return file;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.85));
    if (!blob || blob.size >= file.size) return file;
    return new File([blob], file.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" });
  } catch {
    return file;
  }
}

type Props = {
  // saveExpense bound to (groupId, expenseId) in the Server Component. Binding a server action
  // inside a client component made no-JS error responses hang, so it's bound on the server.
  action: (prev: ExpenseFormState, formData: FormData) => Promise<ExpenseFormState>;
  expenseId: string | null;
  members: Member[];
  currentUserId: string;
  defaults: ExpenseDefaults;
  // Offline saving (Brian, 2026-12-20): which group, and the expense's updated_at when this edit form was opened
  offline: { groupId: string; base: string | null };
  left?: LeftInExpense;
};

// "Edit" on an expense that couldn't be sent (T3 A, 2026-12-22) opens this form with #queued=<its id>: filled in with what
// was typed. In the hash, so the page kept for offline is found too.
const onHash = (fn: () => void) => { window.addEventListener("hashchange", fn); return () => window.removeEventListener("hashchange", fn); };
export function ExpenseForm(props: Props) {
  const id = useSyncExternalStore(onHash, () => /^#queued=(.+)$/.exec(window.location.hash)?.[1] ?? "", () => "");
  const { expenseId, defaults, members, offline } = props;
  const queued = useMemo(() => (id ? readQueue().find((x) => x.id === id && x.groupId === offline.groupId && x.expenseId === expenseId) : undefined), [id, expenseId, offline.groupId]);
  const filled = useMemo(() => (queued ? queuedDefaults(queued.entries, defaults, members.map((m) => m.id)) : defaults), [queued, defaults, members]);
  return <Form key={queued?.id ?? ""} {...props} defaults={filled} queued={queued} />;
}

function Form({
  action: saveAction,
  expenseId,
  members,
  currentUserId,
  defaults,
  offline,
  left,
  queued,
}: Props & { queued?: QueuedExpense }) {
  const router = useRouter();
  const ids = useMemo(() => members.map((m) => m.id), [members]);
  // The version this form was opened with. Kept from the first render: a refresh of the page behind it must not make an
  // older form look up to date (H9, 2026-12-22).
  const [base, setBase] = useState(queued?.base ?? offline.base);
  // A new expense's own id, so the same one sent twice (a lost answer, a second tap) is stored once (H5).
  const newId = useRef(queued && !expenseId ? queued.id : "");
  const [lastSent, setLastSent] = useState<{ formData: FormData; at: number } | null>(null); // for the two-version sheet
  const [kept, setKept] = useState(false);
  const [putOff, setPutOff] = useState<ExpenseVersion | null>(null);

  // With no connection the expense is kept on this phone and sent later (src/components/offline-bar.tsx); the group page
  // shows it as "⏳ will send". Checked first, exactly as the server will (M8): what can't be sent isn't kept.
  // Returns what's wrong, or nothing when it's kept.
  const keepHere = (formData: FormData, leaving = false): string | null => {
    const entries = [...formData.entries()].filter((e): e is [string, string] => typeof e[1] === "string" && e[0] !== "client_id" && e[0] !== "again" && !e[0].startsWith("$ACTION"));
    const fields = new Map(entries);
    const get = (k: string) => fields.get(k) ?? "";
    let amount = get("amount");
    if (left) {
      if (left.payer) return payerLeftMessage(left.who);
      if (!sameMoney(get, defaults, ids)) return moneyLockedMessage(left.who);
      const r = readDetails(get);
      if (!r.ok) return r.error;
      if (r.details.repeat !== "none" && r.details.repeat !== defaults.repeat) return cantRepeatMessage(left.who);
    } else {
      const r = readExpense(get, fields.keys(), ids);
      if (!r.ok) return r.error;
      amount = toDecimalString(r.expense.amount, r.expense.currency);
    }
    const receipt = formData.get("receipt");
    const ok = addToQueue({
      id: expenseId ? crypto.randomUUID() : newId.current,
      userId: currentUserId,
      groupId: offline.groupId,
      expenseId,
      base: get("base") || null,
      entries,
      summary: { description: get("description").trim(), amount, currency: get("currency") },
      photo: receipt instanceof File && receipt.size > 0,
    });
    if (!ok) return "This phone's storage is full or blocked, so this can't be kept. Leave this page open and try again with a connection.";
    if (leaving) return null; // the page is going away already
    setKept(true); // the button stays grey while the kept group page loads (up to a few seconds on a weak signal)
    // A full page load on purpose: with no connection the kept copy of the group page answers it (public/sw.js);
    // an in-app move would wait for the site.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.assign(`/groups/${offline.groupId}`);
    return null;
  };

  const { state, formAction: action, pending, run, setAnswer } = useSafeAction(saveAction, {
    // The connection dropped at the moment of saving (H8): the same as offline. It may have reached the site after all, so
    // a new expense goes with the same id, and an edit is compared with what is stored.
    onLost: (formData) => {
      const error = keepHere(formData);
      if (error) setAnswer({ state: { error } });
      return true;
    },
    onDone: () => { if (queued) removeFromQueue(queued.id); }, // the corrected one is saved: the one kept on the phone goes
  });
  const save = (formData: FormData) => {
    setLastSent({ formData, at: Date.now() });
    run(formData);
  };
  // Reloaded, closed or left while the save is still on its way (a dead connection never answers, so onLost never runs): keep
  // it on this phone too. If it did reach the site, the same id (or, for an edit, the same contents) is stored only once.
  useEffect(() => {
    if (!pending || !lastSent) return;
    const leaving = () => { keepHere(lastSent.formData, true); };
    window.addEventListener("pagehide", leaving);
    return () => window.removeEventListener("pagehide", leaving);
  });
  // Kept as onSubmit (the form's action stays the server action, so saving still works with no JavaScript).
  const submit = (ev: React.FormEvent<HTMLFormElement>) => {
    ev.preventDefault();
    if (kept) return;
    const formData = new FormData(ev.currentTarget);
    if (!expenseId) {
      if (newId.current) formData.set("again", "1"); // tried before: that one may have been stored after all (2026-12-23)
      newId.current ||= crypto.randomUUID();
      formData.set("client_id", newId.current);
    }
    if (!isOffline()) return save(formData);
    const error = keepHere(formData);
    if (error) setAnswer({ state: { error } });
  };
  // Back to this page with the browser's Back button after it was kept: a new expense, so a new id.
  useEffect(() => {
    const shown = (e: PageTransitionEvent) => {
      if (!e.persisted) return;
      newId.current = "";
      setKept(false);
    };
    window.addEventListener("pageshow", shown);
    return () => window.removeEventListener("pageshow", shown);
  }, []);

  const clash = state?.conflict && state.conflict !== putOff ? state.conflict : null;
  const pick = (mine: boolean) => {
    if (!clash || !lastSent) return;
    setPutOff(clash);
    if (!mine) return router.push(expenseId ? `/groups/${offline.groupId}/expenses/${expenseId}` : `/groups/${offline.groupId}`);
    const { formData } = lastSent;
    formData.set("base", clash.updated_at); // on top of the version that was shown; a third change is asked about again
    setBase(clash.updated_at);
    save(formData);
  };

  const [amountText, setAmountText] = useState(defaults.amount);
  const [currency, setCurrency] = useState(defaults.currency);
  const [paidBy, setPaidBy] = useState(defaults.paidBy);
  const [splitType, setSplitType] = useState<SplitType>(defaults.splitType);
  const [included, setIncluded] = useState(() => new Set(defaults.included));
  const [values, setValues] = useState<Record<string, string>>(defaults.values);
  const [date, setDate] = useState(defaults.date);
  const [items, setItems] = useState<ItemRow[]>(defaults.items);
  const [tax, setTax] = useState(defaults.tax);
  const [tip, setTip] = useState(defaults.tip);
  const [receiptNote, setReceiptNote] = useState("");
  const [category, setCategory] = useState(defaults.category);
  const [repeat, setRepeat] = useState(defaults.repeat);
  // "Today" in the summary of "More details". New expenses start on the server's today; the effect below swaps in the
  // viewer's own day.
  const [today, setToday] = useState(expenseId ? "" : defaults.date);
  // Second look point 2 (Brian, 2026-12-16): the optional fields are folded under "More details". It opens by itself when
  // editing an expense that uses them, and when the error after saving is about one of them.
  const foldedError = /\bdate|categor|notes|repeat|receipt/i.test(state?.error ?? "");
  const [moreOpen, setMoreOpen] = useState(
    () =>
      foldedError ||
      moreDetailsInUse(Boolean(expenseId), { category: defaults.category, notes: defaults.notes, repeat: defaults.repeat, hasReceipt: defaults.hasReceipt }),
  );
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- opens the section when a save error is about a field in it
    if (foldedError) setMoreOpen(true);
  }, [foldedError, state]);

  // New expenses default to today in the viewer's timezone, not the server's.
  useEffect(() => {
    const d = new Date();
    const local = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- needs the browser's timezone
    setToday(local);
    if (!expenseId && !queued) setDate(local); // one kept on the phone has its own date already (2026-12-23)
  }, [expenseId, queued]);

  const itemized = splitType === "itemized";
  const itemizedResult = itemized
    ? computeItemized(
        {
          items: items.map((i) => ({ name: i.name, price_cents: parseAmount(i.price, currency, true) ?? -1, user_ids: i.who })),
          tax_cents: parseAmount(tax || "0", currency, true) ?? -1,
          tip_cents: parseAmount(tip || "0", currency, true) ?? -1,
        },
        ids,
      )
    : null;
  const amount = itemized ? (itemizedResult?.ok ? itemizedResult.total : 0) : (parseAmount(amountText, currency) ?? 0);
  const preview = itemized ? itemizedResult! : computeSplit(splitType, amount, currency, ids, included, values);
  // Someone who left has a share: as long as the money isn't touched, the stored shares stay, so show those.
  const now = (k: string): string => {
    const [, i, who] = /^item_(\d+)_who_(.+)$/.exec(k) ?? [];
    if (who) return items[Number(i)]?.who.includes(who) ? "on" : "";
    const [, n, part] = /^item_(\d+)_(name|price)$/.exec(k) ?? [];
    if (part) return items[Number(n)]?.[part as "name" | "price"] ?? "";
    if (k.startsWith("include_")) return included.has(k.slice(8)) ? "on" : "";
    if (k.startsWith("value_")) return values[k.slice(6)] ?? "";
    return { currency, paid_by: paidBy, split_type: splitType, amount: amountText, tax, tip, item_count: String(items.length) }[k] ?? "";
  };
  const stored = left && sameMoney(now, defaults, ids) ? left.shares : null;
  const shareOf = (id: string) => (stored ? (stored[id] ?? 0) : preview.ok ? (preview.shares.find((s) => s.user_id === id)?.share_cents ?? 0) : null);
  const splitError = !stored && (amount > 0 || itemized) && !preview.ok ? preview.error : "";
  const result = splitSummary({
    type: splitType, amount, currency, me: currentUserId, error: splitError,
    shares: stored ? Object.entries(stored).map(([user_id, share_cents]) => ({ user_id, share_cents })) : preview.ok ? preview.shares : [],
    people: stored ? Object.values(stored).filter(Boolean).length : included.size,
  });

  const locked = left ? "opacity-60" : "";
  const fillEvenly = () => {
    if (splitType === "percent") {
      const base = Math.floor(10000 / ids.length);
      setValues(Object.fromEntries(ids.map((id, i) => [id, ((base + (i < 10000 - base * ids.length ? 1 : 0)) / 100).toString()])));
    } else if (splitType === "shares") {
      setValues(Object.fromEntries(ids.map((id) => [id, "1"])));
    }
  };
  // Brian 12-20: in "By %" and "Exact" the last person fills in by themselves (fillRemainder in lib/splits).
  const editedAt = useRef<Record<string, number>>({});
  const editTick = useRef(0);
  const onValue = (id: string, text: string) => {
    editedAt.current[id] = ++editTick.current;
    setValues(fillRemainder(splitType, { ...values, [id]: text }, ids, id, editedAt.current, amount, currency));
  };
  const setItem = (i: number, patch: Partial<ItemRow>) => setItems(items.map((row, k) => (k === i ? { ...row, ...patch } : row)));

  return (
    <form action={action} onSubmit={submit} className="space-y-4">
      {base && <input type="hidden" name="base" value={base} />}
      {left && (
        <p className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900" data-left-notice>
          <b>{leftNotice(Boolean(left.payer), left.who)[0]}</b> {leftNotice(Boolean(left.payer), left.who)[1]}
        </p>
      )}
      {/* Computers (P9): the split stands beside the amount, the bar with the button under both. */}
      <div className={`space-y-4 ${TWO.half} lg:grid-rows-[auto_1fr] lg:gap-y-4`}>
      <Card className="space-y-4">
        <div>
          <Label htmlFor="description">Description</Label>
          <Input id="description" name="description" defaultValue={defaults.description} placeholder="e.g. Groceries" maxLength={120} required />
        </div>
        {/* T2 A: locked when someone in it left. inert, not disabled: a disabled box isn't sent with the form, and the
            server compares the amount, payer and split with what is stored. */}
        <div className={`grid grid-cols-[1fr_auto] gap-3 ${locked}`} inert={Boolean(left)}>
          <div>
            <Label htmlFor="amount">Amount{itemized && " (from items)"}</Label>
            {itemized ? (
              <>
                <Input id="amount" value={amount ? toDecimalString(amount, currency) : ""} placeholder="0.00" readOnly className="bg-gray-50" />
                <input type="hidden" name="amount" value={amount ? toDecimalString(amount, currency) : ""} />
              </>
            ) : (
              <Input
                id="amount"
                name="amount"
                inputMode="decimal"
                placeholder="0.00"
                value={amountText}
                onChange={(e) => setAmountText(e.target.value)}
                required
              />
            )}
          </div>
          <div>
            <Label htmlFor="currency">Currency</Label>
            <Select id="currency" name="currency" value={currency} onChange={(e) => setCurrency(e.target.value)} className="w-28">
              {CURRENCIES.map((c) => (
                <option key={c.code} value={c.code}>{currencyLabel(c.code, "short")}</option>
              ))}
            </Select>
          </div>
        </div>
        <div className={locked} inert={Boolean(left)}>
          <Label htmlFor="paid_by">Paid by</Label>
          <Select id="paid_by" name="paid_by" value={paidBy} onChange={(e) => setPaidBy(e.target.value)}>
            {left?.payer && <option value={left.payer}>{left.who ?? "Former member"}</option>}
            {members.map((m) => (
              <option key={m.id} value={m.id}>{m.id === currentUserId ? `${m.name} (you)` : m.name}</option>
            ))}
          </Select>
        </div>
      </Card>

      <Card className="space-y-3 lg:col-start-2 lg:row-span-2 lg:row-start-1"><div className={`space-y-3 ${locked}`} inert={Boolean(left)}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold">Split</h2>
          {(splitType === "percent" || splitType === "shares") && (
            <button type="button" onClick={fillEvenly} className="tap-pad text-sm font-medium text-brand-600 hover:underline">
              Fill evenly
            </button>
          )}
        </div>
        <div role="radiogroup" aria-label="Split type" aria-describedby="split-hint" className="flex flex-wrap gap-0.5 rounded-lg bg-gray-100 p-1">
          {SPLIT_TYPES.map((t) => (
            <label
              key={t.value}
              className={`flex-auto cursor-pointer rounded-md px-1.5 py-2 text-center text-sm font-medium transition has-focus-visible:ring-2 has-focus-visible:ring-field-focus ${
                splitType === t.value ? "bg-surface text-brand-700 shadow-sm ring-1 ring-field" : "text-gray-600 hover:text-gray-900"
              }`}
            >
              <input
                type="radio"
                name="split_type"
                value={t.value}
                checked={splitType === t.value}
                onChange={() => {
                  editedAt.current = {};
                  setSplitType(t.value);
                }}
                className="sr-only"
              />
              {t.label}
            </label>
          ))}
        </div>
        {/* Second look point 3: one short line says what the picked split type does. */}
        <p id="split-hint" className="text-sm text-gray-500">{SPLIT_TYPES.find((t) => t.value === splitType)?.hint}</p>

        {itemized && (
          <div className="space-y-3">
            <input type="hidden" name="item_count" value={items.length} />
            {items.map((item, i) => (
              <div key={i} className="rounded-lg border border-gray-200 p-3">
                <div className="grid grid-cols-[1fr_7rem_auto] gap-2">
                  <Input name={`item_${i}_name`} placeholder={`Item ${i + 1}`} value={item.name} onChange={(e) => setItem(i, { name: e.target.value })} aria-label={`Item ${i + 1} name`} maxLength={80} />
                  <Input name={`item_${i}_price`} inputMode="decimal" placeholder="0.00" value={item.price} onChange={(e) => setItem(i, { price: e.target.value })} aria-label={`Item ${i + 1} price`} className="text-right" />
                  <button
                    type="button"
                    onClick={() => setItems(items.filter((_, k) => k !== i))}
                    className="tap-pad rounded-md px-2.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700 disabled:opacity-30"
                    aria-label={`Remove item ${i + 1}`}
                    disabled={items.length === 1}
                  >
                    ✕
                  </button>
                </div>
                <div className="mt-2 flex flex-wrap gap-2">
                  {members.map((m) => {
                    const on = item.who.includes(m.id);
                    return (
                      <label key={m.id} className={`tap-pad cursor-pointer rounded-full border px-3 py-1.5 text-sm font-medium transition has-focus-visible:ring-2 has-focus-visible:ring-field-focus ${on ? "border-brand-500 bg-brand-50 text-brand-700" : "border-gray-200 text-gray-500"}`}>
                        <input
                          type="checkbox"
                          name={`item_${i}_who_${m.id}`}
                          checked={on}
                          onChange={(e) => setItem(i, { who: e.target.checked ? [...item.who, m.id] : item.who.filter((x) => x !== m.id) })}
                          className="sr-only"
                        />
                        {m.id === currentUserId ? "You" : m.name}
                      </label>
                    );
                  })}
                </div>
              </div>
            ))}
            <button
              type="button"
              onClick={() => setItems([...items, { name: "", price: "", who: ids }])}
              className="text-sm font-semibold text-brand-600 hover:underline"
              disabled={items.length >= 50}
            >
              + Add item
            </button>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label htmlFor="tax">Tax</Label>
                <Input id="tax" name="tax" inputMode="decimal" placeholder="0.00" value={tax} onChange={(e) => setTax(e.target.value)} />
              </div>
              <div>
                <Label htmlFor="tip">Tip</Label>
                <Input id="tip" name="tip" inputMode="decimal" placeholder="0.00" value={tip} onChange={(e) => setTip(e.target.value)} />
              </div>
            </div>
            <p className="text-xs text-gray-500">Each item is split among the people who had it. Tax and tip are shared in proportion to what each person ordered.</p>
          </div>
        )}

        {/* ST-09: reads the split error below the list (e.g. "Percentages add up to 90%, not 100%.") once typing pauses.
            It sits before the list, not after it: the Card is space-y, and a new last child would add a gap under the list. */}
        <Announce text={splitError} delay={1000} />
        <ul className="divide-y divide-gray-100">
          {members.map((m) => {
            const share = shareOf(m.id);
            return (
              // V2-1 (ST-02, Brian's pick B, 2026-12-09): on phones a row with an amount box puts the name on its own line
              // and the box, unit and share under it (the box used to take the whole row: names showed one letter per line).
              // From sm up it is one row and the box is really 6rem (w-24 lost to the field's w-full before).
              <li key={m.id} className={`flex items-center gap-3 py-2.5 ${splitType !== "equal" && !itemized ? "max-sm:flex-wrap max-sm:gap-y-2" : ""}`}>
                {splitType === "equal" ? (
                  <input
                    type="checkbox"
                    name={`include_${m.id}`}
                    id={`include_${m.id}`}
                    checked={included.has(m.id)}
                    onChange={(e) => {
                      const next = new Set(included);
                      if (e.target.checked) next.add(m.id);
                      else next.delete(m.id);
                      setIncluded(next);
                    }}
                    className="h-5 w-5 accent-brand-500"
                  />
                ) : null}
                <Avatar name={m.name} id={m.id} />
                <label htmlFor={splitType === "equal" ? `include_${m.id}` : `value_${m.id}`} className={`min-w-0 flex-1 break-words leading-snug ${splitType !== "equal" && !itemized ? "max-sm:basis-[calc(100%-2.75rem)]" : ""}`}>
                  {m.name}
                  {m.id === currentUserId && <span className="whitespace-nowrap text-gray-400"> (you)</span>}
                </label>
                {splitType !== "equal" && !itemized && (
                  <span className="flex items-center gap-1.5 max-sm:ml-11 max-sm:flex-1">
                    {/* ST-28: the unit (%, share(s) or the currency) is read with the field. */}
                    <Input
                      id={`value_${m.id}`}
                      aria-describedby={`unit_${m.id}`}
                      name={`value_${m.id}`}
                      inputMode="decimal"
                      placeholder="0"
                      value={values[m.id] ?? ""}
                      onChange={(e) => onValue(m.id, e.target.value)}
                      className="py-1.5 text-right sm:w-24!"
                    />
                    <span id={`unit_${m.id}`} className="w-14 text-xs text-gray-500 max-sm:w-auto">{splitType === "exact" ? shownCode(currency) : valueSuffix[splitType]}</span>
                  </span>
                )}
                <span className={`w-20 shrink-0 text-right text-sm tabular-nums ${share ? "text-gray-800" : "text-gray-400"}`}>
                  {formatMoney(share ?? 0, currency)}
                </span>
              </li>
            );
          })}
          {left?.people.map((p) => (
            <li key={p.id} className="flex items-center gap-3 py-2.5">
              {splitType === "equal" && <input type="checkbox" checked={Boolean(left.shares[p.id])} readOnly aria-label={p.name} className="h-5 w-5 accent-brand-500" />}
              <Avatar name={p.name} id={p.id} />
              <span className="min-w-0 flex-1 break-words leading-snug">{p.name} (left)</span>
              <span className="w-20 shrink-0 text-right text-sm tabular-nums text-gray-800">{formatMoney(left.shares[p.id] ?? 0, currency)}</span>
            </li>
          ))}
        </ul>
        {splitError && <p className="text-sm text-owe">{splitError}</p>}
      </div></Card>

      {/* Second look point 2: Category, Date, Repeat, Notes and Receipt fold into one section, so the usual expense is
          Description, Amount, Paid by, Split and the button. Closed, its fields still go with the form. */}
      <FoldCard
        title="More details"
        sub={<>
          {dayLabel(date, today)} · {categoryOf(category).label}
          {repeat !== "none" && <> · {REPEAT_OPTIONS.find((o) => o.value === repeat)?.label}</>}
        </>}
        open={moreOpen}
        onOpen={setMoreOpen}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <Label htmlFor="category">Category</Label>
            <Select id="category" name="category" value={category} onChange={(e) => setCategory(e.target.value)}>
              {CATEGORIES.map((c) => (
                <option key={c.value} value={c.value}>{c.icon} {c.label}</option>
              ))}
            </Select>
          </div>
          <div>
            {/* Not "required": a required field inside a closed section can't be shown, and the browser would block the
                save without saying why. The server answers "Choose a date." instead, and the section opens. */}
            <Label htmlFor="expense_date">Date</Label>
            <Input id="expense_date" name="expense_date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </div>
          <div>
            <Label htmlFor="repeat_interval">Repeat</Label>
            <Select id="repeat_interval" name="repeat_interval" value={repeat} onChange={(e) => setRepeat(e.target.value)}>
              {REPEAT_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </Select>
          </div>
        </div>
        <div>
          <Label htmlFor="notes">Notes (optional)</Label>
          <Textarea id="notes" name="notes" defaultValue={defaults.notes} rows={2} maxLength={1000} />
        </div>
        <div>
          <Label htmlFor="receipt">Receipt photo or PDF (optional)</Label>
          <input
            id="receipt"
            name="receipt"
            type="file"
            accept="image/jpeg,image/png,image/webp,image/gif,application/pdf"
            className="block w-full text-sm text-gray-600 file:mr-3 file:rounded-lg file:border-0 file:bg-brand-50 file:px-3 file:py-2 file:text-sm file:font-semibold file:text-brand-700 hover:file:bg-brand-100"
            onChange={async (e) => {
              const input = e.currentTarget;
              const file = input.files?.[0];
              if (!file) return setReceiptNote("");
              const small = await shrinkImage(file);
              if (small !== file) {
                const dt = new DataTransfer();
                dt.items.add(small);
                input.files = dt.files;
              }
              setReceiptNote(
                small.size > MAX_RECEIPT_BYTES
                  ? "That file is over 4 MB. Please choose a smaller one."
                  : `${small.name} · ${(small.size / 1024).toFixed(0)} KB${small !== file ? " (resized)" : ""}`,
              );
            }}
          />
          <Announce text={receiptNote} />
          {receiptNote && <p className="mt-1 text-xs text-gray-500">{receiptNote}</p>}
          {defaults.hasReceipt && (
            <label className="mt-2 flex items-center gap-2 text-sm text-gray-600">
              <input type="checkbox" name="remove_receipt" className="h-4 w-4 accent-brand-500" />
              Remove the current receipt
            </label>
          )}
        </div>
      </FoldCard>
      </div>

      {clash && lastSent && (
        <TwoVersions
          offline={false}
          mine={{
            description: String(lastSent.formData.get("description") ?? "").trim(),
            amount: String(lastSent.formData.get("amount") ?? ""),
            currency: String(lastSent.formData.get("currency") ?? currency),
            at: lastSent.at,
          }}
          theirs={clash}
          onPick={pick}
          onLater={() => setPutOff(clash)}
        />
      )}
      {/* What it comes to and the button, always in sight (P5, 2026-12-24). An error after saving stands here too, so it is
          seen wherever the page was scrolled to. */}
      <SaveBar>
        <FormMessage state={state} />
        <div className="flex items-center justify-between gap-3">
          <p className="min-w-0 text-xs leading-snug text-gray-500 sm:text-sm">
            <span className="block break-words text-base font-semibold text-[var(--app-text)] tabular-nums">{result.main}</span>
            <span className={result.wrong ? "text-owe" : ""}>{result.sub}</span>
          </p>
          <Button type="submit" disabled={pending || kept || Boolean(left?.payer)} className="min-h-12 min-w-[10rem] shrink-0 text-base sm:min-w-56">
            {pending || kept ? "Saving…" : expenseId ? "Save changes" : "Add expense"}
          </Button>
        </div>
      </SaveBar>
    </form>
  );
}
