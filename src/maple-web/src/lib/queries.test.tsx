import { QueryClient, QueryClientProvider, useQuery, type InfiniteData } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "./api";
import { queryKeys, REFRESH_WAIT_MS, useInvalidateNotes, usePatchNote } from "./queries";
import type { Note, NotePage } from "./types";

// After a save the lists are refreshed, but a read with no deadline on a network that hangs (#208) must not keep the
// save from finishing.

describe("refreshing the lists after a save", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("finishes after REFRESH_WAIT_MS even when a read under notes never answers", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    let calls = 0;
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
    const { result } = renderHook(
      () => {
        // Like the reminders: answered once, then hanging.
        useQuery({ queryKey: queryKeys.reminders, queryFn: () => (calls++ === 0 ? Promise.resolve([]) : new Promise<never>(() => undefined)) });
        return useInvalidateNotes();
      },
      { wrapper },
    );
    await waitFor(() => expect(calls).toBe(1));

    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    let done = false;
    void result.current().then(() => (done = true));
    await vi.advanceTimersByTimeAsync(REFRESH_WAIT_MS - 1);
    expect(calls).toBe(2);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(done).toBe(true);
  });

  it("finishes as soon as the lists are refreshed", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
    const { result } = renderHook(
      () => {
        useQuery({ queryKey: queryKeys.notes, queryFn: () => Promise.resolve(1) });
        return useInvalidateNotes();
      },
      { wrapper },
    );
    const started = Date.now();
    await result.current();
    expect(Date.now() - started).toBeLessThan(REFRESH_WAIT_MS);
  });
});

describe("pinning, archiving and the trash offline (#230)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const note = (id: string, changes: Partial<Note> = {}): Note => ({
    id,
    kind: "Note",
    content: id,
    isPinned: false,
    isArchived: false,
    createdAtUtc: "2026-10-01T09:00:00Z",
    updatedAtUtc: "2026-10-01T09:00:00Z",
    tags: [],
    attachments: [],
    ...changes,
  });
  const pages = (...items: Note[]): InfiniteData<NotePage> => ({ pages: [{ items, nextCursor: null }], pageParams: [undefined] });
  const ids = (data: InfiniteData<NotePage> | undefined) => data?.pages.flatMap((page) => page.items.map((item) => item.id));

  it("shows a change kept on the device at once, also in lists that cannot be read again offline", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
    const trashKey = queryKeys.noteList("trash");
    const feedKey = queryKeys.noteList("feed");
    const pinnedKey = queryKeys.noteList("pinned");
    const habitsKey = queryKeys.habits("active");
    client.setQueryData(trashKey, pages(note("a", { trashedAtUtc: "2026-10-02T09:00:00Z" }), note("b", { trashedAtUtc: "2026-10-02T08:00:00Z" })));
    client.setQueryData(feedKey, pages(note("c"), note("d")));
    client.setQueryData(pinnedKey, pages(note("e", { isPinned: true })));
    client.setQueryData(habitsKey, [note("h", { kind: "Habit" })]);
    // Offline: the lists cannot be read again (the trash is not kept on the device).
    vi.spyOn(api, "listNotes").mockRejectedValue(Object.assign(new Error("offline"), { status: 0 }));
    const patch = vi.spyOn(api, "patchNote").mockImplementation(async (_id, changes, seen) => ({
      ...seen!,
      isPinned: changes.isPinned ?? seen!.isPinned,
      isArchived: changes.isArchived ?? seen!.isArchived,
      trashedAtUtc: changes.isTrashed === false ? null : seen!.trashedAtUtc,
      pending: true,
    }));
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
    const { result } = renderHook(() => usePatchNote(), { wrapper });

    await act(() => result.current.mutateAsync({ id: "a", seen: note("a", { trashedAtUtc: "2026-10-02T09:00:00Z" }), isTrashed: false }));
    expect(ids(client.getQueryData(trashKey))).toEqual(["b"]); // restored: it leaves the trash at once
    await act(() => result.current.mutateAsync({ id: "c", seen: note("c"), isPinned: true }));
    expect(ids(client.getQueryData(feedKey))).toEqual(["d"]);
    await act(() => result.current.mutateAsync({ id: "e", seen: note("e", { isPinned: true }), isArchived: true }));
    expect(ids(client.getQueryData(pinnedKey))).toEqual([]);
    await act(() => result.current.mutateAsync({ id: "h", seen: note("h", { kind: "Habit" }), isArchived: true }));
    expect(client.getQueryData<Note[]>(habitsKey)).toEqual([]);
    expect(patch).toHaveBeenCalledTimes(4);
  });

  it("leaves the lists to the server's answer when the change was saved", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
    const feedKey = queryKeys.noteList("feed");
    client.setQueryData(feedKey, pages(note("c"), note("d")));
    vi.spyOn(api, "listNotes").mockResolvedValue({ items: [note("c"), note("d")], nextCursor: null });
    vi.spyOn(api, "patchNote").mockImplementation(async (_id, _changes, seen) => ({ ...seen!, isPinned: true }));
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
    const { result } = renderHook(() => usePatchNote(), { wrapper });
    await act(() => result.current.mutateAsync({ id: "c", seen: note("c"), isPinned: true }));
    expect(ids(client.getQueryData(feedKey))).toEqual(["c", "d"]);
  });
});
