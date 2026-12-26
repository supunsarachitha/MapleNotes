import { useSyncExternalStore } from "react";
import { extractTags } from "../crypto/content";
import { uuidv7 } from "../crypto/encoding";
import { matchesSearch, openFromDevice, openMoodFromDevice, sealForDevice, sealMoodForDevice } from "./noteCrypto";
import { isUnreachable, markUnreachable, serverKnownUnreachable } from "./offlineReads";
import type { Note, NoteKind, NoteMood, NotePage } from "./types";

// Saving (docs/architecture.md, "Saving and writing offline"). On a device that keeps notes (a session started with
// "keep me signed in"), every change is kept here first, in IndexedDB, and sent in the background, in the order the
// changes were made: at once when the server answers, otherwise once it does again. Until the server has it, the note
// lists show the change, marked as not saved yet.
//
// One entry per note: a note written offline ("create"), or new text for a note the server has ("update"), with the
// note's version as the server last sent it. Further edits replace the entry's text. An update is sent with that
// version, and the server refuses it if the note was edited elsewhere in the meantime; the text written here is then
// saved as a separate note rather than lost or written over the newer one. Text is encrypted for the note whenever
// this browser holds an end-to-end key (noteCrypto.ts, sealForDevice).
//
// Pinning, archiving and the trash ("switches") are kept in the same entry: alone ("switch", with the note's text only
// to show it), or next to a new note or new text, which is sent first. They are sent with PATCH, which sets each switch
// to the value chosen here, so the most recent change wins and nothing is copied. A switch set back to the value the
// note had is dropped, and nothing is sent for it.

const DB_NAME = "maple-notes-outbox";
const STORE = "changes";

export interface OutboxEntry {
  noteId: string;
  userId: string;
  /** "switch": only pinning, archiving or the trash changed; the text is kept only to show the note, never sent. */
  type: "create" | "update" | "switch";
  kind: NoteKind;
  dailyDate: string | null;
  isPinned: boolean;
  createdAtUtc: string;
  /** When the text was last changed on this device. */
  changedAtUtc: string;
  /** For an update: the note's `updatedAtUtc` as the server last sent it, which the server checks. */
  baseUpdatedAtUtc: string | null;
  attachmentIds: string[];
  content: string | null;
  encryptedContent: string | null;
  /**
   * The note's mood, as chosen on this device (null for none), kept like the text: `encryptedMood` instead whenever
   * this browser holds an end-to-end key. Both absent: the mood was not changed here.
   */
  mood?: NoteMood | null;
  encryptedMood?: string;
  /** For a new note: the labels it was written with (such as Home's default labels); absent in older entries. */
  labelIds?: string[];
  /**
   * Text sent to the server whose answer never came (it ran out of time, or the connection dropped), kept like the
   * text: the server may have saved it. When the server then holds exactly this text, it is this device's own save, so
   * a newer text written here replaces it instead of becoming a separate note.
   */
  unsure?: { content: string | null; encryptedContent: string | null };
  /** Pinned, archived or in the trash as chosen on this device; sent after the text, with PATCH. */
  switches?: Switches;
  /** What each switch in `switches` was before it was first changed here: set back to that, it is dropped. */
  switchBase?: Switches;
  /** When it was moved to the trash here (the trash lists newest first by it). */
  trashedAtUtc?: string;
  /**
   * For new text: every edit in it was made while the server was not known to be unreachable (no offline notice, no
   * failure just now). Such text is sent without the version it was made to, so the last save wins, as saving online
   * always did; text with any edit made offline keeps the conflict rule (a separate note when the note changed).
   */
  madeOnline?: boolean;
  /** Grows with every change of the text, so a send that raced with a new edit does not drop that edit. */
  revision: number;
  /** The order changes were made in, which is the order they are sent in. */
  queuedAt: number;
}

/** The note switches that can be changed offline (PATCH /api/v1/notes/{id}); omitted ones stay as they are. */
export interface Switches {
  isPinned?: boolean;
  isArchived?: boolean;
  isTrashed?: boolean;
}

const SWITCH_NAMES = ["isPinned", "isArchived", "isTrashed"] as const;

