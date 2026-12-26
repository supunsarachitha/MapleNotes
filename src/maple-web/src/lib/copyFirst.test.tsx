import "fake-indexeddb/auto";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { render, renderHook, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import v from "../crypto/test-vectors.json";
import { NoteList } from "../components/NoteList";
import { onScreen } from "../test/viewport";
import { api, refreshAntiforgeryToken } from "./api";
import { copyFirst, noteKeptChange } from "./copyFirst";
import { forgetCopy, refreshCopy, resetCopyForTests, setCopyOwner, type CopyFetcher } from "./noteCopy";
import { setContentSession } from "./noteCrypto";
import { isOffline, noteApiResponse } from "./offline";
import { resetReach } from "./offlineReads";
import { forgetPendingChanges, keepEdit, setOutboxOwner } from "./outbox";
import { useNotes } from "./queries";
import type { LabelWire, Note, NotePage, NoteWire } from "./types";

// Instant start (#229): with a complete copy of every note on the device, reads show the copy's answer at once and the
// server's answer replaces it when it comes; without one, nothing changes.

const userId = v.ids.userId;
const owner = { userId, username: "maple", mode: "AtRest", persistent: true, labelsOn: true };
const id = (n: number) => `0192f3a2-0000-7abc-8def-${String(n).padStart(12, "0")}`;

function wire(n: number, content: string, extra: Partial<NoteWire> = {}): NoteWire {
  const created = new Date(Date.UTC(2026, 9, 1) + n * 60_000).toISOString();
  return {
    id: id(n),
    kind: "Note",
    content,
    isPinned: false,
    isArchived: false,
    createdAtUtc: created,
    updatedAtUtc: created,
    tags: [...content.matchAll(/#(\w+)/g)].map((m) => m[1]!),
    attachments: [],
    labelIds: [],
    ...extra,
  };
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

async function keep(notes: NoteWire[]) {
  const labels: LabelWire[] = [{ id: "l1", name: "Work", color: "Blue", noteCount: 0 }];
  const fetcher: CopyFetcher = {
    versions: async () => notes.map((note) => ({ id: note.id, version: "1" })),
    batch: async (ids) => notes.filter((note) => ids.includes(note.id)),
    labels: async () => labels,
  };
  setCopyOwner(owner);
  await refreshCopy(fetcher, { force: true });
}

/** A promise with its resolve function, for a server that answers when the test says so. */
function later<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => (resolve = done));
  return { promise, resolve };
}

const page = (items: Note[], nextCursor: string | null = null): NotePage => ({ items, nextCursor });
const note = (content: string, n = 1) => ({ ...wire(n, content), tags: [] }) as Note;

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(async () => {
  resetCopyForTests();
  resetReach();
  await forgetCopy();
  setContentSession({ userId, mode: "AtRest", keys: null });
  setOutboxOwner({ userId, keepsNotes: true });
  await forgetPendingChanges();
  noteApiResponse(new Response(null)); // online
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockResolvedValueOnce(json({ token: "token-1", headerName: "X-XSRF-TOKEN" }));
  await refreshAntiforgeryToken();
  fetchMock.mockReset();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function wrapper(client: QueryClient) {
  return ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

const newClient = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });

describe("the copy's answers (api.fromCopy)", () => {
  it("answer every read the copy holds without asking the server, with changes not sent yet, and without the offline notice", async () => {
    await keep([wire(1, "Old #trip"), wire(2, "Groceries", { kind: "Todo" }), wire(3, "Newest", { dailyDate: "2026-10-01" })]);
    await keepEdit((await api.fromCopy.note(id(1)))!, "Old #trip, edited here", []);

    const feed = (await api.fromCopy.listNotes({ state: "feed" }))!;
    expect(feed.items.map((item) => item.content)).toEqual(["Newest", "Old #trip, edited here"]);
    expect(feed.items[1]!.pending).toBe(true);
    expect((await api.fromCopy.listNotes({ state: "active", q: "trip" }))!.items).toHaveLength(1);
    expect((await api.fromCopy.dailyNote("2026-10-01"))?.content).toBe("Newest");
    expect(await api.fromCopy.dailyNote("2026-10-02")).toBeNull(); // the copy knows the day has none
    expect(await api.fromCopy.listTags()).toEqual([{ name: "trip", noteCount: 1 }]);
    expect((await api.fromCopy.labels())!.map((label) => label.name)).toEqual(["Work"]);
    expect(await api.fromCopy.calendar("2026-10-01", "2026-10-31", "UTC", ["Note"])).toEqual([{ date: "2026-10-01", count: 2 }]);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(isOffline()).toBe(false);
  });

  it("have no answer for what the copy does not hold, nor on a device without a complete copy", async () => {
    await keep([wire(1, "Kept")]);
    expect(await api.fromCopy.listNotes({ state: "archived" })).toBeUndefined();
    expect(await api.fromCopy.listNotes({ state: "trash" })).toBeUndefined();
    expect(await api.fromCopy.note(id(9))).toBeUndefined();

    await forgetCopy();
    expect(await api.fromCopy.listNotes({ state: "feed" })).toBeUndefined();
    expect(await api.fromCopy.note(id(1))).toBeUndefined();
    expect(await api.fromCopy.listTags()).toBeUndefined();
  });
});

describe("copyFirst", () => {
  it("shows the copy's answer while the server's is on its way, then the server's", async () => {
    const client = newClient();
    const server = later<string>();
    const { result } = renderHook(
      () =>
        useQuery({
          queryKey: ["notes", "x"],
          queryFn: (context) =>
            copyFirst(
              context,
              () => server.promise,
              async () => "copy",
            ),
        }),
      { wrapper: wrapper(client) },
    );
    await waitFor(() => expect(result.current.data).toBe("copy"));
    expect(result.current.isPending).toBe(false);
    expect(result.current.isFetching).toBe(true); // still asking the server
    expect(result.current.isStale).toBe(true);

    server.resolve("server");
    await waitFor(() => expect(result.current.data).toBe("server"));
    expect(result.current.isFetching).toBe(false);
  });

  it("never lets a late copy replace the server's answer", async () => {
    const client = newClient();
    const copy = later<string | undefined>();
    const { result } = renderHook(
      () =>
        useQuery({
          queryKey: ["notes", "x"],
          queryFn: (context) =>
            copyFirst(
              context,
              async () => "server",
              () => copy.promise,
            ),
        }),
      { wrapper: wrapper(client) },
    );
    await waitFor(() => expect(result.current.data).toBe("server"));
    copy.resolve("copy");
    await new Promise((done) => setTimeout(done, 20));
    expect(result.current.data).toBe("server");
  });

  it("keeps what is already shown during a refresh, and does not read the copy then", async () => {
    const client = newClient();
    const fromCopy = vi.fn(async () => "copy");
    let answer = "first";
    const { result } = renderHook(
      () => useQuery({ queryKey: ["notes", "x"], queryFn: (context) => copyFirst(context, async () => answer, fromCopy) }),
      { wrapper: wrapper(client) },
    );
    await waitFor(() => expect(result.current.data).toBe("first"));
    fromCopy.mockClear();
    answer = "second";
    await client.invalidateQueries({ queryKey: ["notes"] });
    await waitFor(() => expect(result.current.data).toBe("second"));
    expect(fromCopy).not.toHaveBeenCalled();
  });

  it("waits for the server as before when the copy has no answer, or fails", async () => {
    const client = newClient();
    const server = later<string>();
    const { result } = renderHook(
      () => ({
        none: useQuery({
          queryKey: ["a"],
          queryFn: (context) =>
            copyFirst(
              context,
              () => server.promise,
              async () => undefined,
            ),
        }),
        broken: useQuery({
          queryKey: ["b"],
          queryFn: (context) =>
            copyFirst(
              context,
              () => server.promise,
              () => {
                throw new Error("no IndexedDB");
              },
            ),
        }),
      }),
      { wrapper: wrapper(client) },
    );
    await new Promise((done) => setTimeout(done, 20));
    expect(result.current.none.isPending).toBe(true);
    expect(result.current.broken.isPending).toBe(true);
    server.resolve("server");
    await waitFor(() => expect(result.current.none.data).toBe("server"));
    expect(result.current.broken.data).toBe("server");
  });
});

describe("note lists start from the copy", () => {
  it("show the copy's first page at once, then the server's, with no offline notice", async () => {
    await keep([wire(1, "From the copy")]);
    const server = later<Response>();
    fetchMock.mockImplementation(() => server.promise);

    const { result } = renderHook(() => useNotes("feed"), { wrapper: wrapper(newClient()) });
    await waitFor(() => expect(result.current.data?.pages[0]!.items.map((item) => item.content)).toEqual(["From the copy"]));
    expect(isOffline()).toBe(false);

    server.resolve(json({ items: [wire(1, "From the copy, edited on another device"), wire(2, "New on the server")], nextCursor: null }));
    await waitFor(() =>
      expect(result.current.data?.pages[0]!.items.map((item) => item.content)).toEqual([
        "From the copy, edited on another device",
        "New on the server",
      ]),
    );
    expect(result.current.data?.pages).toHaveLength(1);
    expect(isOffline()).toBe(false);
  });

  it("ask for the next page only once the server's first page is in, with the server's cursor", async () => {
    onScreen(); // the end of the list is in view at once
    const server = later<NotePage>();
    const listNotes = vi
      .spyOn(api, "listNotes")
      .mockImplementation((params) => (params.cursor ? Promise.resolve(page([note("Second page", 5)])) : server.promise));
    vi.spyOn(api.fromCopy, "listNotes").mockResolvedValue(page([note("Copy")], "copy-cursor"));

    render(<NoteList state="feed" renderNote={(item) => <p>{item.content}</p>} showEndMarker={false} />, { wrapper: wrapper(newClient()) });
    expect(await screen.findByText("Copy")).toBeInTheDocument();
    await new Promise((done) => setTimeout(done, 20));
    expect(listNotes).toHaveBeenCalledTimes(1); // not the copy's next page while the server's first is on its way

    server.resolve(page([note("Server")], "server-cursor"));
    expect(await screen.findByText("Second page")).toBeInTheDocument();
    expect(screen.getByText("Server")).toBeInTheDocument();
    expect(screen.queryByText("Copy")).toBeNull();
    expect(listNotes.mock.calls.map(([params]) => params.cursor)).toEqual([undefined, "server-cursor"]);
  });

  it("behave as before without a copy: a spinner until the server answers", async () => {
    const server = later<Response>();
    fetchMock.mockImplementation(() => server.promise);
    const { result } = renderHook(() => useNotes("feed"), { wrapper: wrapper(newClient()) });
    await new Promise((done) => setTimeout(done, 20));
    expect(result.current.isPending).toBe(true);
    server.resolve(json({ items: [wire(1, "Server")], nextCursor: null }));
    await waitFor(() => expect(result.current.data?.pages[0]!.items.map((item) => item.content)).toEqual(["Server"]));
  });
});

describe("refreshing after a change kept on this device (#245)", () => {
  it("shows the copy's answer at once instead of waiting for the server, and the server's when it comes", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const queryKey = ["notes", "feed"];
    client.setQueryData(queryKey, ["before"]);
    const server = later<string[]>();
    const run = (fromCopy: string[]) =>
      copyFirst(
        { client, queryKey },
        () => server.promise,
        async () => fromCopy,
      );

    // An ordinary refresh keeps what is shown until the server answers.
    const plain = client.fetchQuery({ queryKey, queryFn: () => run(["copy"]), staleTime: 0 });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(client.getQueryData(queryKey)).toEqual(["before"]);
    server.resolve(["server"]);
    await plain;

    noteKeptChange();
    const next = later<string[]>();
    const kept = client.fetchQuery({
      queryKey,
      queryFn: () =>
        copyFirst(
          { client, queryKey },
          () => next.promise,
          async () => ["copy with the kept note"],
        ),
      staleTime: 0,
    });
    await waitFor(() => expect(client.getQueryData(queryKey)).toEqual(["copy with the kept note"]));
    next.resolve(["server with the note"]);
    await kept;
    expect(client.getQueryData(queryKey)).toEqual(["server with the note"]);
  });
});
