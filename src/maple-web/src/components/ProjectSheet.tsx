import { useId, useState } from "react";
import { parseAmount, amountText, type Budget } from "../lib/budgets";
import { dayNumber } from "../lib/dayKeys";
import { BottomSheet } from "./BottomSheet";
import { Button, cn } from "./ui";
import { fieldClass, AmountField } from "./BudgetSheetParts";

/** Renaming a project, or changing its budget and dates. */
export function ProjectSheet({
  budget,
  symbol,
  focus,
  onClose,
  onSave,
}: {
  budget: Budget;
  symbol: string;
  focus: "name" | "budget";
  onClose: () => void;
  onSave: (next: Budget) => void;
}) {
  const [name, setName] = useState(budget.name);
  const [amount, setAmount] = useState(amountText(budget.budget));
  const [start, setStart] = useState(budget.start);
  const [end, setEnd] = useState(budget.end);
  const [tried, setTried] = useState(false);
  const ids = { name: useId(), amount: useId(), start: useId(), end: useId() };
  const value = parseAmount(amount);
  const error = !name.trim()
    ? "Give the project a name."
    : value === null || value <= 0
      ? "Enter the budget, e.g. 450,000."
      : dayNumber(start) === null || dayNumber(end) === null || end < start
        ? "The end date can't be before the start."
        : null;

  function save() {
    setTried(true);
    if (error || value === null) return;
    onSave({ ...budget, name: name.trim(), budget: value, start, end });
    onClose();
  }

  return (
    <BottomSheet
      open
      onOpenChange={(open) => !open && onClose()}
      title={focus === "name" ? "Rename project" : "Budget and dates"}
      footer={
        <>
          <Button variant="ghost" className="h-11 flex-1" onClick={onClose}>
            Cancel
          </Button>
          <Button className="h-11 flex-1" onClick={save}>
            Save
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
        <div>
          <label htmlFor={ids.name} className="text-sm font-medium">
            Name
          </label>
          <input id={ids.name} value={name} onChange={(event) => setName(event.target.value)} autoFocus={focus === "name"} maxLength={200} className={cn(fieldClass, "mt-1")} />
        </div>
        <div>
          <label htmlFor={ids.amount} className="text-sm font-medium">
            Budget
          </label>
          <AmountField id={ids.amount} symbol={symbol} value={amount} onChange={setAmount} autoFocus={focus === "budget"} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="min-w-0">
            <label htmlFor={ids.start} className="text-sm font-medium">
              Starts
            </label>
            <input id={ids.start} type="date" value={start} onChange={(event) => setStart(event.target.value)} className={cn(fieldClass, "mt-1 px-2")} />
          </div>
          <div className="min-w-0">
            <label htmlFor={ids.end} className="text-sm font-medium">
              Ends
            </label>
            <input id={ids.end} type="date" value={end} onChange={(event) => setEnd(event.target.value)} className={cn(fieldClass, "mt-1 px-2")} />
          </div>
        </div>
        {tried && error && (
          <p role="alert" className="text-sm text-red-700 dark:text-red-400">
            {error}
          </p>
        )}
      </form>
    </BottomSheet>
  );
}
