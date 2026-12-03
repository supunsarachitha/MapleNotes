import { useSyncExternalStore } from "react";
import type { LabelWire, NoteWire } from "./types";

// Keeping every note on the device (docs/architecture.md, "Keeping all notes on the device"). While the app is open
// and online, a copy of every active note (all kinds; not the archive, the trash or any file) is kept in IndexedDB,
// exactly as the server sent it, so end-to-end notes stay encrypted on the device and are opened only in memory after
// unlocking. When the server cannot be reached the note lists, notes, the calendar, tags, labels and searches are
// answered from it (lib/api.ts, lib/copyQuery.ts).
//
// The copy follows offline reading's rules: only for a session started with "keep me signed in", only while this
// device's switch is on (Settings → Offline, on unless turned off), and only for one account in one encryption mode.
// Another account, another mode, a status without "keep me signed in", a 401, a sign-out or turning the switch off
// deletes it; the service worker deletes it too when it deletes its saved reads (src/sw/offline.ts).
//
// Keeping it up to date is cheap: `GET /api/v1/notes/versions` lists every active note's version, and only notes
// whose version changed are fetched again (`POST /api/v1/notes/batch`, 100 at a time); notes no longer listed go.

export const COPY_DB = "maple-notes-copy";
const NOTES = "notes";
const META = "meta";

/** This device's switch (localStorage, like lib/appearance.ts): absent means on. */
export const COPY_SWITCH_KEY = "maple-keep-all-notes";

/** At most one automatic refresh this often; the app's own changes and coming back online refresh sooner. */
export const REFRESH_THROTTLE_MS = 60_000;
/** Refreshes while the app stays open and shown. */
export const REFRESH_EVERY_MS = 5 * 60_000;
/** Notes fetched per request. */
export const BATCH_SIZE = 100;

export interface CopyOwner {
  userId: string;
  username: string;
  mode: string;
}

export interface CopyStatus {
  /** When the copy last matched the server; null before the first complete download. */
  updatedAt: string | null;
  /** How many notes it holds. */
  count: number;
  /** Roughly how much space the notes take (the JSON the server sent). */
  bytes: number;
  /** Every note has been downloaded at least once; only then does the copy answer reads. */
  complete: boolean;
  /** Why the last refresh stopped: the device ran out of room, or another error. */
  problem: "quota" | "failed" | null;
  /** Whether the browser agreed to keep this site's data under storage pressure; null when not asked or unknown. */
  persisted: boolean | null;
}

const EMPTY_STATUS: CopyStatus = { updatedAt: null, count: 0, bytes: 0, complete: false, problem: null, persisted: null };

interface StoredNote {
  id: string;
  version: string;
  size: number;
  wire: NoteWire;
}

/** What the copy needs from the API client (lib/api.ts), kept apart so tests can drive it. */
export interface CopyFetcher {
  versions(): Promise<Array<{ id: string; version: string }>>;
  batch(ids: string[]): Promise<NoteWire[]>;
  labels(): Promise<LabelWire[]>;
}

// ---- The switch ----------------------------------------------------------------------------------------------------

function readSwitch(): boolean {
  try {
    return localStorage.getItem(COPY_SWITCH_KEY) !== "off";
  } catch {
    return true;
  }
}

/** Whether this device's switch is on (it is unless turned off). */
export function copySwitchOn(): boolean {
  return readSwitch();
}

// ---- Who the copy is for -------------------------------------------------------------------------------------------

interface Target {
  owner: CopyOwner;
  /** The session was started with "keep me signed in". */
  persistent: boolean;
  /** The account has labels turned on (labels set to hide notes then keep them out of Home and Quick notes). */
  labelsOn: boolean;
}

let target: Target | null = null;
/** Grows with every deletion, so a refresh that was under way when the copy was deleted writes nothing more. */
let generation = 0;
let status: CopyStatus = EMPTY_STATUS;
let refreshing = false;
const listeners = new Set<() => void>();

