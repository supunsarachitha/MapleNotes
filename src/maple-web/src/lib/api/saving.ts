import { ApiError } from "../apiError";
import { noteKeptChange } from "../copyFirst";
import { copyChanged } from "../noteCopy";
import { COPY_WAIT_MS, serverKnownUnreachable } from "../offlineReads";
import { hasPendingChange, keepsChanges } from "../outbox";
import { request } from "./request";

/**
 * A read the device keeps no copy of, under the note lists' query key (the reminders): refreshing the lists after a save
 * waits for it (lib/queries.ts). While the server is known to be unreachable it fails at once, otherwise after
 * COPY_WAIT_MS; the app keeps showing what it last had.
 */
export function readWithoutCopy<T>(path: string): Promise<T> {
  if (serverKnownUnreachable()) return Promise.reject(new ApiError(0, { title: "Cannot reach the server. Check your connection and try again." }));
  return request<T>("GET", path, undefined, true, true, COPY_WAIT_MS);
}

/** A save that cannot be kept here (a session that keeps no notes on the device) fails after this long. */
export const WRITE_GIVE_UP_MS = 30_000;
/** Sending a kept change gives up after this long; it stays kept and is sent again later (lib/outbox.ts). */
export const SEND_WAIT_MS = 20_000;
/** How long a change that needs the server waits for this device to send the note's kept changes first. */
export const SETTLE_WAIT_MS = 5_000;

/**
 * A save (a new note, or an edit: Home, todo lists, quick notes, ticked items, habit marks, budgets, daily notes;
 * pinning, archiving, the trash). On a device that keeps changes (a session started with "keep me signed in") it is
 * kept on this device at once (`keep`: lib/outbox.ts) and sent in the background, in the order changes were made; the
 * screen never waits for the network, and the note shows "Not saved yet" until the server has it. `keep` is null
 * where nothing can be kept; then, and in a session that keeps nothing here, the save goes to the server and fails
 * after WRITE_GIVE_UP_MS at most.
 */
export async function saveOrKeep<T>(send: (timeoutMs: number) => Promise<T>, keep: (() => Promise<T>) | null): Promise<T> {
  if (!keep || !keepsChanges()) return withDeadline(send, WRITE_GIVE_UP_MS);
  const kept = await keep();
  noteKeptChange(); // the lists refreshed after it show it from the copy at once (lib/copyFirst.ts)
  void syncNow();
  return kept;
}

/**
 * `send` with `ms` to finish. `request` cancels its fetch by then already; this also covers anything else on the way
 * (encrypting, a fetch that ignores being cancelled), so the caller is answered whatever happens.
 */
function withDeadline<T>(send: (timeoutMs: number) => Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new ApiError(0, { title: "Cannot reach the server. Check your connection and try again." })), ms);
  });
  return Promise.race([send(ms), late]).finally(() => clearTimeout(timer));
}

/** After a change this app made, the copy of every note on this device is brought up to date soon (lib/noteCopy.ts). */
export function changes<T>(value: T): T {
  copyChanged();
  return value;
}

let syncListener: (() => Promise<unknown>) | null = null;

/**
 * Asks the app to send the kept changes now (lib/outboxSync.ts registers what that does); resolves when that round
 * is done (at once when nothing is registered).
 */
export function syncNow(): Promise<void> {
  return Promise.resolve(syncListener?.()).then(
    () => undefined,
    () => undefined,
  );
}

export function onSyncRequest(listener: (() => Promise<unknown>) | null): void {
  syncListener = listener;
}

/**
 * Before a change only the server can make to a note (labels, kind, deleting it for good, a reminder): when this
 * device still keeps a change for it (a note written here may not be on the server yet), sends the kept changes first,
 * waiting SETTLE_WAIT_MS at most. The change itself then goes to the server as always.
 */
export async function settle(noteId: string): Promise<void> {
  if (!(await hasPendingChange(noteId))) return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, SETTLE_WAIT_MS);
  });
  await Promise.race([syncNow(), late]).finally(() => clearTimeout(timer));
}
