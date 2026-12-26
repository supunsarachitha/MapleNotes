import { ApiError } from "../apiError";
import { copyChanged } from "../noteCopy";
import { COPY_WAIT_MS, isUnreachable, markUnreachable, serverKnownUnreachable } from "../offlineReads";
import { keepsChanges } from "../outbox";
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

/** How long a save that can be kept on this device waits for the server; after that it is kept here (lib/outbox.ts). */
export const WRITE_WAIT_MS = 5_000;
/** A save that cannot be kept here (a session that keeps no notes on the device) fails after this long. */
export const WRITE_GIVE_UP_MS = 30_000;
/** Sending a kept change gives up after this long; it stays kept and is sent again later (lib/outbox.ts). */
export const SEND_WAIT_MS = 20_000;

/**
 * A save (a new note, or an edit: Home, todo lists, quick notes, ticked items, habit marks, daily notes; pinning,
 * archiving, the trash) that never
 * waits for ever. While the app knows the server cannot be reached (the offline notice shows, or a request just found
 * it unreachable), the change is kept on this device at once (`keep(false)`: never sent). Otherwise it is sent and
 * waits at most WRITE_WAIT_MS; with no answer by then, or an answer that the server cannot be reached, it is kept
 * (`keep(true)`: the server may have it, which the outbox recognises). `keep` is null where nothing can be kept.
 */
export async function saveOrKeep<T>(send: (timeoutMs: number) => Promise<T>, keep: ((sent: boolean) => Promise<T>) | null): Promise<T> {
  if (!keep || !keepsChanges()) return withDeadline(send, WRITE_GIVE_UP_MS);
  if (serverKnownUnreachable()) return keep(false);
  try {
    return await withDeadline(send, WRITE_WAIT_MS);
  } catch (error) {
    if (!(error instanceof ApiError) || !isUnreachable(error.status)) throw error;
    markUnreachable(); // the next saves and reads do not wait for it again
    return keep(true);
  }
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

let syncListener: (() => void) | null = null;

/** Asks the app to send the kept changes now (lib/outboxSync.ts registers what that does). */
export function syncNow(): void {
  syncListener?.();
}

export function onSyncRequest(listener: (() => void) | null): void {
  syncListener = listener;
}