/** Notes as stored, held in memory once read (ciphertext for end-to-end notes, like the store). */
let loaded: Map<string, StoredNote> | null = null;
let loadedLabels: LabelWire[] | null = null;

function changed(): void {
  listeners.forEach((listener) => listener());
}

const sameOwner = (a: CopyOwner | null | undefined, b: CopyOwner | null | undefined) =>
  !!a && !!b && a.userId === b.userId && a.username === b.username && a.mode === b.mode;

/** Whether the copy is kept on this device for the signed-in account. */
export function copyActive(): boolean {
  return target !== null && target.persistent && readSwitch();
}

/** Whether this session could keep the copy at all (started with "keep me signed in"), whatever the switch says. */
export function copyAvailable(): boolean {
  return target?.persistent === true;
}

export function copyLabelsOn(): boolean {
  return target?.labelsOn === true;
}

let applied = "";

/**
 * Called by the app while rendering with the signed-in account (null when signed out); idempotent. A session that may
 * not keep the copy, or another account or mode than the copy's, deletes it.
 */
export function setCopyOwner(next: (CopyOwner & { persistent: boolean; labelsOn: boolean }) | null): void {
  const key = next ? `${next.userId}|${next.username}|${next.mode}|${next.persistent}|${next.labelsOn}|${readSwitch()}` : "";
  if (key === applied) return;
  applied = key;
  const previous = target;
  target = next
    ? { owner: { userId: next.userId, username: next.username, mode: next.mode }, persistent: next.persistent, labelsOn: next.labelsOn }
    : null;
  if (!next) return; // signed out: the sign-out itself deletes the copy, and the next account's start checks the owner
  if (!copyActive()) {
    void forgetCopy();
    return;
  }
  if (previous && !sameOwner(previous.owner, target!.owner)) {
    // Another account or mode: start again, without waiting for the next refresh.
    void forgetCopy().then(copyChanged);
    return;
  }
  void loadStatus();
}

// ---- IndexedDB -----------------------------------------------------------------------------------------------------

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(COPY_DB, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(NOTES, { keyPath: "id" });
      request.result.createObjectStore(META);
    };
    request.onsuccess = () => {
      // The service worker deletes the database when the session ends: let it.
      request.result.onversionchange = () => request.result.close();
      resolve(request.result);
    };
    request.onerror = () => reject(request.error ?? new Error("IndexedDB is unavailable."));
    request.onblocked = () => reject(new Error("The saved notes are busy."));
  });
}

function done(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error ?? new Error("IndexedDB request failed."));
    transaction.onabort = () => reject(transaction.error ?? new DOMException("Aborted", "AbortError"));
  });
}

function result<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("IndexedDB request failed."));
  });
}

async function readMeta(): Promise<{ owner: CopyOwner | null; status: CopyStatus; labels: LabelWire[] }> {
  const db = await openDatabase();
  try {
    const transaction = db.transaction(META, "readonly");
    const store = transaction.objectStore(META);
    const [owner, saved, labels] = await Promise.all([
      result(store.get("owner") as IDBRequest<CopyOwner | undefined>),
      result(store.get("status") as IDBRequest<CopyStatus | undefined>),
      result(store.get("labels") as IDBRequest<LabelWire[] | undefined>),
    ]);
    return { owner: owner ?? null, status: { ...EMPTY_STATUS, ...saved }, labels: labels ?? [] };
  } finally {
    db.close();
  }
}

/**
 * Writes to the store only while it still belongs to `owner` and nothing was deleted since `startedIn`: otherwise the
 * transaction is abandoned and nothing changes (a sign-out while a refresh was under way).
 */