/** Whether a set of switches changes nothing. */
function noSwitches(switches: Switches | undefined): boolean {
  return !switches || SWITCH_NAMES.every((name) => switches[name] === undefined);
}

function sameSwitches(a: Switches | undefined, b: Switches | undefined): boolean {
  return SWITCH_NAMES.every((name) => a?.[name] === b?.[name]);
}

/** A note's switches as they are now. */
function switchesOf(note: Pick<Note, "isPinned" | "isArchived" | "trashedAtUtc">): Required<Switches> {
  return { isPinned: note.isPinned, isArchived: note.isArchived, isTrashed: note.trashedAtUtc != null };
}

/** Whether a note belongs in a list of this state, as the server decides it (NoteService's state filter). */
export function inState(note: Pick<Note, "isPinned" | "isArchived" | "trashedAtUtc">, state: string): boolean {
  const trashed = note.trashedAtUtc != null;
  switch (state) {
    case "feed":
      return !trashed && !note.isArchived && !note.isPinned;
    case "pinned":
      return !trashed && !note.isArchived && note.isPinned;
    case "active":
      return !trashed && !note.isArchived;
    case "archived":
      return !trashed && note.isArchived;
    case "trash":
      return trashed;
    default:
      return true;
  }
}

/** Who may keep changes here: the signed-in account, when its session keeps notes on this device. */
interface Owner {
  userId: string;
  keepsNotes: boolean;
}

let owner: Owner | null = null;
let pendingCount = 0;
/**
 * The version (`updatedAtUtc`) the server gave each note this device last sent text for. An edit made right after,
 * before the lists show the server's answer, is made to that version, not to the time it was kept here.
 */
const confirmed = new Map<string, string>();

/** The version of the note an edit made to `seen` is made to: the newer of what was shown and what was sent from here. */
function baseVersion(seen: Note): string {
  const sent = confirmed.get(seen.id);
  if (!sent) return seen.updatedAtUtc;
  // A note shown with a change kept here carries the time of that change, not a version of the server's.
  if (seen.pending) return sent;
  return Date.parse(sent) > Date.parse(seen.updatedAtUtc) ? sent : seen.updatedAtUtc;
}
const listeners = new Set<() => void>();

function changed(): void {
  listeners.forEach((listener) => listener());
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: "noteId" });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("IndexedDB is unavailable."));
  });
}

async function withStore<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T> | void): Promise<T> {
  const db = await openDatabase();
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = db.transaction(STORE, mode);
      const request = action(transaction.objectStore(STORE));
      transaction.oncomplete = () => resolve(request ? request.result : (undefined as T));
      transaction.onerror = () => reject(transaction.error ?? new Error("IndexedDB request failed."));
      transaction.onabort = () => reject(transaction.error ?? new Error("IndexedDB request was aborted."));
    });
  } finally {
    db.close();
  }
}

/** The signed-in account's changes, oldest first. */
let lastQueuedAt = 0;

/**
 * A queue time later than every one handed out before, even for changes made in the same millisecond; with equal
 * times the send order would fall back to the store's key order (the random part of the note IDs).
 */
function nextQueuedAt(): number {
  lastQueuedAt = Math.max(Date.now(), lastQueuedAt + 1);
  return lastQueuedAt;
}

export async function pendingChanges(): Promise<OutboxEntry[]> {
  if (!owner) return [];
  const userId = owner.userId;
  const all = await withStore<OutboxEntry[]>("readonly", (store) => store.getAll());
  return all.filter((entry) => entry.userId === userId).sort((a, b) => a.queuedAt - b.queuedAt);
}

async function refreshCount(): Promise<void> {
  const count = (await pendingChanges().catch(() => [])).length;
  if (count === pendingCount) return;
  pendingCount = count;
  changed();
}

async function getEntry(noteId: string): Promise<OutboxEntry | undefined> {
  const entry = await withStore<OutboxEntry | undefined>("readonly", (store) => store.get(noteId));
  return entry && entry.userId === owner?.userId ? entry : undefined;
}

async function putEntry(entry: OutboxEntry): Promise<void> {
  await withStore("readwrite", (store) => store.put(entry));
  await refreshCount();
}

