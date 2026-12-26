import { X } from "lucide-react";
import { LABEL_STYLES } from "../lib/labels";
import { cn } from "./ui";
import type { Dispatch, SetStateAction } from "react";
import type { Label } from "../lib/types";

/** A new note's default labels (Settings → Labels), as chips that take a label off this note. */
export function DraftLabelChips({
  draftLabels,
  collapsed,
  setRemovedLabels,
}: {
  draftLabels: Label[];
  collapsed: boolean;
  setRemovedLabels: Dispatch<SetStateAction<string[]>>;
}) {
  return (
    <ul aria-label="Labels for this note" className={cn("mt-1 flex flex-wrap gap-x-1.5", collapsed && "hidden")}>
      {draftLabels.map((label) => (
        <li key={label.id}>
          <button
            type="button"
            onClick={() => setRemovedLabels((current) => [...current, label.id])}
            aria-label={`Take the label ${label.name} off this note`}
            title={`Take ${label.name} off this note`}
            className="group flex h-11 max-w-full items-center focus-visible:outline-none"
          >
            <span
              className={cn(
                "inline-flex h-7 max-w-full items-center gap-1 rounded-full pl-2.5 pr-1.5 text-xs font-medium group-hover:opacity-80 group-focus-visible:outline-2 group-focus-visible:outline-offset-2 group-focus-visible:outline-maple-500",
                LABEL_STYLES[label.color].chip,
              )}
            >
              <span className="truncate">{label.name}</span>
              <X className="size-3.5 shrink-0" aria-hidden="true" />
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}
