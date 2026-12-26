import { ChevronLeft, RotateCcw, Trash2 } from "lucide-react";
import { useState, type ReactNode } from "react";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { Markdown } from "../components/Markdown";
import { NoteList } from "../components/NoteList";
import { useToast } from "../components/Toaster";
import { Button, EmptyState } from "../components/ui";
import { api } from "../lib/api";
import { countText, formatAbsolute, formatRelative } from "../lib/format";
import { parseBudget } from "../lib/budgets";
import { dateKeyOf } from "../lib/dates";
import { parseHabit } from "../lib/habits";
import { ALL_KINDS } from "../lib/kinds";
import { usePreferences } from "../lib/preferences";
import { useDeleteNote, useInvalidateNotes, useNotes, usePatchNote } from "../lib/queries";
import { Link } from "../lib/router";
import { NOTE_KINDS } from "../lib/noteKinds";
import type { Note, NoteKind } from "../lib/types";

/**
 * What a kind with a fixed shape shows in the trash instead of its text (a habit's name and days done, a project's
 * name and costs); null shows the note's text. Every kind needs an entry, so a new kind decides here.
 */
const TRASH_SUMMARY: Record<NoteKind, ((content: string) => ReactNode) | null> = {
  Note: null,
  Todo: null,
  Quick: null,
  Habit: (content) => {
    const habit = parseHabit(content);
    return (
      <p className="font-medium">
        {habit.name || "Untitled habit"} <span className="font-normal text-stone-500 dark:text-stone-400">· {countText(habit.days.length, "day")} done</span>
      </p>
    );
  },
  Budget: (content) => {
    const project = parseBudget(content, { today: dateKeyOf(new Date()), surprisePercent: 0 });
    return (
      <p className="font-medium">
        {project.name || "Untitled project"}{" "}
        <span className="font-normal text-stone-500 dark:text-stone-400">
          · {countText(project.spent.length + project.expected.length, "cost")}
        </span>
      </p>
    );
  },
};


/**
 * Days left before a note deleted at this time is deleted for good, when the trash keeps notes for `days`; null when
 * it keeps them until it is emptied (0). The server's hourly cleanup uses the same setting (NoteService).
 */
export function daysLeft(trashedAtUtc: string, days: number, now = Date.now()): number | null {
  if (days <= 0) return null;
  return Math.max(0, Math.ceil((Date.parse(trashedAtUtc) + days * 86_400_000 - now) / 86_400_000));
}

/** "30 days", "1 year", or "until you empty it", for the trash's retention. */
export function retentionText(days: number): string {
  return days <= 0 ? "until you empty it" : days === 365 ? "1 year" : `${days} days`;
}

/** A note in the trash: what it was, when it was deleted, and Restore or Delete forever. Its files are not loaded. */
function TrashCard({ note }: { note: Note }) {
  const patch = usePatchNote();
  const remove = useDeleteNote();
  const toast = useToast();
  const [confirming, setConfirming] = useState(false);
  const deletedAt = note.trashedAtUtc ?? note.updatedAtUtc;
  const { trashDays } = usePreferences();
  const left = daysLeft(deletedAt, trashDays);
  const summary = TRASH_SUMMARY[note.kind]?.(note.content);

  return (
    <article className="note-card rounded-2xl border border-stone-200 bg-white p-4 shadow-sm dark:border-stone-800 dark:bg-stone-900">
      <header className="mb-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-stone-500 dark:text-stone-400">
        <span className="rounded-full bg-stone-100 px-2 py-0.5 text-xs font-medium text-stone-600 dark:bg-stone-800 dark:text-stone-300">
          {NOTE_KINDS[note.kind].name}
        </span>
        <time dateTime={deletedAt} title={formatAbsolute(deletedAt)}>
          Deleted {formatRelative(deletedAt)}
        </time>
        {left !== null && <span>· {left === 0 ? "deleted for good soon" : `deleted for good in ${countText(left, "day")}`}</span>}
      </header>

      {summary ? (
        summary
      ) : note.content.trim() ? (
        <div className="relative max-h-48 overflow-hidden">
          <Markdown content={note.content} />
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-8 bg-gradient-to-t from-white dark:from-stone-900" />
        </div>
      ) : null}
      {note.attachments.length > 0 && (
        <p className="mt-2 text-sm text-stone-500 dark:text-stone-400">With {countText(note.attachments.length, "file")}</p>
      )}

      <div className="mt-3 flex flex-wrap gap-2">
        <Button
          variant="secondary"
          className="h-9"
          busy={patch.isPending}
          onClick={() =>
            patch.mutate(
              { id: note.id, seen: note, isTrashed: false },
              {
                onSuccess: () => toast.info(note.isArchived ? "Restored to the archive." : "Restored."),
                onError: () => toast.error("Could not restore it. Please try again."),
              },
            )
          }
        >
          <RotateCcw className="size-4" aria-hidden="true" /> Restore
        </Button>
        <Button variant="ghost" className="h-9 text-red-700 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950" onClick={() => setConfirming(true)}>
          <Trash2 className="size-4" aria-hidden="true" /> Delete forever…
        </Button>
      </div>

      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title="Delete forever?"
        description={
          note.attachments.length > 0
            ? `It and its ${countText(note.attachments.length, "file")} will be deleted permanently. This cannot be undone.`
            : "It will be deleted permanently. This cannot be undone."
        }
        confirmLabel="Delete forever"
        busy={remove.isPending}
        onConfirm={() =>
          remove.mutate(note.id, {
            onSuccess: () => {
              setConfirming(false);
              toast.info("Deleted for good.");
            },
            onError: () => toast.error("Could not delete it. Please try again."),
          })
        }
      />
    </article>
  );
}