async function deleteEntry(noteId: string): Promise<void> {
  await withStore("readwrite", (store) => store.delete(noteId));
  await refreshCount();
}

/**
 * Called by the app with the signed-in account (null when signed out). Another account's changes are deleted: they
 * could not be sent for it, and nothing of one account stays behind for the next, as with offline reading.
 */
export function setOutboxOwner(next: Owner | null): void {
  const previous = owner;
  owner = next;
  if (previous?.userId !== next?.userId) confirmed.clear();
  if (!next || (previous?.userId === next.userId && previous.keepsNotes === next.keepsNotes)) return;
  void withStore<OutboxEntry[]>("readonly", (store) => store.getAll())
    .then(async (all) => {
      for (const entry of all) if (entry.userId !== next.userId) await withStore("readwrite", (store) => store.delete(entry.noteId));
    })
    .catch(() => undefined)
    .finally(() => void refreshCount());
}

/** Deletes every change kept on this device (signing out, deleting the account or all of its content). */
export async function forgetPendingChanges(): Promise<void> {
  confirmed.clear();
  await withStore("readwrite", (store) => store.clear()).catch(() => undefined);
  await refreshCount();
}

/** Whether this device keeps changes that cannot be sent now: the session keeps notes here ("keep me signed in"). */
export function keepsChanges(): boolean {
  return owner?.keepsNotes === true;
}

/**
 * Whether a failed save may be kept here: the server could not be reached (no answer, or a proxy answering for it:
 * the same statuses as reads, lib/offlineReads.ts), and this device keeps notes.
 */
export function canKeepOffline(status: number): boolean {
  return keepsChanges() && isUnreachable(status);
}

/** Whether this note has a change waiting here; its saves then go here too, so they reach the server in order. */
export async function hasPendingChange(noteId: string): Promise<boolean> {
  return owner !== null && (await getEntry(noteId).catch(() => undefined)) !== undefined;
}

const nowUtc = () => new Date().toISOString();

/** The text and mood a change kept here, opened; null when the text cannot be opened in this browser now. */
async function openEntry(entry: OutboxEntry): Promise<{ content: string; mood: NoteMood | null | undefined } | null> {
  const content = await openFromDevice(entry.noteId, entry).catch(() => null);
  if (content === null) return null;
  return { content, mood: await openMoodFromDevice(entry.noteId, entry) };
}

function asNote(entry: OutboxEntry, content: string, base?: Note, mood?: NoteMood | null): Note {
  const switches = entry.switches ?? {};
  const trashedAtUtc =
    switches.isTrashed === undefined ? (base?.trashedAtUtc ?? null) : switches.isTrashed ? (base?.trashedAtUtc ?? entry.trashedAtUtc ?? nowUtc()) : null;
  return {
    ...(base ?? { labelIds: [], isArchived: false, trashedAtUtc: null }),
    id: entry.noteId,
    labelIds: base?.labelIds ?? entry.labelIds ?? [],
    kind: entry.kind,
    dailyDate: entry.dailyDate,
    isPinned: switches.isPinned ?? base?.isPinned ?? entry.isPinned,
    isArchived: switches.isArchived ?? base?.isArchived ?? false,
    trashedAtUtc,
    createdAtUtc: base?.createdAtUtc ?? entry.createdAtUtc,
    // When it changed here: views that keep their own copy of the text (lib/noteEditor.ts) take a newer version only.
    // A switch alone leaves the text, and its time, as they were.
    updatedAtUtc: entry.type === "switch" ? (base?.updatedAtUtc ?? entry.changedAtUtc) : entry.changedAtUtc,
    content,
    tags: extractTags(content).sort(),
    attachments: base?.attachments ?? [],
    mood: mood !== undefined ? mood : (base?.mood ?? null),
    pending: true,
  };
}

/** A note with the change kept for it shown; null when its text cannot be opened in this browser now. */
async function shown(entry: OutboxEntry, base?: Note): Promise<Note | null> {
  // Only a switch changed: the text is the note's own (newer than the one kept with the switch, if anything).
  if (entry.type === "switch" && base) return asNote(entry, base.content, base, base.mood);
  const kept = await openEntry(entry);
  return kept === null ? null : asNote(entry, kept.content, base, kept.mood);
}

