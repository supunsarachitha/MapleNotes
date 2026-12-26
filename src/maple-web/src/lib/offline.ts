import { useSyncExternalStore } from "react";

// What the page knows about being offline. The service worker answers the sign-in status (and what unlocking needs)
// from the copies it saved when the server cannot be reached (src/sw/offline.ts) and marks those answers, and the page
// answers notes from its copy of every note (lib/noteCopy.ts), so it can say that it is showing saved notes even when
// the browser believes it is online (a server that is down, a captive portal).

/** The header the service worker sets on an answer from a saved copy (OFFLINE_HEADER in src/sw/offline.ts). */
const SAVED_HEADER = "X-Maple-Offline";

/** The service worker's saved reads (DATA_CACHE in src/sw/offline.ts). */
const WORKER_READS = "maple-offline-data";

/**
 * Deletes what the service worker saved for starting the app offline (the session ended: a read got 401). The worker
 * no longer sees note reads, so the page tells it this way; the next status read would otherwise do it.
 */
export async function forgetWorkerReads(): Promise<void> {
  if (typeof caches === "undefined") return;
  await caches.delete(WORKER_READS).catch(() => false);
}

/** Opens a page from the server past the service worker (ONLINE_PARAM in src/sw/offline.ts). */
export const ONLINE_PARAM = "maple-online";

/**
 * The current page's address with ONLINE_PARAM, for "Sign in again": the server, or a sign-in page in front of it
 * (Cloudflare Access) whose session expired, answers it instead of the worker's saved copy.
 */
export function onlineAddress(location: Pick<Location, "pathname" | "search" | "hash"> = window.location): string {
  const search = new URLSearchParams(location.search);
  search.set(ONLINE_PARAM, "1");
  return `${location.pathname}?${search.toString()}${location.hash}`;
}

/** Removes ONLINE_PARAM from the address once the page has opened, so a reload goes through the worker again. */
export function dropOnlineParam(): void {
  const url = new URL(window.location.href);
  if (!url.searchParams.has(ONLINE_PARAM)) return;
  url.searchParams.delete(ONLINE_PARAM);
  window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
}

/** Whether the notes shown are saved copies while the device itself has a connection: the server did not answer. */
export function serverUnreachable(): boolean {
  return showingSaved && (typeof navigator === "undefined" || navigator.onLine !== false);
}

let showingSaved = false;
const listeners = new Set<() => void>();

function changed(): void {
  listeners.forEach((listener) => listener());
}

/**
 * A proxy's answer for the server (bad gateway, unavailable, gateway timeout, Cloudflare's 520-530), as in
 * `isProxyFailure` in src/sw/offline.ts: the server itself was not reached.
 */
function fromProxy(status: number): boolean {
  return status === 502 || status === 503 || status === 504 || (status >= 520 && status <= 530);
}

let savedAnswers = 0;
let lastSavedAt = 0;

/** How many answers from the API so far came from the service worker's saved copies (lib/offlineReads.ts compares). */
export function savedAnswerCount(): number {
  return savedAnswers;
}

/**
 * Whether the latest answer from the API was a saved copy and came within `ms`: the service worker could not reach
 * the server just now (it waits for it, so a page that has only just opened learns it from the status).
 */
export function answeredFromSavedWithin(ms: number): boolean {
  return showingSaved && Date.now() - lastSavedAt < ms;
}

/** Records that the page answered a read from the copy of every note kept on this device (lib/noteCopy.ts). */
export function noteCopyAnswer(): void {
  if (showingSaved) return;
  showingSaved = true;
  changed();
}

/** Whether an answer came from the service worker's saved copies rather than from the server. */
export function isSavedAnswer(response: Response): boolean {
  return response.headers.get(SAVED_HEADER) === "1";
}

/** Records whether the latest answer from the API came from a saved copy. */
export function noteApiResponse(response: Response): void {
  const saved = isSavedAnswer(response);
  if (saved) {
    savedAnswers++;
    lastSavedAt = Date.now();
  }
  // A proxy's error page for a request the worker keeps no copy of (reminders, for example) does not mean the server
  // answered again: with the tunnel down, it would otherwise hide the offline notice the saved notes came with.
  if (!saved && fromProxy(response.status)) return;
  if (saved === showingSaved) return;
  showingSaved = saved;
  changed();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  window.addEventListener("online", listener);
  window.addEventListener("offline", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("online", listener);
    window.removeEventListener("offline", listener);
  };
}

/** Whether the app is offline: the browser says so, or the notes shown are copies saved on this device. */
export function isOffline(): boolean {
  return showingSaved || (typeof navigator !== "undefined" && navigator.onLine === false);
}

export function useOffline(): boolean {
  return useSyncExternalStore(subscribe, isOffline, () => false);
}