/**
 * The trash, reached from Settings rather than the menu: deleted notes, todo lists, quick notes and habits, most
 * recently deleted first, each to restore or delete for good, and Empty trash for all of them.
 */
export function TrashPage() {
  const { trash, trashDays } = usePreferences();
  const toast = useToast();
  const invalidate = useInvalidateNotes();
  const [confirming, setConfirming] = useState(false);
  const [emptying, setEmptying] = useState(false);
  // The same list the page shows (same query), to know whether there is anything to empty.
  const list = useNotes("trash", undefined, undefined, ALL_KINDS);
  const hasNotes = (list.data?.pages[0]?.items.length ?? 0) > 0;

  async function empty() {
    setEmptying(true);
    try {
      const deleted = await api.emptyTrash();
      await invalidate();
      setConfirming(false);
      toast.info(deleted.files > 0 ? `Deleted ${countText(deleted.notes, "note")} and ${countText(deleted.files, "file")} for good.` : `Deleted ${countText(deleted.notes, "note")} for good.`);
    } catch {
      toast.error("Could not empty the trash. Please try again.");
    } finally {
      setEmptying(false);
    }
  }

  return (
    <>
      <Link
        href="/settings/data"
        className="-ml-2 mb-2 inline-flex h-9 items-center gap-1 rounded-full px-2 text-sm text-stone-600 hover:bg-stone-200 dark:text-stone-300 dark:hover:bg-stone-800"
      >
        <ChevronLeft className="size-4" aria-hidden="true" /> Settings
      </Link>
      <div className="mb-1 flex items-center gap-3">
        <h1 className="min-w-0 flex-1 text-xl font-semibold">Trash</h1>
        {hasNotes && (
          <Button variant="danger" className="h-9" onClick={() => setConfirming(true)}>
            Empty trash…
          </Button>
        )}
      </div>
      <p className="mb-4 text-sm text-stone-600 dark:text-stone-300">
        {trashDays > 0
          ? `Deleted notes wait here for ${retentionText(trashDays)}, then they are deleted for good.`
          : "Deleted notes wait here until you empty the trash."}{" "}
        Restore one to put it back where it was. Notes here still count towards your storage.{" "}
        <Link href="/settings/notes" className="underline">
          Change how long
        </Link>
        .
      </p>
      {!trash && (
        <p className="mb-4 rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200">
          The trash is turned off, so deleting is immediate and permanent. Notes already here stay until they are deleted.{" "}
          <Link href="/settings/notes" className="font-medium underline">
            Turn it on in Settings.
          </Link>
        </p>
      )}
      <NoteList
        state="trash"
        kinds={ALL_KINDS}
        renderNote={(note) => <TrashCard note={note} />}
        showEndMarker={false}
        empty={<EmptyState title="The trash is empty">Notes you delete wait here {trashDays > 0 ? `for ${retentionText(trashDays)}` : "until you empty the trash"}.</EmptyState>}
      />
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title="Empty the trash?"
        description="Everything in the trash, with its files, is deleted permanently. This cannot be undone."
        confirmLabel="Empty trash"
        busy={emptying}
        onConfirm={() => void empty()}
      />
    </>
  );
}
