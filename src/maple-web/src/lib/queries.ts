import { useInfiniteQuery, useMutation, useQuery, useQueryClient, type InfiniteData } from "@tanstack/react-query";
import { api } from "./api";
import { e2ee } from "./e2ee";
import { dayRange } from "./dates";
import { inState } from "./outbox";
import type { NoteChanges } from "./api";
import type { AuthStatus, Note, NoteKind, NotePage, NoteState } from "./types";

export const queryKeys = {
  status: ["auth", "status"] as const,
  notes: ["notes"] as const,
  noteList: (state: NoteState, tag?: string, q?: string, kinds: NoteKind[] = ["Note"], day?: string, label?: string) =>
    ["notes", state, tag ?? "", q ?? "", kinds.join(","), day ?? "", label ?? ""] as const,
  calendar: (month: string, kinds: NoteKind[]) => ["notes", "calendar", month, kinds.join(",")] as const,
  tags: ["tags"] as const,
  tagList: (kinds: NoteKind[]) => ["tags", kinds.join(",")] as const,
  labels: ["labels"] as const,
  labelList: (kinds: NoteKind[]) => ["labels", kinds.join(",")] as const,
  adminSettings: ["admin", "settings"] as const,
  adminUsers: ["admin", "users"] as const,
  adminAudit: (filter: string) => ["admin", "audit", filter] as const,
  encryption: ["account", "encryption"] as const,
  storage: ["notes", "storage"] as const, // under "notes", so it refreshes when notes change
  habits: (state: "active" | "archived") => ["notes", "habits", state] as const,
  budgets: (state: "active" | "archived") => ["notes", "budgets", state] as const,
  instanceStorage: ["admin", "storage"] as const,
  backup: ["admin", "backup"] as const,
  reminders: ["notes", "reminders"] as const, // under "notes": archiving or deleting a note hides its reminder
  pushDevices: ["account", "push"] as const,
  sessions: ["account", "sessions"] as const,
  signInNotices: ["account", "sign-in-notices"] as const,
};

export const PAGE_SIZE = 20;

export function useAuthStatus() {
  return useQuery({ queryKey: queryKeys.status, queryFn: api.status, staleTime: 5 * 60_000 });
}

/**
 * After signing out: switch to the sign-in screen immediately, forget every cached note and the end-to-end key of the
 * previous user, then confirm the state with the server.
 */
export function useSignedOut() {
  const client = useQueryClient();
  return () => {
    void e2ee.forget();
    client.setQueryData<AuthStatus>(queryKeys.status, (status) => (status ? { ...status, user: null } : status));
    client.removeQueries({ predicate: (query) => query.queryKey[0] !== "auth" });
    void client.invalidateQueries({ queryKey: queryKeys.status });
  };
}

/**
 * One infinitely scrolling list of notes of the given kinds, optionally of one local day or with one label (cursor
 * pagination).
 */
export function useNotes(state: NoteState, tag?: string, q?: string, kinds: NoteKind[] = ["Note"], day?: string, label?: string) {
  return useInfiniteQuery({
    queryKey: queryKeys.noteList(state, tag, q, kinds, day, label),
    queryFn: ({ pageParam }) =>
      api.listNotes({ state, tag, q, kinds, label, cursor: pageParam, limit: PAGE_SIZE, ...(day ? dayRange(day) : {}) }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
  });
}

/** Tags with how many active notes of these kinds use them. */
export function useTags(kinds: NoteKind[], enabled = true) {
  return useQuery({ queryKey: queryKeys.tagList(kinds), queryFn: () => api.listTags(kinds), staleTime: 30_000, enabled });
}

/** The account's labels, sorted by name, with how many active notes of these kinds carry each. */
export function useLabels(kinds: NoteKind[], enabled = true) {
  return useQuery({ queryKey: queryKeys.labelList(kinds), queryFn: () => api.labels.list(kinds), staleTime: 30_000, enabled });
}

/**
 * How long a save waits for the lists to refresh before it finishes anyway. Some reads under "notes" have no copy on
 * the device and no deadline (reminders), and on a network that neither answers nor fails they never finish; the
 * composer would then spin for ever although the note was saved or kept on the device. The lists still refresh when
 * the answers come.
 */
export const REFRESH_WAIT_MS = 2_000;

/** Refreshes every note list, the tag list and the label counts after a change; resolves at most REFRESH_WAIT_MS later. */
export function useInvalidateNotes() {
  const client = useQueryClient();
  return (): Promise<void> => {
    const refreshed = Promise.all([
      client.invalidateQueries({ queryKey: queryKeys.notes }),
      client.invalidateQueries({ queryKey: queryKeys.tags }),
      client.invalidateQueries({ queryKey: queryKeys.labels }),
    ]).then(() => undefined);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, REFRESH_WAIT_MS);
    });
    return Promise.race([refreshed, late]).finally(() => clearTimeout(timer));
  };
}