/** Keeps a new note, to be sent in the background with its own ID (`id`, chosen by the caller, or a new one). */
export async function keepNewNote(
  content: string,
  attachmentIds: string[],
  options: { isPinned?: boolean; kind?: NoteKind; dailyDate?: string; mood?: NoteMood | null; labelIds?: string[] },
  id?: string,
): Promise<Note> {
  if (!owner) throw new Error("Not signed in.");
  const noteId = id ?? uuidv7();
  const now = nowUtc();
  const entry: OutboxEntry = {
    noteId,
    userId: owner.userId,
    type: "create",
    kind: options.kind ?? "Note",
    dailyDate: options.dailyDate ?? null,
    isPinned: options.isPinned ?? false,
    createdAtUtc: now,
    changedAtUtc: now,
    baseUpdatedAtUtc: null,
    attachmentIds,
    ...(options.labelIds && options.labelIds.length > 0 ? { labelIds: options.labelIds } : {}),
    ...(await sealForDevice(noteId, content)),
    ...(await sealMoodForDevice(noteId, options.mood ?? undefined)),
    revision: 1,
    queuedAt: nextQueuedAt(),
  };
  await putEntry(entry);
  return asNote(entry, content, undefined, options.mood ?? null);
}

/**
 * Keeps new text for a note: one written here and not sent yet, or one the server has, as `seen` showed it. It joins
 * any change already waiting for the note. A mood (null for none) replaces the one kept before; undefined leaves it.
 */
export async function keepEdit(seen: Note, content: string, attachmentIds: string[], mood?: NoteMood | null): Promise<Note> {
  if (!owner) throw new Error("Not signed in.");
  const existing = await getEntry(seen.id);
  const entry: OutboxEntry = existing ?? {
    noteId: seen.id,
    userId: owner.userId,
    type: "update",
    kind: seen.kind,
    dailyDate: seen.dailyDate ?? null,
    isPinned: seen.isPinned,
    createdAtUtc: seen.createdAtUtc,
    changedAtUtc: "",
    baseUpdatedAtUtc: baseVersion(seen),
    attachmentIds: [],
    content: null,
    encryptedContent: null,
    revision: 0,
    queuedAt: nextQueuedAt(),
  };
  // An edit made offline makes the whole waiting text an offline one; a switch alone had no text to judge.
  const online = !serverKnownUnreachable();
  const madeOnline = online && (existing === undefined || existing.type === "switch" || existing.madeOnline === true);
  const next: OutboxEntry = {
    ...entry,
    type: entry.type === "switch" ? "update" : entry.type,
    madeOnline,
    changedAtUtc: nowUtc(),
    attachmentIds,
    ...(await sealForDevice(seen.id, content)),
    ...(await sealMoodForDevice(seen.id, mood)),
    revision: entry.revision + 1,
  };
  await putEntry(next);
  return asNote(next, content, seen, mood === undefined ? await openMoodFromDevice(seen.id, next) : mood);
}

/**
 * Keeps a change of pinning, archiving or the trash for a note, as `seen` showed it (one written offline, or one the
 * server has). It joins any change already waiting for the note and is sent after its text. A switch set back to the
 * value it had before it was changed here is dropped; when nothing is left to send, the entry goes. Returns the note as
 * it should show now.
 */
