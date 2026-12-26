import { CalendarClock, TrendingUp } from "lucide-react";
import { BottomSheet } from "./BottomSheet";
import { Button, cn } from "./ui";

/** How the forecast is worked out: a plan when costs are expected, the spending pace otherwise. */
export function MethodSheet({ onClose }: { onClose: () => void }) {
  const row = "flex gap-3 py-3";
  return (
    <BottomSheet
      open
      onOpenChange={(open) => !open && onClose()}
      title="How the forecast works"
      footer={
        <Button className="h-11 flex-1" onClick={onClose}>
          Got it
        </Button>
      }
    >
      <div className={cn(row, "border-b border-stone-200 dark:border-stone-800")}>
        <CalendarClock className="mt-0.5 size-5 shrink-0 text-maple-700 dark:text-maple-400" aria-hidden="true" />
        <p className="text-sm">
          <span className="font-semibold">Your plan</span>: what you've spent plus the costs you've said are still coming. Best for renovations, trips and
          events. It also adds an <span className="font-semibold">allowance for surprises</span>: a percentage of what's still expected that you choose for
          each project (you can turn it off), since real costs usually come in higher than quotes.
        </p>
      </div>
      <div className={row}>
        <TrendingUp className="mt-0.5 size-5 shrink-0 text-maple-700 dark:text-maple-400" aria-hidden="true" />
        <p className="text-sm">
          <span className="font-semibold">Your spending pace</span>: when nothing is listed as expected, the daily average so far is carried on to the end
          date. Best for monthly budgets like groceries.
        </p>
      </div>
    </BottomSheet>
  );
}
