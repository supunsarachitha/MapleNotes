import { ApiError } from "./apiError";
import { copyLabelsOn, copyUsable, memo, readCopy } from "./noteCopy";
import { decodeNote, readsEndToEnd } from "./noteCrypto";
import { answeredFromSavedWithin, isOffline, noteCopyAnswer, savedAnswerCount } from "./offline";
import type { LabelWire, Note } from "./types";

// Reads that the copy of every note on this device (lib/noteCopy.ts) can answer when the server cannot. The server is
// asked first, as always; with a copy on the device a read waits at most COPY_WAIT_MS (a search SEARCH_WAIT_MS) and
// then the copy answers, as it does when the request fails or a proxy answers for the server. The copy is the only
// place offline reads come from (the service worker keeps no notes since #245, only what starting the app needs).
// After a request ran out of time or failed, or the worker answered the sign-in status from its saved copy, reads go
// straight to the copy for UNREACHABLE_MS, so a cold start
// offline waits once at most, not once per list. Meanwhile the page already shows the copy's answer (answerFromCopy,
// lib/copyFirst.ts), so a person never waits on these reads; the server's answer replaces it when it comes.

/** How long a read waits for the server before the copy answers. */
export const COPY_WAIT_MS = 4_000;
/** Searches take the server longer (it scans every note). */
export const SEARCH_WAIT_MS = 10_000;
/** After a failure, how long reads use the copy without asking the server. */
export const UNREACHABLE_MS = 15_000;

let unreachableUntil = 0;
let listening = false;

/** No answer, or a proxy answering for a server it cannot reach (as `isProxyFailure` in src/sw/offline.ts). */
export function isUnreachable(status: number): boolean {
  return status === 0 || status === 502 || status === 503 || status === 504 || (status >= 520 && status <= 530);
}

/** The copy, with its notes opened (decrypted in memory for end-to-end accounts; never stored opened). */
export interface OpenedCopy {
  notes(): Promise<Note[]>;
  note(id: string): Promise<Note | null>;
  labels: LabelWire[];
  labelsOn: boolean;
}

/** Returned by a copy reader that does not hold what was asked for (the archive, the trash, an archived note). */
export const MISSING = Symbol("missing");

function open(copy: NonNullable<Awaited<ReturnType<typeof readCopy>>>): OpenedCopy {
  const keyed = readsEndToEnd() ? ":open" : ":plain";
  const openOne = (item: (typeof copy.notes)[number]) => memo(item.id, item.version + keyed, () => decodeNote(item.wire));
  return {
    notes: () => Promise.all(copy.notes.map(openOne)),
    note: async (id) => {
      const item = copy.notes.find((candidate) => candidate.id === id);
      return item ? openOne(item) : null;
    },
    labels: copy.labels,
    labelsOn: copyLabelsOn(),
  };
}

function listen(): void {
  if (listening || typeof window === "undefined") return;
  listening = true;
  window.addEventListener("online", () => {
    unreachableUntil = 0;
  });
}

/** For tests; also called when the server answers again (lib/api.ts). */
export function resetReach(): void {
  unreachableUntil = 0;
}

/** A request (a read or a save) found the server unreachable: for UNREACHABLE_MS, reads and saves do not wait for it. */
export function markUnreachable(): void {
  listen();
  unreachableUntil = Date.now() + UNREACHABLE_MS;
}

/**
 * Whether the app already knows the server cannot be reached: the offline notice shows (the browser is offline, or the
 * notes shown are saved copies), or a request found it unreachable within the last UNREACHABLE_MS. Saves that can be
 * kept on this device are then kept at once (lib/api.ts), without waiting for the server.
 */
export function serverKnownUnreachable(): boolean {
  return isOffline() || Date.now() < unreachableUntil;
}

/**
 * The copy's answer alone, to show at once while the server's is on its way (lib/copyFirst.ts): undefined when this
 * device holds no complete copy or the copy does not hold what was asked for. It does not count as being offline (no
 * offline notice): the server is still being asked.
 */
export async function answerFromCopy<T>(offline: (copy: OpenedCopy) => Promise<T | typeof MISSING>): Promise<T | undefined> {
  if (!(await copyUsable())) return undefined;
  const copy = await readCopy();
  if (!copy) return undefined;
  const answer = await offline(open(copy));
  return answer === MISSING ? undefined : answer;
}

/**
 * A read answered by the server when it can, by the copy otherwise. `online` gets the time it may take (undefined
 * when there is no copy: then it behaves exactly as before). `offline` answers from the copy, or MISSING.
 */
export async function readWithCopy<T>(
  online: (timeoutMs?: number) => Promise<T>,
  offline: (copy: OpenedCopy) => Promise<T | typeof MISSING>,
  wait = COPY_WAIT_MS,
): Promise<T> {
  if (!(await copyUsable())) return online();
  listen();

  const fromCopy = async (): Promise<T | typeof MISSING> => {
    const copy = await readCopy(); // read only now: online, the notes stay in the store
    if (!copy) return MISSING;
    const answer = await offline(open(copy));
    if (answer !== MISSING) noteCopyAnswer();
    return answer;
  };

  // Known to be unreachable: the browser is offline, a read just failed, or the service worker has just answered from
  // its saved copies (each new page learns that from its first requests, such as the sign-in status).
  if (
    (typeof navigator !== "undefined" && navigator.onLine === false) ||
    Date.now() < unreachableUntil ||
    answeredFromSavedWithin(UNREACHABLE_MS)
  ) {
    const answer = await fromCopy();
    return answer !== MISSING ? answer : online(wait);
  }

  const savedBefore = savedAnswerCount();
  let value: T;
  try {
    value = await online(wait);
  } catch (error) {
    if (!(error instanceof ApiError) || !isUnreachable(error.status)) throw error;
    markUnreachable();
    const answer = await fromCopy();
    if (answer === MISSING) throw error;
    return answer;
  }
  if (savedAnswerCount() === savedBefore) return value;
  // The worker answered from a saved copy meanwhile (the status, while starting): the server is not being reached,
  // and the copy is the better answer.
  const answer = await fromCopy();
  return answer === MISSING ? value : answer;
}
