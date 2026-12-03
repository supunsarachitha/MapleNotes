// @vitest-environment node
import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { encryptNote } from "../crypto/content";
import { importDataKey, type DataKeys } from "../crypto/datakey";
import { fromBase64, toBase64 } from "../crypto/encoding";
import v from "../crypto/test-vectors.json";
import { api, refreshAntiforgeryToken } from "./api";
import {
  COPY_DB,
  forgetCopy,
  readCopy,
  refreshCopy,
  resetCopyForTests,
  setCopyOwner,
  setCopySwitch,
  useCopyState,
  type CopyFetcher,
} from "./noteCopy";
import { setContentSession } from "./noteCrypto";
import { isOffline, noteApiResponse } from "./offline";
import { COPY_WAIT_MS, resetReach, UNREACHABLE_MS } from "./offlineReads";
import { forgetPendingChanges, keepEdit, setOutboxOwner } from "./outbox";
import type { LabelWire, NoteWire } from "./types";
import { NOTE_COPY_DB } from "../sw/offline";

// Keeping every note on the device: what is downloaded and kept, for whom, when it is deleted, and how the app's reads
// fall back to it when the server cannot be reached.

const userId = v.ids.userId;
const owner = { userId, username: "maple", mode: "AtRest", persistent: true, labelsOn: true };

function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...headers } });
}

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

/** A fake server for the copy: notes by ID with versions, counting what was fetched. */
function server(initial: NoteWire[]) {
  const notes = new Map(initial.map((note) => [note.id, { note, version: "1" }]));
  const fetched: string[][] = [];
  const labels: LabelWire[] = [{ id: "l1", name: "Work", color: "Blue", noteCount: 0 }];
  const fetcher: CopyFetcher = {
    versions: vi.fn(async () => [...notes.values()].map(({ note, version }) => ({ id: note.id, version }))),
    batch: vi.fn(async (ids: string[]) => {
      fetched.push(ids);
      return ids.flatMap((wanted) => (notes.has(wanted) ? [notes.get(wanted)!.note] : []));
    }),
    labels: vi.fn(async () => labels),
  };
  return {
    fetcher,
    fetched,
    edit(note: NoteWire) {
      const known = notes.get(note.id);
      notes.set(note.id, { note, version: String(Number(known?.version ?? "0") + 1) });
    },
    remove(noteId: string) {
      notes.delete(noteId);
    },
  };
}

async function rawCopy(): Promise<string> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(COPY_DB, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore("notes", { keyPath: "id" });
      request.result.createObjectStore("meta");
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  const all = await new Promise<unknown[]>((resolve) => {
    const request = db.transaction("notes").objectStore("notes").getAll();
    request.onsuccess = () => resolve(request.result);
  });
  db.close();
  return JSON.stringify(all);
}

const storage = new Map<string, string>();

