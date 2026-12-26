import type { ReactNode } from "react";
import type { Budget, Forecast, Progress } from "../lib/budgets";
import { dateOf, shortDayFormat } from "../lib/dayKeys";
import { cn } from "./ui";

const longDay = new Intl.DateTimeFormat("en", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
/** A calendar day (yyyy-MM-dd) as "Dec 2". */
export const dayText = (key: string) => shortDayFormat.format(dateOf(key));
/** A calendar day as "Mon, Dec 2". */
export const weekdayText = (key: string) => longDay.format(dateOf(key));

export const fieldClass =
  "h-11 w-full min-w-0 rounded-xl border border-stone-300 bg-white px-3 text-base outline-none focus:border-maple-500 dark:border-stone-700 dark:bg-stone-900";

export const chipClass = (selected: boolean) =>
  cn(
    "inline-flex min-h-11 shrink-0 items-center justify-center gap-1 whitespace-nowrap rounded-full border px-4 text-base transition-colors focus-visible:outline-2 focus-visible:outline-maple-500",
    selected
      ? "border-maple-600 bg-maple-50 font-medium text-maple-700 dark:border-maple-500 dark:bg-maple-600/15 dark:text-maple-400"
      : "border-stone-300 bg-white text-stone-700 hover:bg-stone-50 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-200 dark:hover:bg-stone-800",
  );

/** An amount field: the currency symbol, then a large number typed with the phone's number pad. */
export function AmountField({
  id,
  symbol,
  value,
  onChange,
  autoFocus,
  describedBy,
}: {
  id: string;
  symbol: string;
  value: string;
  onChange: (value: string) => void;
  autoFocus?: boolean;
  describedBy?: string;
}) {
  return (
    <div className="mt-1 flex items-center rounded-xl border border-stone-300 bg-white focus-within:border-maple-500 dark:border-stone-700 dark:bg-stone-900">
      <span className="pl-3 font-semibold text-stone-500 dark:text-stone-400" aria-hidden="true">
        {symbol}
      </span>
      <input
        id={id}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        inputMode="decimal"
        enterKeyHint="done"
        placeholder="0"
        autoComplete="off"
        autoFocus={autoFocus}
        aria-describedby={describedBy}
        className="h-12 min-w-0 flex-1 rounded-xl bg-transparent px-2 text-xl font-semibold tabular-nums outline-none"
      />
    </div>
  );
}

/** What a change does to the forecast, in one sentence: "Forecast goes up Rs 5,000 to Rs 455,100, Rs 5,100 over budget." */
export function ForecastEffect({ before, after, money, children }: { before: Forecast; after: Forecast; money: (n: number) => string; children?: ReactNode }) {
  const change = after.total - before.total;
  const over = after.difference > 0;
  return (
    <div
      aria-live="polite"
      className={cn(
        "rounded-xl px-3 py-2.5 text-sm",
        over ? "bg-red-50 text-red-900 dark:bg-red-500/10 dark:text-red-200" : "bg-emerald-50 text-emerald-900 dark:bg-emerald-500/10 dark:text-emerald-200",
      )}
    >
      Forecast {change > 0 ? `goes up ${money(change)} to` : change < 0 ? `goes down ${money(-change)} to` : "stays at"}{" "}
      <span className="font-semibold tabular-nums">{money(after.total)}</span>,{" "}
      {over ? <span className="font-semibold">{money(after.difference)} over</span> : `${money(-after.difference)} under`} budget.
      {children}
    </div>
  );
}

/**
 * How far an expected cost has been paid, in words and a small bar: "Rs 300 of Rs 1,000 paid · Rs 700 left", or
 * "Rs 100 over" in red once the payments pass the estimate.
 */
export function PaidProgress({ progress, money, className }: { progress: Progress; money: (n: number) => string; className?: string }) {
  const { estimate, paid, left, over } = progress;
  const width = `${Math.min(100, estimate > 0 ? (paid / estimate) * 100 : 100)}%`;
  return (
    <span className={cn("block", className)}>
      <span className="block text-sm tabular-nums text-stone-600 dark:text-stone-300">
        <span className="whitespace-nowrap">
          {money(paid)} of {money(estimate)} paid
        </span>
        {" · "}
        {over > 0 ? (
          <span className="whitespace-nowrap font-semibold text-red-700 dark:text-red-400">{money(over)} over</span>
        ) : (
          <span className="whitespace-nowrap">{money(left)} left</span>
        )}
      </span>
      <span className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-stone-200 dark:bg-stone-800" aria-hidden="true">
        <span className={cn("block h-full rounded-full", over > 0 ? "bg-red-600 dark:bg-red-500" : "bg-emerald-600 dark:bg-emerald-500")} style={{ width }} />
      </span>
    </span>
  );
}

/** Which form the cost sheet shows: a new cost, a change to one, paying an expected one, or paying part of one. */
export type CostMode = { kind: "spent" | "expected"; edit?: number; pay?: number; part?: number };

/** The names of a project's categories: its shares first, then any other used by a cost. */
export function categoryNames(budget: Budget): string[] {
  const names = budget.categories.map((c) => c.name);
  for (const cost of [...budget.spent, ...budget.expected]) if (!names.includes(cost.category)) names.push(cost.category);
  return names;
}