async function writeFor(
  owner: CopyOwner,
  startedIn: number,
  action: (notes: IDBObjectStore, meta: IDBObjectStore) => void,
): Promise<boolean> {
  if (startedIn !== generation) return false;
  const db = await openDatabase();
  try {
    const transaction = db.transaction([NOTES, META], "readwrite");
    const meta = transaction.objectStore(META);
    const finished = done(transaction);
    let allowed = false;
    // Checked and written inside one transaction, in the request's own callback, so nothing can come in between.
    const check = meta.get("owner") as IDBRequest<CopyOwner | undefined>;
    check.onsuccess = () => {
      if (!sameOwner(check.result, owner) || startedIn !== generation) {
        transaction.abort();
        return;
      }
      allowed = true;
      action(transaction.objectStore(NOTES), meta);
    };
    await finished.catch((error: unknown) => {
      if (allowed) throw error;
    });
    return allowed;
  } finally {
    db.close();
  }
}

/** Deletes the copy from this device (the switch turned off, signing out, another account, a 401). */
export async function forgetCopy(): Promise<void> {
  generation++;
  lastRun = 0; // a new copy starts downloading at once, not after the throttle
  loaded = null;
  loadedLabels = null;
  decodedMemo.clear();
  status = EMPTY_STATUS;
  changed();
  if (typeof indexedDB === "undefined") return;
  await new Promise<void>((resolve) => {
    const request = indexedDB.deleteDatabase(COPY_DB);
    request.onsuccess = () => resolve();
    request.onerror = () => resolve();
    request.onblocked = () => resolve(); // finishes once the other connection closes (onversionchange)
  });
}

/** Turns this device's switch on or off; off deletes the copy at once. */
export async function setCopySwitch(on: boolean): Promise<void> {
  try {
    if (on) localStorage.removeItem(COPY_SWITCH_KEY);
    else localStorage.setItem(COPY_SWITCH_KEY, "off");
  } catch {
    // private mode without storage: the switch only lasts while the app is open
  }
  applied = "";
  if (!on) await forgetCopy();
  changed();
}

/** The generation whose status was read from the store (or written by a refresh); -1 before that. */
let statusFor = -1;

async function loadStatus(): Promise<void> {
  if (!copyActive() || typeof indexedDB === "undefined") return;
  const startedIn = generation;
  try {
    const meta = await readMeta();
    if (startedIn !== generation) return;
    if (meta.owner && !sameOwner(meta.owner, target?.owner)) {
      await forgetCopy();
      return;
    }
    status = meta.owner ? meta.status : EMPTY_STATUS;
    statusFor = startedIn;
    changed();
  } catch {
    // no IndexedDB here: nothing is kept
  }
}

/**
 * Whether the copy can answer reads: this device keeps it for the signed-in account and it was downloaded completely
 * once. Reads only the store's small status, not the notes.
 */
export async function copyUsable(): Promise<boolean> {
  if (!copyActive()) return false;
  if (statusFor !== generation) await loadStatus();
  return statusFor === generation && status.complete;
}

// ---- Reading -------------------------------------------------------------------------------------------------------

/** Plain notes opened from the copy, in memory only, keyed by note ID and version. */
const decodedMemo = new Map<string, { version: string; value: unknown }>();

/** Remembers an opened note so a search over every note does not decrypt them all again; memory only. */
export function memo<T>(id: string, version: string, open: () => Promise<T>): Promise<T> {
  const known = decodedMemo.get(id);
  if (known && known.version === version) return Promise.resolve(known.value as T);
  return open().then((value) => {
    decodedMemo.set(id, { version, value });
    return value;
  });
}

/** Clears the opened notes, e.g. when the end-to-end key goes away. */
export function forgetOpenedNotes(): void {
  decodedMemo.clear();
}

export interface CopySnapshot {
  notes: Array<{ id: string; version: string; wire: NoteWire }>;
  labels: LabelWire[];
}

/** The copy, when this device keeps a complete one for the signed-in account; null otherwise. */
export async function readCopy(): Promise<CopySnapshot | null> {
  if (!(await copyUsable()) || typeof indexedDB === "undefined") return null;
  try {
    if (!loaded) {
      const startedIn = generation;
      const meta = await readMeta();
      if (!sameOwner(meta.owner, target?.owner) || !meta.status.complete) return null;
      const db = await openDatabase();
      let all: StoredNote[];
      try {
        all = await result(db.transaction(NOTES, "readonly").objectStore(NOTES).getAll() as IDBRequest<StoredNote[]>);
      } finally {
        db.close();
      }
      if (startedIn !== generation) return null;
      loaded = new Map(all.map((note) => [note.id, note]));
      loadedLabels = meta.labels;
      status = meta.status;
    }
    if (!status.complete) return null;
    return { notes: [...loaded.values()], labels: loadedLabels ?? [] };
  } catch {
    return null;
  }
}