export async function keepSwitch(seen: Note, changes: Switches): Promise<Note> {
  if (!owner) throw new Error("Not signed in.");
  const existing = await getEntry(seen.id);
  const sealed = existing ? {} : await sealForDevice(seen.id, seen.content);
  const entry: OutboxEntry = existing ?? {
    noteId: seen.id,
    userId: owner.userId,
    type: "switch",
    kind: seen.kind,
    dailyDate: seen.dailyDate ?? null,
    isPinned: seen.isPinned,
    createdAtUtc: seen.createdAtUtc,
    changedAtUtc: seen.updatedAtUtc,
    baseUpdatedAtUtc: baseVersion(seen),
    attachmentIds: seen.attachments.map((attachment) => attachment.id),
    labelIds: seen.labelIds ?? [],
    content: null,
    encryptedContent: null,
    ...sealed,
    revision: 0,
    queuedAt: nextQueuedAt(),
  };
  const before = switchesOf(seen);
  const switches: Switches = { ...entry.switches };
  const switchBase: Switches = { ...entry.switchBase };
  for (const name of SWITCH_NAMES) {
    const value = changes[name];
    if (value === undefined) continue;
    if (switchBase[name] === undefined) switchBase[name] = before[name];
    if (value === switchBase[name]) {
      delete switches[name]; // back to what the server has: nothing to send for it
      delete switchBase[name];
    } else {
      switches[name] = value;
    }
  }
  const next: OutboxEntry = {
    ...entry,
    switches,
    switchBase,
    ...(changes.isTrashed ? { trashedAtUtc: seen.trashedAtUtc ?? nowUtc() } : {}),
  };
  if (noSwitches(switches)) {
    delete next.switches;
    delete next.switchBase;
    delete next.trashedAtUtc;
  }
  if (next.type === "switch" && noSwitches(next.switches)) {
    await deleteEntry(seen.id);
    return { ...seen, ...applied(seen, changes), pending: undefined };
  }
  await putEntry(next);
  return { ...seen, ...applied(seen, changes), pending: true };
}

/** The switch fields of a note after `changes`. */
function applied(note: Note, changes: Switches): Pick<Note, "isPinned" | "isArchived" | "trashedAtUtc"> {
  return {
    isPinned: changes.isPinned ?? note.isPinned,
    isArchived: changes.isArchived ?? note.isArchived,
    trashedAtUtc: changes.isTrashed === undefined ? note.trashedAtUtc : changes.isTrashed ? (note.trashedAtUtc ?? nowUtc()) : null,
  };
}

/** What a list of notes shows (the parameters of GET /api/v1/notes that matter here). */
export interface ListFilter {
  state: string;
  kinds: NoteKind[];
  firstPage: boolean;
  tag?: string;
  label?: string;
  q?: string;
  createdFrom?: string;
  createdBefore?: string;
}

/** Whether a note belongs in a list, its state aside. */
function matches(note: Note, filter: ListFilter): boolean {
  if (filter.kinds.length > 0 && !filter.kinds.includes(note.kind)) return false;
  if (filter.createdFrom && note.createdAtUtc < new Date(filter.createdFrom).toISOString()) return false;
  if (filter.createdBefore && note.createdAtUtc >= new Date(filter.createdBefore).toISOString()) return false;
  if (filter.label && !(note.labelIds ?? []).includes(filter.label)) return false;
  if (filter.q && !matchesSearch(note, filter.q)) return false;
  if (filter.tag && !note.tags.some((tag) => tag === filter.tag!.toLowerCase() || tag.startsWith(`${filter.tag!.toLowerCase()}/`))) return false;
  return true;
}

/** Where a list sorts a note: the trash by when it was moved there, the other lists by when it was written. */
function sortKey(note: Note, state: string): number {
  return Date.parse(state === "trash" ? (note.trashedAtUtc ?? note.createdAtUtc) : note.createdAtUtc);
}

/** Newest first, then by ID, as the server sorts. */
function newestFirst(state: string): (a: Note, b: Note) => number {
  return (a, b) => sortKey(b, state) - sortKey(a, state) || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0);
}

/**
 * Shows the changes kept here in a page of notes from the server (or from the copies offline reading saved): new text,
 * new notes at the top of the first page, and notes pinned, archived, moved to the trash or restored here moved to the
 * lists they now belong in. `lookup` finds a note that is not on the page (from the copy of every note on this device);
 * without it, the text kept with the change shows.
 */