beforeEach(async () => {
  storage.clear();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  });
  resetCopyForTests();
  resetReach();
  await forgetCopy();
  setContentSession({ userId, mode: "AtRest", keys: null });
  setOutboxOwner({ userId, keepsNotes: true });
  await forgetPendingChanges();
  noteApiResponse(new Response(null)); // online again
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("keeping every note on the device", () => {
  it("is the database the service worker deletes", () => {
    expect(NOTE_COPY_DB).toBe(COPY_DB);
  });

  it("downloads every active note in batches, then only what changed", async () => {
    const notes = Array.from({ length: 150 }, (_, n) => wire(n + 1, `Note ${n + 1}`));
    const fake = server(notes);
    setCopyOwner(owner);

    await refreshCopy(fake.fetcher, { force: true });
    expect(fake.fetched.map((ids) => ids.length)).toEqual([100, 50]);
    const copy = await readCopy();
    expect(copy?.notes).toHaveLength(150);

    fake.edit(wire(3, "Note 3, edited"));
    fake.remove(id(4));
    fake.fetched.length = 0;
    await refreshCopy(fake.fetcher, { force: true });
    expect(fake.fetched).toEqual([[id(3)]]);
    const after = await readCopy();
    expect(after?.notes).toHaveLength(149);
    expect(after?.notes.find((note) => note.id === id(3))?.wire.content).toBe("Note 3, edited");
    expect(after?.labels.map((label) => label.name)).toEqual(["Work"]);
  });

  it("refreshes at most once a minute on its own", async () => {
    const fake = server([wire(1, "One")]);
    setCopyOwner(owner);
    await refreshCopy(fake.fetcher);
    await refreshCopy(fake.fetcher);
    expect(fake.fetcher.versions).toHaveBeenCalledTimes(1);
    await refreshCopy(fake.fetcher, { force: true });
    expect(fake.fetcher.versions).toHaveBeenCalledTimes(2);
  });

  it("keeps nothing for a session without keep me signed in, or with the switch off", async () => {
    const fake = server([wire(1, "One")]);
    setCopyOwner({ ...owner, persistent: false });
    await refreshCopy(fake.fetcher, { force: true });
    expect(fake.fetcher.versions).not.toHaveBeenCalled();

    setCopyOwner(owner);
    await refreshCopy(fake.fetcher, { force: true });
    expect(await readCopy()).not.toBeNull();

    await setCopySwitch(false);
    setCopyOwner(owner);
    expect(await readCopy()).toBeNull();
    expect(await rawCopy()).toBe("[]");
    await refreshCopy(fake.fetcher, { force: true });
    expect(fake.fetcher.versions).toHaveBeenCalledTimes(1);
  });

  it("is deleted for another account or another encryption mode", async () => {
    const fake = server([wire(1, "Mine")]);
    setCopyOwner(owner);
    await refreshCopy(fake.fetcher, { force: true });

    setCopyOwner({ ...owner, mode: "EndToEnd" });
    await vi.waitFor(async () => expect(await rawCopy()).toBe("[]"));
    expect(await readCopy()).toBeNull();

    setCopyOwner(owner);
    await refreshCopy(fake.fetcher, { force: true });
    resetCopyForTests(); // a new visit, by someone else
    setCopyOwner({ ...owner, userId: "someone-else" });
    await vi.waitFor(async () => expect(await rawCopy()).toBe("[]"));
  });

  it("is deleted when the session has ended (401) and when signing out", async () => {
    const fake = server([wire(1, "Mine")]);
    setCopyOwner(owner);
    await refreshCopy(fake.fetcher, { force: true });
    vi.mocked(fake.fetcher.versions).mockRejectedValueOnce(Object.assign(new Error("Signed out"), { status: 401 }));
    await refreshCopy(fake.fetcher, { force: true });
    expect(await rawCopy()).toBe("[]");

    await refreshCopy(fake.fetcher, { force: true });
    expect(await readCopy()).not.toBeNull();
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchMock);
    await api.logout().catch(() => undefined);
    expect(await rawCopy()).toBe("[]");
  });

  it("never keeps plain text for an end-to-end account while its notes are still being converted", async () => {
    const fake = server([wire(1, "Not converted yet"), { ...wire(2, ""), content: null, encryptedContent: "AAAA" }]);
    setCopyOwner({ ...owner, mode: "EndToEnd" });

    await refreshCopy(fake.fetcher, { force: true });
    expect(await rawCopy()).not.toContain("Not converted yet");
    expect(await readCopy()).toBeNull(); // not complete: it answers nothing yet

    fake.edit({ ...wire(1, ""), content: null, encryptedContent: "BBBB" }); // converted
    await refreshCopy(fake.fetcher, { force: true });
    expect((await readCopy())?.notes).toHaveLength(2);
  });

  it("writes nothing more once deleted during a refresh", async () => {
    const notes = Array.from({ length: 150 }, (_, n) => wire(n + 1, `Note ${n + 1}`));
    const fake = server(notes);
    setCopyOwner(owner);
    vi.mocked(fake.fetcher.batch).mockImplementationOnce(async (ids) => {
      await forgetCopy(); // signed out meanwhile
      return notes.filter((note) => ids.includes(note.id));
    });
    await refreshCopy(fake.fetcher, { force: true });
    expect(await rawCopy()).toBe("[]");
  });

  it("says when the device has no room left, and keeps what it had", async () => {
    const fake = server([wire(1, "One")]);
    setCopyOwner(owner);
    await refreshCopy(fake.fetcher, { force: true });
    fake.edit(wire(2, "Two"));
    vi.mocked(fake.fetcher.batch).mockRejectedValueOnce(new DOMException("Full", "QuotaExceededError"));
    await refreshCopy(fake.fetcher, { force: true });
    const copy = await readCopy();
    expect(copy?.notes.map((note) => note.wire.content)).toEqual(["One"]);

    let state: ReturnType<typeof useCopyState> | null = null;
    const { renderToString } = await import("react-dom/server");
    const { createElement } = await import("react");
    renderToString(
      createElement(() => {
        state = useCopyState();
        return null;
      }),
    );
    expect(state).toMatchObject({ problem: "quota", count: 1, complete: true, active: true });
  });
});