// ---- Keeping it up to date -----------------------------------------------------------------------------------------

let lastRun = 0;
let running: Promise<void> | null = null;
let again = false;

const isQuotaError = (error: unknown) =>
  error instanceof DOMException && (error.name === "QuotaExceededError" || error.name === "NS_ERROR_DOM_QUOTA_REACHED");

/** Asks the browser once to keep this site's data under storage pressure (Safari otherwise clears it after a while). */
async function askToPersist(): Promise<boolean | null> {
  try {
    if (!navigator.storage?.persist) return null;
    return (await navigator.storage.persisted?.()) || (await navigator.storage.persist());
  } catch {
    return null;
  }
}

/**
 * Brings the copy up to date: one request for every note's version, then only the notes that changed. At most once per
 * REFRESH_THROTTLE_MS unless `force`; one run at a time (a request during a run runs once more after it).
 */
export function refreshCopy(fetcher: CopyFetcher, options: { force?: boolean } = {}): Promise<void> {
  if (!copyActive()) return Promise.resolve();
  if (running) {
    if (options.force) again = true;
    return running;
  }
  if (!options.force && Date.now() - lastRun < REFRESH_THROTTLE_MS) return Promise.resolve();
  running = (async () => {
    do {
      again = false;
      lastRun = Date.now();
      refreshing = true;
      changed();
      try {
        await refresh(fetcher).catch(() => undefined);
      } finally {
        refreshing = false;
        changed();
      }
    } while (again && copyActive());
  })().finally(() => {
    running = null;
  });
  return running;
}

/** Error of a refresh that found the session ended: the copy is deleted. */
function sessionEnded(error: unknown): boolean {
  return (error as { status?: unknown } | null)?.status === 401;
}

