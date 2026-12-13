import type { QueryClient, QueryKey } from "@tanstack/react-query";

// Instant start: on a device that holds a complete copy of every note (lib/noteCopy.ts), a read the copy can answer
// shows the copy's answer at once and then the server's answer, which replaces it when it arrives (stale while
// revalidate). The server is asked exactly as before (lib/offlineReads.ts `readWithCopy`, with its deadline and its
// fallback to the copy); only the wait in front of it is gone. Devices without a complete copy get no early answer, so
// they behave as before.
//
// How: the query's own fetch asks the server and, at the same time, the copy. When the copy answers first and the query
// still has nothing to show, its answer is put into the cache while the fetch goes on, so the page renders notes
// instead of a spinner (the query is no longer pending, but still fetching). The fetch's result, the server's answer,
// then replaces it like any refetch. An early answer never comes after the server's, never replaces anything already
// shown, and does not raise the offline notice: the server has not failed, it simply has not answered yet.

/** What copyFirst needs from react-query's query function context. */
export interface CopyFirstContext {
  client: QueryClient;
  queryKey: QueryKey;
}

/**
 * Runs `server` (the query's real fetch) and, when the query has nothing to show yet, also `fromCopy`; the copy's
 * answer, when it comes first, is shown until the server's arrives. `toData` turns it into the query's data (an
 * infinite list's first page into `{ pages, pageParams }`). Resolves with the server's answer, as `server` would.
 */
export async function copyFirst<T, D = T>(
  context: CopyFirstContext,
  server: () => Promise<T>,
  fromCopy: () => Promise<T | undefined>,
  toData: (value: T) => D = (value) => value as unknown as D,
): Promise<T> {
  const { client, queryKey } = context;
  if (client.getQueryData(queryKey) !== undefined) return server(); // a refresh: what is shown stays until it is done

  let answered = false;
  const answer = server(); // asked first: the copy never delays it
  void Promise.resolve()
    .then(fromCopy)
    .then(
      (value) => {
        if (value === undefined || answered) return;
        const state = client.getQueryState(queryKey);
        // Only while this fetch is still running and nothing is shown (another fetch may have answered meanwhile).
        if (!state || state.data !== undefined || state.fetchStatus === "idle") return;
        // Marked as old (updatedAt 1), so the query asks again on the next occasion if the server's answer fails.
        client.setQueryData(queryKey, toData(value), { updatedAt: 1 });
      },
      () => undefined, // the copy is only a head start: the server's answer (or its failure) is what counts
    );
  try {
    return await answer;
  } finally {
    answered = true;
  }
}

/** The data of an infinite list whose only page is `page`, loaded from the start. */
export const firstPageOnly = <P>(page: P) => ({ pages: [page], pageParams: [undefined] });