export async function withPendingChanges(page: NotePage, filter: ListFilter, lookup?: (noteId: string) => Promise<Note | null>): Promise<NotePage> {
  const entries = await pendingChanges().catch(() => []);
  if (entries.length === 0) return page;
  const byId = new Map(entries.map((entry) => [entry.noteId, entry]));
  const known = ["feed", "pinned", "active", "archived", "trash"].includes(filter.state);
  const items = (
    await Promise.all(
      page.items.map(async (note) => {
        const entry = byId.get(note.id);
        if (!entry) return note;
        byId.delete(note.id);
        const changed = (await shown(entry, note)) ?? note;
        // Pinned, archived, moved to the trash or restored here: it leaves the lists it no longer belongs in.
        return known && !inState(changed, filter.state) ? null : changed;
      }),
    )
  ).filter((note): note is Note => note !== null);
  if (!known) return { ...page, items };

  // New notes written here belong at the top of the first page of the lists they would appear in.
  const added: Note[] = [];
  // Notes moved into this list here (pinned, unpinned, archived, restored…) go where the list sorts them.
  const moved: Note[] = [];
  for (const entry of byId.values()) {
    if (entry.type === "create") {
      if (!filter.firstPage || !["active", "feed", "pinned"].includes(filter.state) || filter.label) continue;
      if (!filter.kinds.includes(entry.kind)) continue;
      const note = await shown(entry);
      if (note === null || !inState(note, filter.state) || !matches(note, filter)) continue;
      added.push(note);
      continue;
    }
    if (noSwitches(entry.switches)) continue;
    if (filter.kinds.length > 0 && !filter.kinds.includes(entry.kind)) continue;
    const base = (await lookup?.(entry.noteId).catch(() => null)) ?? undefined;
    const note = await shown(entry, base);
    if (note === null || !inState(note, filter.state) || !matches(note, filter)) continue;
    moved.push(note);
  }
  added.sort((a, b) => (a.createdAtUtc < b.createdAtUtc ? 1 : -1));

  // A moved note shows on the page whose range it falls in (the first page takes everything newer than its end).
  const last = items.at(-1);
  const fits = (note: Note) =>
    (filter.firstPage || (items[0] !== undefined && sortKey(note, filter.state) <= sortKey(items[0], filter.state))) &&
    (!page.nextCursor || last === undefined || sortKey(note, filter.state) >= sortKey(last, filter.state));
  const merged = [...items, ...moved.filter(fits)];
  if (merged.length > items.length) merged.sort(newestFirst(filter.state));
  return { ...page, items: [...added, ...merged] };
}

/**
 * One note with the change kept for it shown: `base` (the note as the server or the copy has it) changed, or, without
 * it, the note as kept here (one written here and not sent yet). Null when there is neither. Unlike the lists, an
 * archived or trashed note is still returned, as the server returns it by its ID.
 */
export async function pendingNote(noteId: string, base?: Note): Promise<Note | null> {
  const entry = owner ? await getEntry(noteId).catch(() => undefined) : undefined;
  if (!entry) return base ?? null;
  return (await shown(entry, base)) ?? base ?? null;
}

/** A day's daily note written offline and not sent yet, if there is one. */
export async function pendingDailyNote(date: string): Promise<Note | null> {
  const entry = (await pendingChanges().catch(() => [])).find((change) => change.type === "create" && change.dailyDate === date);
  if (!entry) return null;
  const kept = await openEntry(entry);
  return kept === null ? null : asNote(entry, kept.content, undefined, kept.mood);
}

/** What sending a change needs from the API client (lib/api.ts), kept apart so tests can drive it. */
export interface Sender {
  /** Creates the note with its ID and dates, or finds that the server already has it; returns the server's note. */
  create(entry: OutboxEntry, content: string): Promise<Note>;
  /** Replaces the text if the note is still at `entry.baseUpdatedAtUtc`; returns the server's note. */
  update(entry: OutboxEntry, content: string): Promise<Note>;
  /** The note as the server has it now, or null when it is gone. */
  current(noteId: string): Promise<Note | null>;
  /** Saves text as a separate new note, when the note it was written for changed or went away meanwhile. */
  saveCopy(entry: OutboxEntry, content: string): Promise<void>;
  /** Sets pinning, archiving or the trash as chosen on this device (PATCH; the same request twice does no harm). */
  patch(noteId: string, switches: Switches): Promise<void>;
}

/**
 * What a round of sending did. `full`: the account's storage limit left no room (507); the change stays here until
 * room is made.
 */
export type SyncResult = { sent: number; copies: number; failed: string[]; stopped: boolean; full?: boolean };

