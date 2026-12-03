import { matchesSearch } from "./noteCrypto";
import type { LabelWire, Note, NoteKind, NotePage, Tag } from "./types";

// Answers the app's note reads from the copy of every note kept on this device (lib/noteCopy.ts) the way the server
// would: the same filters, the same order (newest first, then by ID) and cursors in the server's own format, so a list
// that started online can continue offline and the other way round. Pure functions over decoded notes.

/** The kinds the server counts when none are named (calendar, tags, labels): every kind but habits and budgets. */
const COUNTED_BY_DEFAULT: NoteKind[] = ["Note", "Todo", "Quick"];

/** .NET ticks of the Unix epoch. */
const EPOCH_TICKS = 621_355_968_000_000_000n;

/** An instant as .NET ticks (100 ns), the precision the server writes and its cursors carry. */
export function ticksOf(iso: string): bigint {
  const match = /^(.*T\d\d:\d\d:\d\d)(?:\.(\d+))?(Z|[+-]\d\d:\d\d)?$/.exec(iso);
  if (!match) return BigInt(Date.parse(iso)) * 10_000n + EPOCH_TICKS;
  const whole = Date.parse(`${match[1]}${match[3] ?? "Z"}`);
  const fraction = (match[2] ?? "").padEnd(7, "0").slice(0, 7);
  return BigInt(whole) * 10_000n + BigInt(fraction) + EPOCH_TICKS;
}

interface Position {
  ticks: bigint;
  id: string;
}

const compact = (id: string) => id.replace(/-/g, "").toLowerCase();

/** The server's cursor (NoteCursor.Encode): base64url of `{ticks}.{id without dashes}`. */
export function encodeCursor(position: Position): string {
  return btoa(`${position.ticks}.${compact(position.id)}`)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

export function decodeCursor(cursor: string): Position | null {
  try {
    const text = atob(cursor.replace(/-/g, "+").replace(/_/g, "/"));
    const [ticks, id] = text.split(".");
    if (!ticks || !id || !/^\d+$/.test(ticks) || !/^[0-9a-f]{32}$/i.test(id)) return null;
    return { ticks: BigInt(ticks), id: id.toLowerCase() };
  } catch {
    return null;
  }
}

/** Newest first, then by ID, as the server orders lists. */
function before(a: Position, b: Position): boolean {
  return a.ticks < b.ticks || (a.ticks === b.ticks && a.id < b.id);
}

const positionOf = (note: Note): Position => ({ ticks: ticksOf(note.createdAtUtc), id: compact(note.id) });

export interface CopyListParams {
  state: string;
  kinds?: NoteKind[];
  createdFrom?: string;
  createdBefore?: string;
  cursor?: string;
  limit?: number;
  tag?: string;
  label?: string;
  q?: string;
}

/** What a list needs to know besides the notes: the labels (whether they hide notes) and the account's preference. */
export interface ListContext {
  labels: LabelWire[];
  /** The account has labels turned on, so labels set to hide notes keep them out of Home and Quick notes. */
  labelsOn: boolean;
}

export function hasTag(note: Note, tag: string): boolean {
  const wanted = tag.trim().replace(/^#/, "").toLowerCase();
  return note.tags.some((name) => name === wanted || name.startsWith(`${wanted}/`));
}

/** The notes a list asks for, or null for the lists the copy does not hold (archive, trash). */
export function listFromCopy(notes: Note[], params: CopyListParams, context: ListContext): NotePage | null {
  if (!["feed", "pinned", "active"].includes(params.state)) return null;
  const kinds = params.kinds && params.kinds.length > 0 ? params.kinds : ["Note"];
  const limit = Math.min(Math.max(params.limit ?? 20, 1), 100);
  const from = params.createdFrom ? ticksOf(new Date(params.createdFrom).toISOString()) : null;
  const to = params.createdBefore ? ticksOf(new Date(params.createdBefore).toISOString()) : null;
  const hiding = new Set(context.labels.filter((label) => label.hideNotes).map((label) => label.id));
  const hideLabelled = (params.state === "feed" || params.state === "pinned") && !params.label && context.labelsOn;
  const after = params.cursor ? decodeCursor(params.cursor) : null;

  const matching = notes
    .filter((note) => !note.isArchived && !note.trashedAtUtc && kinds.includes(note.kind))
    .filter((note) => params.state === "active" || note.isPinned === (params.state === "pinned"))
    .map((note) => ({ note, position: positionOf(note) }))
    .filter(({ position }) => (from === null || position.ticks >= from) && (to === null || position.ticks < to))
    .filter(({ note }) => !params.label || (note.labelIds ?? []).includes(params.label))
    .filter(
      ({ note }) => !hideLabelled || (note.kind !== "Note" && note.kind !== "Quick") || !(note.labelIds ?? []).some((id) => hiding.has(id)),
    )
    .filter(({ note }) => !params.tag || hasTag(note, params.tag))
    .filter(({ note }) => !params.q?.trim() || matchesSearch(note, params.q))
    .filter(({ position }) => after === null || before(position, after))
    .sort((a, b) => (before(a.position, b.position) ? 1 : before(b.position, a.position) ? -1 : 0));

  const items = matching.slice(0, limit);
  const last = items[items.length - 1];
  return { items: items.map(({ note }) => note), nextCursor: matching.length > limit && last ? encodeCursor(last.position) : null };
}

/** The calendar day of an instant in a time zone, as `yyyy-MM-dd`. */
function dayIn(iso: string, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(
    new Date(iso),
  );
  const part = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

/** How many active notes of these kinds were created on each day from `from` to `to`, as the server counts them. */
export function calendarFromCopy(notes: Note[], from: string, to: string, timeZone: string, kinds?: NoteKind[]) {
  const counted = kinds && kinds.length > 0 ? kinds : COUNTED_BY_DEFAULT;
  const counts = new Map<string, number>();
  for (const note of notes) {
    if (note.isArchived || note.trashedAtUtc || !counted.includes(note.kind)) continue;
    const day = dayIn(note.createdAtUtc, timeZone);
    if (day < from || day > to) continue;
    counts.set(day, (counts.get(day) ?? 0) + 1);
  }
  return [...counts].sort(([a], [b]) => (a < b ? -1 : 1)).map(([date, count]) => ({ date, count }));
}

/** Tags with how many active notes of these kinds use them, sorted by name. */
export function tagsFromCopy(notes: Note[], kinds?: NoteKind[]): Tag[] {
  const counted = kinds && kinds.length > 0 ? kinds : COUNTED_BY_DEFAULT;
  const counts = new Map<string, number>();
  for (const note of notes) {
    if (note.isArchived || note.trashedAtUtc || !counted.includes(note.kind)) continue;
    for (const tag of new Set(note.tags)) counts.set(tag, (counts.get(tag) ?? 0) + 1);
  }
  return [...counts].map(([name, noteCount]) => ({ name, noteCount })).sort((a, b) => (a.name < b.name ? -1 : 1));
}

/** The saved labels with how many active notes of these kinds carry each. */
export function labelsFromCopy(labels: LabelWire[], notes: Note[], kinds?: NoteKind[]): LabelWire[] {
  const counted = kinds && kinds.length > 0 ? kinds : COUNTED_BY_DEFAULT;
  const counts = new Map<string, number>();
  for (const note of notes) {
    if (note.isArchived || note.trashedAtUtc || !counted.includes(note.kind)) continue;
    for (const id of note.labelIds ?? []) counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  return labels.map((label) => ({ ...label, noteCount: counts.get(label.id) ?? 0 }));
}