describe("reading from the copy when the server cannot be reached", () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  const offline = () => Promise.reject(new TypeError("Failed to fetch"));

  beforeEach(async () => {
    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockResolvedValueOnce(json({ token: "token-1", headerName: "X-XSRF-TOKEN" }));
    await refreshAntiforgeryToken();
    fetchMock.mockReset();
  });

  async function keep(notes: NoteWire[]) {
    setCopyOwner(owner);
    await refreshCopy(server(notes).fetcher, { force: true });
  }

  it("lists and opens every note, also those never opened, merged with changes not sent yet", async () => {
    await keep([wire(1, "Old #trip"), wire(2, "Groceries", { kind: "Todo" }), wire(3, "Newest", { dailyDate: "2026-10-01" })]);
    fetchMock.mockImplementation(offline);
    const seen = (await api.note(id(1)))!;
    await keepEdit(seen, "Old #trip, edited offline", []);

    const feed = await api.listNotes({ state: "feed" });
    expect(feed.items.map((note) => note.content)).toEqual(["Newest", "Old #trip, edited offline"]);
    expect(feed.items[1]!.pending).toBe(true);
    expect((await api.listNotes({ state: "active", kinds: ["Todo"] })).items.map((note) => note.content)).toEqual(["Groceries"]);
    expect((await api.note(id(2)))?.content).toBe("Groceries");
    expect((await api.dailyNote("2026-10-01"))?.content).toBe("Newest");
    expect(await api.dailyNote("2026-10-02")).toBeNull();
    expect(await api.listTags()).toEqual([{ name: "trip", noteCount: 1 }]);
    expect((await api.labels.list()).map((label) => label.name)).toEqual(["Work"]);
    expect(await api.calendar("2026-10-01", "2026-10-31", "UTC", ["Note"])).toEqual([{ date: "2026-10-01", count: 2 }]);
    expect(isOffline()).toBe(true);
  });

  it("answers instead of the worker's saved reads, which may miss notes", async () => {
    await keep([wire(1, "Read before"), wire(2, "Never read")]);
    fetchMock.mockResolvedValueOnce(json({ items: [wire(1, "Read before")], nextCursor: null }, 200, { "X-Maple-Offline": "1" }));

    const feed = await api.listNotes({ state: "feed" });
    expect(feed.items.map((note) => note.content)).toEqual(["Never read", "Read before"]);
  });

  it("goes straight to the copy while the service worker has just answered from its saved reads", async () => {
    await keep([wire(1, "Lisbon trip")]);
    fetchMock.mockResolvedValueOnce(json({ setupRequired: false, registrationOpen: false, user: null }, 200, { "X-Maple-Offline": "1" }));
    await api.status(); // a new page's first request, answered by the worker

    const found = await api.listNotes({ state: "active", q: "lisbon" });
    expect(found.items.map((note) => note.content)).toEqual(["Lisbon trip"]);
    expect(fetchMock).toHaveBeenCalledTimes(1); // the search did not wait for the server
  });

  it("gives up on a server that does not answer, then uses the copy at once for a while", async () => {
    await keep([wire(1, "Kept")]);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    fetchMock.mockImplementation(
      (_url: string, init: RequestInit) =>
        new Promise((_resolve, reject) => init.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")))),
    );
    const first = api.listNotes({ state: "feed" });
    await vi.advanceTimersByTimeAsync(COPY_WAIT_MS);
    expect((await first).items.map((note) => note.content)).toEqual(["Kept"]);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    expect((await api.listNotes({ state: "feed" })).items).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledTimes(1); // not asked again
    vi.setSystemTime(Date.now() + UNREACHABLE_MS + 1);
    fetchMock.mockResolvedValueOnce(json({ items: [], nextCursor: null }));
    expect((await api.listNotes({ state: "feed" })).items).toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("answers online reads from the server, and leaves the archive to it", async () => {
    await keep([wire(1, "Copy")]);
    fetchMock.mockResolvedValueOnce(json({ items: [wire(1, "Server")], nextCursor: null }));
    expect((await api.listNotes({ state: "feed" })).items.map((note) => note.content)).toEqual(["Server"]);
    fetchMock.mockImplementation(offline);
    await expect(api.listNotes({ state: "archived" })).rejects.toMatchObject({ status: 0 });
    await expect(api.note(id(9))).rejects.toMatchObject({ status: 0 }); // an archived note: not in the copy
  });

  it("without a copy, fails as before", async () => {
    fetchMock.mockImplementation(offline);
    await expect(api.listNotes({ state: "feed" })).rejects.toMatchObject({ status: 0 });
  });

  it("searches every saved note offline", async () => {
    await keep([wire(1, "Packing list for Lisbon"), wire(2, "Dentist"), wire(3, "Lisbon restaurants", { kind: "Quick" })]);
    fetchMock.mockImplementation(offline);

    const found = await api.listNotes({ state: "active", kinds: ["Note", "Quick"], q: "lisbon" });
    expect(found.items.map((note) => note.content)).toEqual(["Lisbon restaurants", "Packing list for Lisbon"]);
  });

  describe("for an end-to-end account", () => {
    let keys: DataKeys;
    beforeEach(async () => {
      keys = await importDataKey(fromBase64(v.dataKeyB64));
    });

    it("keeps the ciphertext as the server sent it and opens it only in memory after unlocking", async () => {
      const encrypted = async (n: number, text: string) => ({
        ...wire(n, ""),
        content: null,
        tags: [],
        encryptedContent: toBase64(await encryptNote(keys, userId, id(n), text)),
      });
      setContentSession({ userId, mode: "EndToEnd", keys: null }); // locked: downloading needs no key
      setCopyOwner({ ...owner, mode: "EndToEnd" });
      await refreshCopy(server([await encrypted(1, "Secret plan #launch"), await encrypted(2, "Shopping")]).fetcher, { force: true });
      expect(await rawCopy()).not.toContain("Secret");
      expect(await rawCopy()).not.toContain("launch");

      setContentSession({ userId, mode: "EndToEnd", keys });
      fetchMock.mockImplementation(offline);
      const found = await api.listNotes({ state: "active", q: "secret" });
      expect(found.items.map((note) => note.content)).toEqual(["Secret plan #launch"]);
      expect((await api.listNotes({ state: "active", tag: "launch" })).items).toHaveLength(1);
      expect(await api.listTags()).toEqual([{ name: "launch", noteCount: 1 }]);
      expect(await rawCopy()).not.toContain("Secret");
    });
  });
});
