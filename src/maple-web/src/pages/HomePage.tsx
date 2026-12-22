import { CalendarDays, CloudOff, Hash, Maximize2, Paperclip, Pin, Plus, Search, Tag, X } from "lucide-react";
import { useCallback, useRef, useState, type ReactNode } from "react";
import { Composer } from "../components/Composer";
import { FeatureOff } from "../components/FeatureOff";
import { HomeHeader } from "../components/HomeHeader";
import { LabelDot } from "../components/Labels";
import { NoteList } from "../components/NoteList";
import { EmptyState, cn } from "../components/ui";
import { NoteCard } from "../components/NoteCard";
import { useDailyTemplate, useTodaysNote } from "../lib/daily";
import { formatDate, parseDateKey } from "../lib/dates";
import { useEnabledKinds } from "../lib/kinds";
import { useCopyState } from "../lib/noteCopy";
import { useOffline } from "../lib/offline";
import { usePreferences } from "../lib/preferences";
import { useLabels } from "../lib/queries";
import { Link, useLocation } from "../lib/router";
import type { Note, NoteKind } from "../lib/types";

function FilterHeader({ icon: Icon, marker, label }: { icon: typeof Hash; marker?: ReactNode; label: string }) {
  return (
    <div className="mb-4 flex items-center gap-3">
      {marker ?? <Icon className="size-5 text-maple-600 dark:text-maple-400" aria-hidden="true" />}
      <h1 className="min-w-0 flex-1 truncate text-xl font-semibold">{label}</h1>
      <Link
        href="/"
        className="inline-flex h-9 items-center gap-1 rounded-full px-3 text-sm text-stone-600 hover:bg-stone-200 dark:text-stone-300 dark:hover:bg-stone-800"
      >
        <X className="size-4" aria-hidden="true" /> Clear
      </Link>
    </div>
  );
}