/** How an error from the server is handled while sending: try later, keep both versions, or give up on the change. */
function outcome(error: unknown, type: OutboxEntry["type"]): "later" | "copy" | "drop" {
  const status = (error as { status?: unknown } | null)?.status;
  if (typeof status !== "number") return "later";
  // Not reached, a server error, a full account (room may be made), or a session that must be signed in again.
  if (status === 0 || status >= 500 || status === 401 || status === 403) return "later";
  if (type === "update" && (status === 409 || status === 404)) return "copy";
  return "drop";
}

/** The text of a send that got no answer, opened; null when there is none (or it cannot be opened now). */
async function openUnsure(entry: OutboxEntry): Promise<string | null> {
  return entry.unsure ? openFromDevice(entry.noteId, entry.unsure).catch(() => null) : null;
}

/** Records that `content` was sent for a note and got no answer, in one step so an edit made meanwhile is kept. */
async function markUnsure(noteId: string, content: string): Promise<void> {
  const unsure = await sealForDevice(noteId, content);
  await withStore("readwrite", (store) => {
    const request = store.get(noteId);
    request.onsuccess = () => {
      const entry = request.result as OutboxEntry | undefined;
      if (entry) store.put({ ...entry, unsure });
    };
  });
}

let running: Promise<SyncResult> | null = null;
let askedAgain = false;

/**
 * Sends the kept changes in the order they were made; one run at a time. Asked again while a run is on its way (a save
 * made meanwhile), that run goes round once more at its end, unless the server could not be reached, so the new change
 * does not wait for the next prompt.
 */
export function sendPendingChanges(sender: Sender): Promise<SyncResult> {
  if (running) {
    askedAgain = true;
    return running;
  }
  running = (async () => {
    const total: SyncResult = { sent: 0, copies: 0, failed: [], stopped: false };
    do {
      askedAgain = false;
      const round = await send(sender);
      total.sent += round.sent;
      total.copies += round.copies;
      total.failed.push(...round.failed);
      total.stopped = round.stopped;
      if (round.full) total.full = true;
      if (round.stopped) break;
    } while (askedAgain);
    return total;
  })().finally(() => {
    running = null;
    askedAgain = false;
  });
  return running;
}

/** Changes the entry of a note in one step (null deletes it), so a change made meanwhile is not lost. */
async function updateEntry(noteId: string, change: (entry: OutboxEntry) => OutboxEntry | null): Promise<void> {
  await withStore("readwrite", (store) => {
    const request = store.get(noteId);
    request.onsuccess = () => {
      const entry = request.result as OutboxEntry | undefined;
      if (!entry) return;
      const next = change(entry);
      if (next === null) store.delete(noteId);
      else if (next.noteId !== noteId) {
        store.delete(noteId);
        store.put(next);
      } else store.put(next);
    };
  });
  await refreshCount();
}

/** How a refused switch is handled: try later, or give it up (silently when the note is gone). */
function switchOutcome(error: unknown): "later" | "gone" | "drop" {
  const status = (error as { status?: unknown } | null)?.status;
  if (typeof status !== "number" || status === 0 || status >= 500 || status === 401 || status === 403) return "later";
  return status === 404 ? "gone" : "drop";
}

async function send(sender: Sender): Promise<SyncResult> {
  const result: SyncResult = { sent: 0, copies: 0, failed: [], stopped: false };
  for (const entry of await pendingChanges()) {
    let noteId = entry.noteId;
    if (entry.type !== "switch") {
      const text = await sendText(sender, entry, result);
      if (text === "stop") break;
      if (text === "skip") continue;
      if (text === "again") continue; // edited again meanwhile: the next round sends the newer text first
      noteId = text.noteId;
    }

    // Then pinning, archiving and the trash, as chosen last on this device.
    const waiting = await getEntry(noteId);
    if (!waiting || waiting.type !== "switch" || noSwitches(waiting.switches)) continue;
    const switches = { ...waiting.switches };
    try {
      await sender.patch(noteId, switches);
      result.sent++;
    } catch (error) {
      const next = switchOutcome(error);
      const status = (error as { status?: unknown } | null)?.status;
      if (typeof status === "number" && isUnreachable(status)) markUnreachable();
      if (next === "later") {
        result.stopped = true;
        break;
      }
      if (next === "drop") result.failed.push(error instanceof Error ? error.message : String(error));
    }
    // Sent (or refused for good): gone, unless the switches were changed again meanwhile.
    await updateEntry(noteId, (now) => {
      if (!sameSwitches(now.switches, switches)) return now;
      if (now.type === "switch") return null;
      const { switches: _sent, switchBase: _base, trashedAtUtc: _trashed, ...rest } = now;
      return rest;
    });
  }
  return result;
}