async function refresh(fetcher: CopyFetcher): Promise<void> {
  const owner = target?.owner;
  if (!owner || !copyActive()) return;
  const startedIn = generation;
  let meta = await readMeta();
  if (meta.owner && !sameOwner(meta.owner, owner)) {
    await forgetCopy();
    return refresh(fetcher);
  }
  if (!meta.owner) {
    const persisted = await askToPersist();
    if (startedIn !== generation) return;
    const db = await openDatabase();
    try {
      const transaction = db.transaction(META, "readwrite");
      transaction.objectStore(META).put(owner, "owner");
      transaction.objectStore(META).put({ ...EMPTY_STATUS, persisted }, "status");
      await done(transaction);
    } finally {
      db.close();
    }
    meta = { owner, status: { ...EMPTY_STATUS, persisted }, labels: [] };
  }

  const known = new Map<string, { version: string; size: number }>();
  {
    const db = await openDatabase();
    try {
      const all = await result(db.transaction(NOTES, "readonly").objectStore(NOTES).getAll() as IDBRequest<StoredNote[]>);
      for (const note of all) known.set(note.id, { version: note.version, size: note.size });
    } finally {
      db.close();
    }
  }

  const save = (nextStatus: CopyStatus, extra?: (notes: IDBObjectStore, metaStore: IDBObjectStore) => void) =>
    writeFor(owner, startedIn, (notes, metaStore) => {
      extra?.(notes, metaStore);
      metaStore.put(nextStatus, "status");
    });

  let current: CopyStatus = meta.status;
  try {
    const [versions, labels] = await Promise.all([fetcher.versions(), fetcher.labels()]);
    const wanted = new Map(versions.map((item) => [item.id, item.version]));
    const gone = [...known.keys()].filter((id) => !wanted.has(id));
    const stale = versions.filter((item) => known.get(item.id)?.version !== item.version).map((item) => item.id);
    for (const id of gone) known.delete(id);
    let waiting = 0;
    const totals = () => ({ count: known.size, bytes: [...known.values()].reduce((sum, note) => sum + note.size, 0) });

    if (
      !(await save({ ...current, ...totals() }, (notes, metaStore) => {
        for (const id of gone) notes.delete(id);
        metaStore.put(labels, "labels");
      }))
    )
      return;
    for (const id of gone) loaded?.delete(id);
    loadedLabels = labels;

    for (let start = 0; start < stale.length; start += BATCH_SIZE) {
      const ids = stale.slice(start, start + BATCH_SIZE);
      const fetched = (await fetcher.batch(ids)).filter((wire) => wanted.has(wire.id) && !wire.isArchived && !wire.trashedAtUtc);
      // While an account's notes are being converted to end-to-end encryption, the ones not converted yet still come
      // as plain text: they are not kept (the copy must never hold plain text of an end-to-end account) and the copy is
      // not complete until they are.
      const wires = owner.mode === "EndToEnd" ? fetched.filter((wire) => wire.encryptedContent || wire.content === null) : fetched;
      waiting += fetched.length - wires.length;
      const rows: StoredNote[] = wires.map((wire) => ({
        id: wire.id,
        version: wanted.get(wire.id)!,
        size: JSON.stringify(wire).length,
        wire,
      }));
      // Notes asked for that did not come back were archived or deleted in between: drop them; the next refresh agrees.
      const missing = ids.filter((id) => !rows.some((row) => row.id === id) && !fetched.some((wire) => wire.id === id));
      for (const row of rows) known.set(row.id, { version: row.version, size: row.size });
      for (const id of missing) known.delete(id);
      current = { ...current, ...totals(), problem: null };
      if (
        !(await save(current, (notes) => {
          for (const row of rows) notes.put(row);
          for (const id of missing) notes.delete(id);
        }))
      )
        return;
      for (const row of rows) loaded?.set(row.id, row);
      for (const id of missing) loaded?.delete(id);
      if (startedIn === generation) status = current;
      changed();
    }

    if (waiting > 0) {
      // Some notes are still being converted; their conversion calls copyChanged, which refreshes again.
      current = { ...current, ...totals(), problem: null };
      if (await save(current)) status = current;
      return;
    }
    current = { ...current, ...totals(), complete: true, updatedAt: new Date().toISOString(), problem: null };
    if (await save(current)) {
      status = current;
      statusFor = startedIn;
    }
  } catch (error) {
    if (sessionEnded(error)) {
      await forgetCopy();
      return;
    }
    current = { ...current, problem: isQuotaError(error) ? "quota" : "failed" };
    await save(current).catch(() => undefined);
    if (startedIn === generation) status = current;
  } finally {
    changed();
  }
}

let changeListener: (() => void) | null = null;

/** Tells the app that it changed notes, so the copy is brought up to date soon (lib/noteCopySync.ts listens). */
export function copyChanged(): void {
  changeListener?.();
}

export function onCopyChange(listener: (() => void) | null): void {
  changeListener = listener;
}

// ---- What Settings shows -------------------------------------------------------------------------------------------

export interface CopyState extends CopyStatus {
  active: boolean;
  available: boolean;
  refreshing: boolean;
}

let snapshot: CopyState | null = null;

function getState(): CopyState {
  const next: CopyState = { ...status, active: copyActive(), available: copyAvailable(), refreshing };
  if (snapshot && JSON.stringify(snapshot) === JSON.stringify(next)) return snapshot;
  snapshot = next;
  return next;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useCopyState(): CopyState {
  return useSyncExternalStore(subscribe, getState, getState);
}

/** For tests: forget everything held in memory. */
export function resetCopyForTests(): void {
  target = null;
  applied = "";
  loaded = null;
  loadedLabels = null;
  decodedMemo.clear();
  status = EMPTY_STATUS;
  statusFor = -1;
  lastRun = 0;
  running = null;
  again = false;
  snapshot = null;
}
