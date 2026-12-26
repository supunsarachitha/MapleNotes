import { Check, Paperclip, Plus, X } from "lucide-react";
import { useId, useRef, useState } from "react";
import {
  amountToPay,
  forecast,
  markPaid,
  parseAmount,
  payPart,
  progressOf,
  amountText,
  type Budget,
  type BudgetLine,
} from "../lib/budgets";
import { addDays, dayNumber } from "../lib/dayKeys";
import type { Attachment } from "../lib/types";
import { BottomSheet } from "./BottomSheet";
import { Button, Spinner, cn } from "./ui";
import { fieldClass, chipClass, AmountField, ForecastEffect, PaidProgress, type CostMode, categoryNames } from "./BudgetSheetParts";

/** The project after the sheet's change, with `amount` in hundredths. */
function applyCost(budget: Budget, mode: CostMode, line: BudgetLine): Budget {
  if (mode.pay !== undefined) return markPaid(budget, mode.pay, line);
  if (mode.part !== undefined) return payPart(budget, mode.part, line);
  const list = [...budget[mode.kind]];
  if (mode.edit !== undefined) {
    // An edit keeps the cost's links: an expected cost's id, or the cost a payment was made towards.
    const { id, towards }: Partial<BudgetLine> = list[mode.edit] ?? {};
    list[mode.edit] = { ...line, ...(id ? { id } : {}), ...(towards ? { towards } : {}) };
  } else list.push(line);
  return { ...budget, [mode.kind]: list };
}

/**
 * Adding or editing a cost, or marking an expected one paid with what it really cost. The amount comes first (with the
 * number pad), and the forecast's change shows live under it. A receipt or quote photo is uploaded as soon as it is
 * picked; `onDiscard` gets uploads the save did not keep, so they can be deleted.
 */