/**
 * Sends the text of a change (a new note, or new text). Returns where the note's switches are to be sent next
 * (`noteId`), "again" when the text was edited while it was on its way, "skip" when the entry is done or stays for later
 * without stopping the round, and "stop" when the server cannot be reached.
 */
async function sendText(sender: Sender, entry: OutboxEntry, result: SyncResult): Promise<{ noteId: string } | "again" | "skip" | "stop"> {
  let content: string;
  try {
    content = await openFromDevice(entry.noteId, entry);
  } catch {
    return "skip"; // not readable in this browser now (locked); it stays for later
  }
  let saved: Note | null = null;
  let done = false; // the text reached the server, as an edit or as a separate note
  try {
    if (entry.type === "create") {
      saved = await sender.create(entry, content);
      // The server already had the note, from a send whose answer was lost, with the text sent then: the text
      // written here since is an edit of it.
      if (saved.content !== content && saved.content === (await openUnsure(entry))) {
        saved = await sender.update({ ...entry, type: "update", baseUpdatedAtUtc: saved.updatedAtUtc }, content);
      }
    } else {
      saved = await sender.update(entry, content);
    }
    done = true;
  } catch (error) {
    const next = outcome(error, entry.type);
    if (next === "later") {
      // No answer: the server may have saved this text, which a later send must recognise as this device's own.
      const status = (error as { status?: unknown } | null)?.status;
      if (status === 507) result.full = true;
      if (typeof status === "number" && isUnreachable(status)) {
        markUnreachable(); // reads and the next prompts do not wait for it again meanwhile
        await markUnsure(entry.noteId, content).catch(() => undefined);
      }
      result.stopped = true;
      return "stop";
    }
    try {
      if (next === "copy") {
        // A refusal can also follow our own save whose answer was lost: then the server already has this text, or
        // the text of an earlier send from here (edited again since), which the text written here then replaces.
        const current = await sender.current(entry.noteId);
        if (current && current.content !== content && current.content === (await openUnsure(entry))) {
          saved = await sender.update({ ...entry, baseUpdatedAtUtc: current.updatedAtUtc }, content);
        } else if (current?.content !== content) {
          await sender.saveCopy(entry, content);
          result.copies++;
        }
        done = true;
      } else {
        result.failed.push(error instanceof Error ? error.message : String(error));
      }
    } catch (copyError) {
      if (outcome(copyError, "create") === "later") {
        result.stopped = true;
        return "stop";
      }
      result.failed.push(copyError instanceof Error ? copyError.message : String(copyError));
    }
  }
  if (saved) {
    result.sent++;
    confirmed.set(saved.id, saved.updatedAtUtc);
  }

  const noteId = saved?.id ?? entry.noteId;
  let again = false;
  await updateEntry(entry.noteId, (now) => {
    // Edited again while it was on its way: keep the newer text, as an edit of the version just saved.
    if (now.revision !== entry.revision) {
      if (!saved) return now;
      again = true;
      return { ...now, type: "update", baseUpdatedAtUtc: saved.updatedAtUtc, noteId };
    }
    // The text is done (or refused); switches waiting for the note are sent next, unless the note was never created.
    if (noSwitches(now.switches) || (!done && entry.type === "create")) return null;
    const { unsure: _unsure, ...rest } = now;
    return { ...rest, type: "switch", noteId, ...(saved ? { baseUpdatedAtUtc: saved.updatedAtUtc, changedAtUtc: saved.updatedAtUtc } : {}) };
  });
  if (again) return "again";
  return done || entry.type === "update" ? { noteId } : "skip";
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** How many notes have changes on this device that the server does not have yet. */
export function usePendingCount(): number {
  return useSyncExternalStore(subscribe, () => pendingCount, () => 0);
}