/** Every habit, active or archived, oldest first: the Habits page shows them all at once. */
export function useHabits(state: "active" | "archived") {
  return useQuery({
    queryKey: queryKeys.habits(state),
    queryFn: async () => {
      const habits: Note[] = [];
      let cursor: string | undefined;
      do {
        const page = await api.listNotes({ state, kinds: ["Habit"], cursor, limit: 100 });
        habits.push(...page.items);
        cursor = page.nextCursor ?? undefined;
      } while (cursor);
      return habits.sort((a, b) => Date.parse(a.createdAtUtc) - Date.parse(b.createdAtUtc) || (a.id < b.id ? -1 : 1));
    },
  });
}

/** Every budget project, active or archived, newest first. */
export function useBudgets(state: "active" | "archived") {
  return useQuery({
    queryKey: queryKeys.budgets(state),
    queryFn: async () => {
      const budgets: Note[] = [];
      let cursor: string | undefined;
      do {
        const page = await api.listNotes({ state, kinds: ["Budget"], cursor, limit: 100 });
        budgets.push(...page.items);
        cursor = page.nextCursor ?? undefined;
      } while (cursor);
      return budgets.sort((a, b) => Date.parse(b.createdAtUtc) - Date.parse(a.createdAtUtc) || (a.id < b.id ? 1 : -1));
    },
  });
}

/**
 * Pins, archives, moves to the trash, restores, moves to another kind or relabels a note. Pass the note as it was shown
 * (`seen`): pinning, archiving and the trash are then kept on this device when the server cannot be reached, and the
 * lists show the change at once, also those that cannot be read again offline (the archive, the trash).
 */
export function usePatchNote() {
  const client = useQueryClient();
  const invalidate = useInvalidateNotes();
  return useMutation({
    mutationFn: ({ id, seen, ...changes }: NoteChanges & { id: string; seen?: Note }) => api.patchNote(id, changes, seen),
    onSuccess: (note) => {
      if (note?.pending) showInLists(client, note);
      return invalidate();
    },
  });
}

const LIST_STATES: readonly string[] = ["feed", "pinned", "active", "archived", "trash"];

/**
 * Shows a note changed on this device in the lists already loaded: it leaves those it no longer belongs in and is
 * replaced in the others. Lists that can be read again then add it where it now belongs (lib/outbox.ts).
 */
function showInLists(client: ReturnType<typeof useQueryClient>, note: Note): void {
  const update = (items: Note[], state: string) =>
    items.flatMap((item) => (item.id !== note.id ? [item] : inState(note, state) ? [note] : []));
  for (const [key, data] of client.getQueriesData<unknown>({ queryKey: queryKeys.notes })) {
    const [, first, second] = key as unknown[];
    if (typeof first === "string" && LIST_STATES.includes(first) && isPages(data)) {
      client.setQueryData(key, { ...data, pages: data.pages.map((page) => ({ ...page, items: update(page.items, first) })) });
    } else if ((first === "habits" || first === "budgets") && typeof second === "string" && Array.isArray(data)) {
      client.setQueryData(key, update(data as Note[], second));
    }
  }
}

function isPages(data: unknown): data is InfiniteData<NotePage> {
  return typeof data === "object" && data !== null && Array.isArray((data as { pages?: unknown }).pages);
}

export function useDeleteNote() {
  const invalidate = useInvalidateNotes();
  return useMutation({ mutationFn: api.deleteNote, onSuccess: invalidate });
}