/** Home's empty feed: a few first steps instead of a blank page. */
function GettingStarted() {
  const steps: Array<[typeof Hash, string, string]> = [
    [Hash, "Organise with #tags", "Type #ideas or #work in a note; tags appear in the side menu."],
    [Paperclip, "Add photos and files", "Paste, drop or attach them; they are uploaded while you write."],
    [Maximize2, "Write without distractions", "Open full screen with the expand button or Ctrl/⌘ + Shift + F."],
  ];
  return (
    <section aria-label="Getting started" className="rounded-2xl border border-dashed border-stone-300 px-5 py-8 dark:border-stone-700">
      <p className="text-center font-medium">Nothing here yet</p>
      <p className="mx-auto mt-1 max-w-sm text-center text-sm text-stone-600 dark:text-stone-300">Write your first note with the + button. A few things to try:</p>
      <ul className="mx-auto mt-5 flex max-w-md flex-col gap-3">
        {steps.map(([Icon, title, text]) => (
          <li key={title} className="flex gap-3">
            <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-maple-50 text-maple-700 dark:bg-maple-600/15 dark:text-maple-400">
              <Icon className="size-4" aria-hidden="true" />
            </span>
            <div>
              <p className="text-sm font-medium">{title}</p>
              <p className="text-sm text-stone-600 dark:text-stone-300">{text}</p>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

const sectionHeading = "px-1 text-xs font-semibold uppercase tracking-wide text-stone-500 dark:text-stone-400";

/**
 * With daily notes on: today's note, or a composer that starts it with the first words written. With a template, the
 * composer starts with the template's text.
 */
function TodayCard({ today }: { today: ReturnType<typeof useTodaysNote> }) {
  const { date, title, query } = today;
  const template = useDailyTemplate();
  return (
    <section aria-label="Today" className="flex flex-col gap-3">
      <h2 className={sectionHeading}>Today</h2>
      {query.isPending || (!query.data && template.pending) ? (
        <div className="h-28 animate-pulse rounded-2xl bg-stone-200/70 dark:bg-stone-800/70" aria-busy="true" aria-label="Loading today's note" />
      ) : query.data ? (
        <NoteCard note={query.data} />
      ) : (
        <Composer key={date} daily={{ date, title }} initialText={template.text} placeholder="Write about your day…" />
      )}
    </section>
  );
}

/** The notes with one label (?label=), named and coloured like the label. */
function LabelNotes({ id }: { id: string }) {
  const kinds = useEnabledKinds();
  const labels = useLabels(kinds);
  const label = labels.data?.find((candidate) => candidate.id === id);
  const name = label?.name ?? (labels.isPending ? "Label" : "Deleted label");
  return (
    <>
      <FilterHeader icon={Tag} marker={label && <LabelDot color={label.color} className="size-3.5" />} label={name} />
      {label?.hideNotes && (
        <p className="-mt-2 mb-4 text-sm text-stone-600 dark:text-stone-300">
          These notes are hidden from Home and Quick notes and show only here.{" "}
          <Link href="/settings/labels" className="font-medium text-maple-700 underline dark:text-maple-400">
            Change in Settings
          </Link>
        </p>
      )}
      <NoteList
        key={id}
        state="active"
        label={id}
        kinds={kinds}
        empty={<EmptyState title="No notes with this label">Put it on a note from the note's ⋯ menu. Archived notes are not included.</EmptyState>}
      />
    </>
  );
}

/**
 * Says, while offline, that a search looked through the copy of every note kept on this device (lib/noteCopy.ts),
 * and that the archive is not part of it.
 */
function OfflineSearchNote() {
  const offline = useOffline();
  const copy = useCopyState();
  if (!offline || !copy.active || !copy.complete) return null;
  return (
    <p role="status" className="-mt-2 mb-4 flex items-start gap-2 text-sm text-stone-600 dark:text-stone-300">
      <CloudOff className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <span>
        Offline: searching the {copy.count === 1 ? "1 note" : `${copy.count.toLocaleString()} notes`} saved on this device.
      </span>
    </p>
  );
}

/** A note on Home's lists: editing it may add the current time (Settings → Editing). */
const homeCard = (note: Note) => <NoteCard note={note} stampTime />;

/** Home: today's note, the composer, pinned notes and the feed; or, with ?tag=, ?q=, ?day= or ?label=, the matching notes. */
export function HomePage() {
  const { params } = useLocation();
  const kinds = useEnabledKinds();
  const tag = params.get("tag") ?? undefined;
  const q = params.get("q") ?? undefined;
  const label = params.get("label") ?? undefined;
  const dayKey = params.get("day") ?? undefined;
  const day = dayKey ? parseDateKey(dayKey) : null;
  const { dateFormat } = usePreferences();
  const today = useTodaysNote();
  const hideIds = today.enabled && today.query.data ? [today.query.data.id] : [];

  if (day && dayKey) {
    return (
      <>
        <FilterHeader icon={CalendarDays} label={formatDate(day, dateFormat)} />
        <NoteList
          key={dayKey}
          state="active"
          kinds={kinds}
          day={dayKey}
          empty={<EmptyState title="No notes on this day">Archived notes are not included.</EmptyState>}
        />
      </>
    );
  }

  if (label) return <LabelNotes id={label} />;

  if (tag || q) {
    return (
      <>
        <FilterHeader icon={tag ? Hash : Search} label={tag ? tag : `“${q}”`} />
        {q && <OfflineSearchNote />}
        <NoteList
          key={`${tag}|${q}`}
          state="active"
          tag={tag}
          q={q}
          kinds={kinds}
          empty={<EmptyState title="No matching notes">Archived notes are not included in searches.</EmptyState>}
        />
      </>
    );
  }

  return (
    <>
      <HomeHeader />
      {today.enabled && (
        <div className="mb-6">
          <TodayCard today={today} />
        </div>
      )}
      <NewNoteButton stampTime />
      {/* Room at the bottom so the + button never covers the last note. */}
      <div className="flex flex-col gap-6 pb-20">
        <NoteList
          state="pinned"
          showEndMarker={false}
          hideIds={hideIds}
          renderNote={homeCard}
          header={
            <h2 className={cn(sectionHeading, "flex items-center gap-1.5")}>
              <Pin className="size-3.5" aria-hidden="true" /> Pinned
            </h2>
          }
        />
        <NoteList state="feed" hideIds={hideIds} renderNote={homeCard} header={<h2 className={sectionHeading}>Recent</h2>} empty={<GettingStarted />} />
      </div>
    </>
  );
}

/**
 * The round + button on Home and Quick notes, bottom right within thumb reach: it opens the note editor full screen.
 * Closing the editor keeps what was written, and the button then shows a dot so the draft is not forgotten.
 */
export function NewNoteButton({
  kind = "Note",
  label = "New note",
  allowTitle = true,
  placeholder,
  defaultLabels = true,
  stampTime = false,
}: {
  /** The kind of note the button writes. */
  kind?: NoteKind;
  /** The button's name, before the shortcut. */
  label?: string;
  allowTitle?: boolean;
  placeholder?: string;
  /** Start new notes with the labels chosen in Settings → Labels (Home only). */
  defaultLabels?: boolean;
  /** Start each opening with the current time, if Settings → Editing → Add the time when a note opens is on (Home only). */
  stampTime?: boolean;
} = {}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => {
    setOpen(false);
    requestAnimationFrame(() => button.current?.focus());
  }, []);
  return (
    <>
      <button
        ref={button}
        id="new-note-button"
        type="button"
        aria-label={draft ? `${label} (N), draft kept` : `${label} (N)`}
        aria-keyshortcuts="N"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
        className="fixed right-[max(1rem,env(safe-area-inset-right))] bottom-[max(1.25rem,calc(env(safe-area-inset-bottom)+0.75rem))] z-40 flex size-14 items-center justify-center rounded-full bg-maple-600 text-white shadow-lg transition-colors hover:bg-maple-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-maple-500 sm:right-6 sm:bottom-6"
      >
        <Plus className="size-7" aria-hidden="true" />
        {draft && (
          <span className="absolute top-1 right-1 size-3 rounded-full border-2 border-maple-600 bg-white" aria-hidden="true" />
        )}
      </button>
      <Composer
        launched={{ open, onClose: close, onDraftChange: setDraft }}
        kind={kind}
        allowTitle={allowTitle}
        {...(placeholder ? { placeholder } : {})}
        defaultLabels={defaultLabels}
        stampTime={stampTime}
      />
    </>
  );
}

/** Archived notes (and todo lists and quick notes), with restore and delete available from each one's menu. */
export function ArchivePage() {
  const kinds = useEnabledKinds();
  if (!usePreferences().archive) {
    return (
      <>
        <h1 className="mb-4 text-xl font-semibold">Archive</h1>
        <FeatureOff title="The Archive is turned off">Your archived notes are kept.</FeatureOff>
      </>
    );
  }
  return (
    <>
      <h1 className="mb-1 text-xl font-semibold">Archive</h1>
      <p className="mb-4 text-sm text-stone-600 dark:text-stone-300">
        Archived notes are hidden from your feed and searches. Restore them any time.
      </p>
      <NoteList state="archived" kinds={kinds} empty={<EmptyState title="The archive is empty" />} />
    </>
  );
}