export function CostSheet({
  budget,
  mode,
  today,
  money,
  symbol,
  onClose,
  onSave,
  onUpload,
  onDiscard,
}: {
  budget: Budget;
  mode: CostMode;
  today: string;
  money: (n: number) => string;
  symbol: string;
  onClose: () => void;
  onSave: (next: Budget, dropped: string[]) => void;
  onUpload: (file: File) => Promise<Attachment>;
  onDiscard: (ids: string[]) => void;
}) {
  // Paying part of an expected cost starts a fresh payment: no amount, details or photo, today's date.
  const part = mode.part !== undefined ? budget.expected[mode.part] : undefined;
  const original = mode.pay !== undefined ? budget.expected[mode.pay] : mode.edit !== undefined ? budget[mode.kind][mode.edit] : undefined;
  const progress = part ? progressOf(budget, part) : original && mode.pay !== undefined ? progressOf(budget, original) : undefined;
  const spent = mode.kind === "spent" || mode.pay !== undefined || part !== undefined;
  const names = categoryNames(budget);
  const startAmount = original ? (mode.pay !== undefined ? amountToPay(budget, original) : original.amount) : 0;
  const [amount, setAmount] = useState(startAmount > 0 ? amountText(startAmount) : "");
  const [title, setTitle] = useState(original?.title ?? "");
  const [details, setDetails] = useState(original?.details ?? "");
  const [category, setCategory] = useState(original?.category ?? part?.category ?? names[0] ?? "");
  const [newCategory, setNewCategory] = useState(names.length === 0);
  const [date, setDate] = useState(original && mode.pay === undefined ? original.date : spent ? today : addDays(today, 14));
  const [receipt, setReceipt] = useState(original?.receipt);
  const [uploading, setUploading] = useState(false);
  const [tried, setTried] = useState(false);
  const uploaded = useRef<string[]>([]);
  const file = useRef<HTMLInputElement>(null);
  const ids = { amount: useId(), title: useId(), details: useId(), category: useId(), date: useId(), error: useId() };

  const value = parseAmount(amount);
  const valid = value !== null && value > 0;
  const cleanCategory = category.trim() || "Other";
  const line: BudgetLine = {
    date: dayNumber(date) === null ? today : date,
    category: cleanCategory,
    amount: valid ? value : 0,
    title: mode.pay !== undefined ? original!.title : title.trim() || cleanCategory,
    details: details.replace(/\s+$/, ""),
    ...(receipt ? { receipt } : {}),
  };
  const before = forecast(budget, today);
  const next = applyCost(budget, mode, line);
  const after = forecast(next, today);
  const heading = part
    ? "Pay part"
    : mode.pay !== undefined
      ? "Mark as paid"
      : mode.edit !== undefined
        ? spent
          ? "Edit payment"
          : "Edit expected cost"
        : spent
          ? "Add what you spent"
          : "Add an expected cost";
  // After this payment, how much of the cost is still left (or how far over its estimate it goes).
  const partAfter = part && valid ? progressOf(next, next.expected[mode.part!]!) : undefined;

  function close(saved: boolean) {
    const keep = saved ? receipt : original?.receipt;
    onDiscard(uploaded.current.filter((id) => id !== keep));
    onClose();
  }

  function save() {
    setTried(true);
    if (!valid || uploading) return;
    const dropped = original?.receipt && original.receipt !== receipt ? [original.receipt] : [];
    onSave(next, dropped);
    close(true);
  }

  async function pick(chosen: File | undefined) {
    if (!chosen) return;
    setUploading(true);
    try {
      const added = await onUpload(chosen);
      uploaded.current.push(added.id);
      setReceipt(added.id);
    } catch {
      // onUpload tells the user; the cost keeps the photo it had.
    } finally {
      setUploading(false);
      if (file.current) file.current.value = "";
    }
  }

  return (
    <BottomSheet
      open
      onOpenChange={(open) => !open && close(false)}
      title={heading}
      footer={
        <>
          <Button variant="ghost" className="h-11 flex-1" onClick={() => close(false)}>
            Cancel
          </Button>
          <Button className="h-11 flex-1" onClick={save} disabled={uploading}>
            {mode.pay !== undefined ? "Mark paid" : part ? "Save payment" : "Save"}
          </Button>
        </>
      }
    >
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          save();
        }}
        className="flex flex-col gap-4 pt-1"
      >
        {mode.pay !== undefined && original && (
          <p className="text-sm text-stone-600 dark:text-stone-300">
            {progress && progress.paid > 0
              ? `${original.title} was expected to cost ${money(original.amount)}, and ${money(progress.paid)} of it is paid. Enter what you paid for the rest; this closes it.`
              : `${original.title} was expected to cost ${money(original.amount)}. Enter what you actually paid.`}
          </p>
        )}
        {part && progress && (
          <div className="rounded-xl border border-stone-200 px-3 py-2.5 dark:border-stone-700">
            <p className="text-sm">
              Paying part of <span className="font-semibold">{part.title || part.category}</span>. The rest stays expected.
            </p>
            {progress.paid > 0 && <PaidProgress progress={progress} money={money} className="mt-1.5" />}
            {progress.paid === 0 && <p className="text-sm tabular-nums text-stone-600 dark:text-stone-300">Expected to cost {money(progress.estimate)}.</p>}
          </div>
        )}
        <div>
          <label htmlFor={ids.amount} className="text-sm font-medium">
            {spent ? "How much?" : "About how much?"}
          </label>
          <AmountField id={ids.amount} symbol={symbol} value={amount} onChange={setAmount} autoFocus={mode.edit === undefined} describedBy={tried && !valid ? ids.error : undefined} />
          {tried && !valid && (
            <p id={ids.error} role="alert" className="mt-1 text-sm text-red-700 dark:text-red-400">
              Enter the amount, e.g. 12,500.
            </p>
          )}
          <div className="mt-2">
            {valid ? (
              <ForecastEffect before={before} after={after} money={money}>
                {partAfter && (
                  <span className="mt-1 block text-[13px] tabular-nums opacity-90">
                    {partAfter.over > 0 ? (
                      <>
                        That's <span className="font-semibold">{money(partAfter.over)} over</span> its estimate of {money(partAfter.estimate)}.
                      </>
                    ) : (
                      <>
                        <span className="font-semibold">{money(partAfter.left)}</span> of {money(partAfter.estimate)} left after this.
                      </>
                    )}
                  </span>
                )}
                {spent && !part && mode.pay === undefined && mode.edit === undefined && before.method === "plan" && budget.expected.length > 0 && (
                  <span className="mt-1 block text-[13px] opacity-90">
                    If this was for one of your expected costs, use <span className="font-semibold">Paid</span> or <span className="font-semibold">Pay part</span> on
                    it instead, so it isn't counted twice.
                  </span>
                )}
              </ForecastEffect>
            ) : (
              <p className="rounded-xl bg-stone-100 px-3 py-2.5 text-sm dark:bg-stone-800">
                Forecast now: <span className="font-semibold tabular-nums">{money(before.total)}</span> of {money(budget.budget)}.
              </p>
            )}
          </div>
        </div>
        {mode.pay === undefined && !part && (
          <div>
            <label htmlFor={ids.title} className="text-sm font-medium">
              What for?
            </label>
            <input
              id={ids.title}
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder={spent ? "e.g. Floor tiles" : "e.g. Countertop"}
              enterKeyHint="next"
              maxLength={200}
              autoComplete="off"
              className={cn(fieldClass, "mt-1")}
            />
          </div>
        )}
        <div>
          <label htmlFor={ids.details} className="text-sm font-medium">
            Details <span className="font-normal text-stone-500 dark:text-stone-400">(optional)</span>
          </label>
          <textarea
            id={ids.details}
            value={details}
            onChange={(event) => setDetails(event.target.value)}
            rows={3}
            placeholder={spent ? "Shop, what exactly you got, warranty, who you paid…" : "Quote, who it's from, what's included, phone number…"}
            className="mt-1 block min-h-24 w-full resize-y rounded-xl border border-stone-300 bg-white px-3 py-2 text-base outline-none [field-sizing:content] focus:border-maple-500 dark:border-stone-700 dark:bg-stone-900"
          />
        </div>
        {/* A part payment is always in its cost's category. */}
        <fieldset hidden={part !== undefined}>
          <legend className="text-sm font-medium">Category</legend>
          {names.length > 0 && (
            <div className="-mx-4 mt-1 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none]">
              {names.map((name) => (
                <button
                  key={name}
                  type="button"
                  aria-pressed={!newCategory && category === name}
                  onClick={() => {
                    setNewCategory(false);
                    setCategory(name);
                  }}
                  className={chipClass(!newCategory && category === name)}
                >
                  {name}
                </button>
              ))}
              <button
                type="button"
                aria-pressed={newCategory}
                onClick={() => {
                  setNewCategory(true);
                  setCategory("");
                }}
                className={chipClass(newCategory)}
              >
                <Plus className="size-4" aria-hidden="true" /> New
              </button>
            </div>
          )}
          {newCategory && (
            <input
              aria-label="New category"
              value={category}
              onChange={(event) => setCategory(event.target.value)}
              placeholder="e.g. Materials"
              maxLength={60}
              autoComplete="off"
              className={cn(fieldClass, "mt-2")}
            />
          )}
        </fieldset>
        <div className="grid grid-cols-2 gap-3">
          <div className="min-w-0">
            <label htmlFor={ids.date} className="text-sm font-medium">
              {spent ? "Date" : "When?"}
            </label>
            <input id={ids.date} type="date" value={date} onChange={(event) => setDate(event.target.value)} className={cn(fieldClass, "mt-1 px-2")} />
          </div>
          <div className="min-w-0">
            <span className="text-sm font-medium">{spent ? "Receipt" : "Quote photo"}</span>
            <input ref={file} type="file" accept="image/*,application/pdf" className="hidden" aria-hidden="true" tabIndex={-1} onChange={(event) => void pick(event.target.files?.[0])} />
            {receipt ? (
              <div className="mt-1 flex h-11 items-center gap-1 rounded-xl border border-emerald-600/40 bg-emerald-50 pl-3 text-sm font-medium text-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-300">
                <Check className="size-4 shrink-0" aria-hidden="true" />
                <span className="min-w-0 flex-1 truncate">Added</span>
                <button
                  type="button"
                  aria-label={spent ? "Remove the receipt" : "Remove the quote photo"}
                  onClick={() => setReceipt(undefined)}
                  className="flex size-11 shrink-0 items-center justify-center rounded-xl hover:bg-emerald-100 dark:hover:bg-emerald-500/15"
                >
                  <X className="size-4" aria-hidden="true" />
                </button>
              </div>
            ) : (
              <Button variant="secondary" className="mt-1 h-11 w-full rounded-xl" disabled={uploading} onClick={() => file.current?.click()}>
                {uploading ? <Spinner className="size-4" /> : <Paperclip className="size-4" aria-hidden="true" />}
                {uploading ? "Uploading…" : "Add photo"}
              </Button>
            )}
          </div>
        </div>
      </form>
    </BottomSheet>
  );
}
