import { CircleCheckBig, HandCoins, Paperclip } from "lucide-react";
import type { BudgetLine, Progress } from "../lib/budgets";
import { useAttachmentSrc } from "../lib/mediaWorker";
import type { Attachment } from "../lib/types";
import { BottomSheet } from "./BottomSheet";
import { Button, cn } from "./ui";
import { weekdayText, PaidProgress } from "./BudgetSheetParts";

function ReceiptPreview({ attachment, label, onOpen }: { attachment: Attachment; label: string; onOpen: () => void }) {
  const src = useAttachmentSrc(attachment);
  return (
    <button
      type="button"
      onClick={onOpen}
      className="mt-4 flex w-full items-center gap-3 rounded-xl border border-stone-200 p-2 text-left hover:bg-stone-50 dark:border-stone-700 dark:hover:bg-stone-800"
    >
      {attachment.isImage && src ? (
        <img src={src} alt="" className="size-14 shrink-0 rounded-lg object-cover" />
      ) : (
        <span className="flex size-14 shrink-0 items-center justify-center rounded-lg bg-stone-100 dark:bg-stone-800">
          <Paperclip className="size-5" aria-hidden="true" />
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold">{label}</span>
        <span className="block text-sm text-stone-500 dark:text-stone-400">Tap to open</span>
      </span>
    </button>
  );
}

/** One cost in full: amount, state, category, day, details and its photo, with Delete, Edit and (if expected) Paid. */
export function ViewCostSheet({
  line,
  kind,
  today,
  money,
  attachment,
  onClose,
  onDelete,
  onEdit,
  onPay,
  onOpenReceipt,
  readOnly,
  progress,
  towards,
  onPayPart,
  onDone,
  onOpenPayment,
}: {
  line: BudgetLine;
  kind: "spent" | "expected";
  today: string;
  money: (n: number) => string;
  attachment?: Attachment;
  onClose: () => void;
  onDelete: () => void;
  onEdit: () => void;
  onPay: () => void;
  onOpenReceipt: () => void;
  readOnly?: boolean;
  /** Expected costs: what's been paid towards it so far. */
  progress?: Progress;
  /** Payments: the title of the expected cost it was made towards. */
  towards?: string;
  onPayPart?: () => void;
  onDone?: () => void;
  /** Opens one of the payments towards this cost, by its place in `budget.spent`. */
  onOpenPayment?: (index: number) => void;
}) {
  const late = kind === "expected" && line.date < today && (!progress || progress.left > 0);
  const paidSome = kind === "expected" && progress && progress.paid > 0 ? progress : undefined;
  const tag = "inline-flex items-center rounded-full px-2.5 py-1 text-xs font-medium";
  return (
    <BottomSheet
      open
      onOpenChange={(open) => !open && onClose()}
      title={line.title || line.category}
      footer={
        readOnly ? undefined : (
          <>
            <Button variant="ghost" className="h-11 flex-1 text-red-700 dark:text-red-400" onClick={onDelete}>
              Delete
            </Button>
            <Button variant={kind === "expected" ? "secondary" : "primary"} className="h-11 flex-1" onClick={onEdit}>
              Edit
            </Button>
            {kind === "expected" && (
              <Button className="h-11 flex-1" onClick={onPay}>
                Paid
              </Button>
            )}
          </>
        )
      }
    >
      <p className="text-3xl font-bold tabular-nums tracking-tight">{money(line.amount)}</p>
      <div className="mb-4 mt-2 flex flex-wrap gap-1.5">
        <span
          className={cn(
            tag,
            kind === "spent"
              ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300"
              : "bg-amber-100 text-amber-900 dark:bg-amber-500/15 dark:text-amber-300",
          )}
        >
          {kind === "spent" ? "Paid" : late ? "Expected · past due" : "Expected"}
        </span>
        <span className={cn(tag, "bg-stone-100 dark:bg-stone-800")}>{line.category}</span>
        <span className={cn(tag, "bg-stone-100 dark:bg-stone-800")}>{weekdayText(line.date)}</span>
        {towards && <span className={cn(tag, "bg-maple-50 text-maple-700 dark:bg-maple-600/15 dark:text-maple-400")}>Towards {towards}</span>}
      </div>
      {paidSome && <PaidProgress progress={paidSome} money={money} className="mb-4" />}
      {kind === "expected" && !readOnly && (onPayPart || (paidSome && onDone)) && (
        <div className="mb-4 flex gap-2">
          {onPayPart && (
            <Button variant="secondary" className="h-11 flex-1" onClick={onPayPart}>
              <HandCoins className="size-4" aria-hidden="true" /> Pay part
            </Button>
          )}
          {paidSome && onDone && (
            <Button variant="secondary" className="h-11 flex-1" onClick={onDone}>
              <CircleCheckBig className="size-4" aria-hidden="true" /> Done
            </Button>
          )}
        </div>
      )}
      {paidSome && (
        <>
          <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-stone-500 dark:text-stone-400">Payments towards it</h3>
          <ul aria-label="Payments towards it" className="mb-4 divide-y divide-stone-100 rounded-xl border border-stone-200 dark:divide-stone-800 dark:border-stone-700">
            {paidSome.payments.map(({ line: payment, index }) => (
              <li key={index}>
                <button
                  type="button"
                  onClick={() => onOpenPayment?.(index)}
                  className="flex min-h-11 w-full items-center gap-3 px-3 py-2 text-left text-sm hover:bg-stone-50 dark:hover:bg-stone-800/60"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block whitespace-nowrap">{weekdayText(payment.date)}</span>
                    {payment.details && <span className="block truncate text-stone-500 dark:text-stone-400">{payment.details.split("\n")[0]}</span>}
                  </span>
                  <span className="shrink-0 font-semibold tabular-nums">{money(payment.amount)}</span>
                </button>
              </li>
            ))}
          </ul>
          {!readOnly && onDone && (
            <p className="-mt-2 mb-4 text-[13px] text-stone-500 dark:text-stone-400">
              Tap <span className="font-semibold">Done</span> if nothing more will be paid: what's left drops out of the forecast, and the payments stay.
            </p>
          )}
        </>
      )}
      {line.details ? (
        <>
          <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-stone-500 dark:text-stone-400">Details</h3>
          <p className="whitespace-pre-wrap break-words text-base">{line.details}</p>
        </>
      ) : (
        <p className="text-sm text-stone-500 dark:text-stone-400">No details.{readOnly ? "" : " Tap Edit to add some."}</p>
      )}
      {line.receipt &&
        (attachment ? (
          <ReceiptPreview attachment={attachment} label={kind === "spent" ? "Receipt" : "Quote"} onOpen={onOpenReceipt} />
        ) : (
          <p className="mt-4 text-sm text-stone-500 dark:text-stone-400">The photo could not be found.</p>
        ))}
    </BottomSheet>
  );
}
