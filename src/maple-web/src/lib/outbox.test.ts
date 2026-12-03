// @vitest-environment node
import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { decryptMood, encryptNote } from "../crypto/content";
import { importDataKey, type DataKeys } from "../crypto/datakey";
import { fromBase64, toBase64 } from "../crypto/encoding";
import v from "../crypto/test-vectors.json";
import { api, outboxSender, refreshAntiforgeryToken, WRITE_GIVE_UP_MS, WRITE_WAIT_MS } from "./api";
import { noteApiResponse } from "./offline";
import { COPY_WAIT_MS, markUnreachable, resetReach } from "./offlineReads";
import { setContentSession } from "./noteCrypto";
import { forgetPendingChanges, keepEdit, pendingChanges, sendPendingChanges, setOutboxOwner, type Sender } from "./outbox";
import type { Note, NoteWire } from "./types";

// Writing offline: what is kept on the device when the server cannot be reached, how it shows in the lists, and how it
// is sent later without writing over a newer version.

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

const userId = v.ids.userId;
const offline = () => Promise.reject(new TypeError("Failed to fetch"));

function wire(id: string, content: string, updatedAtUtc = "2026-10-01T09:00:00.1234567Z"): NoteWire {
  return { id, kind: "Note", content, isPinned: false, isArchived: false, createdAtUtc: "2026-10-01T09:00:00Z", updatedAtUtc, tags: [], attachments: [] };
}

function body(call: unknown[]): Record<string, unknown> {
  return JSON.parse((call[1] as RequestInit).body as string) as Record<string, unknown>;
}

/** Reads every byte the outbox stored, to check what an end-to-end account leaves on the device. */
async function rawOutbox(): Promise<string> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("maple-notes-outbox", 1);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  const all = await new Promise<unknown[]>((resolve) => {
    const request = db.transaction("changes").objectStore("changes").getAll();
    request.onsuccess = () => resolve(request.result);
  });
  db.close();
  return JSON.stringify(all);
}

describe("writing offline", () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    setContentSession({ userId, mode: "AtRest", keys: null });
    setOutboxOwner({ userId, keepsNotes: true });
    await forgetPendingChanges();
    resetReach(); // a failed save makes the next ones skip the server for a while
    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockResolvedValueOnce(json({ token: "token-1", headerName: "X-XSRF-TOKEN" }));
    await refreshAntiforgeryToken();
    fetchMock.mockReset();
  });

  it("keeps a new note that cannot reach the server and shows it at the top of the timeline", async () => {
    fetchMock.mockImplementationOnce(offline);
    const created = await api.createNote("Written on the train #travel", []);

    expect(created).toMatchObject({ content: "Written on the train #travel", tags: ["travel"], pending: true, kind: "Note" });
    fetchMock.mockResolvedValueOnce(json({ items: [wire("0192f3a2-0000-7abc-8def-000000000001", "Older")], nextCursor: null }));
    const page = await api.listNotes({ state: "feed" });
    expect(page.items.map((note) => note.content)).toEqual(["Written on the train #travel", "Older"]);

    // Not in other kinds' lists, nor on later pages.
    fetchMock.mockResolvedValueOnce(json({ items: [], nextCursor: null }));
    expect((await api.listNotes({ state: "feed", kinds: ["Todo"] })).items).toEqual([]);
    fetchMock.mockResolvedValueOnce(json({ items: [], nextCursor: null }));
    expect((await api.listNotes({ state: "feed", cursor: "abc" })).items).toEqual([]);
  });

  it("keeps nothing for a session that does not keep notes on this device", async () => {
    setOutboxOwner({ userId, keepsNotes: false });
    fetchMock.mockImplementationOnce(offline);

    await expect(api.createNote("Lost", [])).rejects.toMatchObject({ status: 0 });
    expect(await pendingChanges()).toEqual([]);
  });

  it("keeps changes when a proxy answers for a server that is down, but not when the server refuses them", async () => {
    fetchMock.mockResolvedValueOnce(json({ title: "Bad gateway" }, 502));
    await api.createNote("Kept", []);
    // Cloudflare's pages for a tunnel or origin that is down (520-530) count as unreachable, as they do for reads.
    resetReach();
    fetchMock.mockResolvedValueOnce(new Response("<html>Error 1033</html>", { status: 530 }));
    expect(await api.createNote("Kept behind the tunnel", [])).toMatchObject({ pending: true });
    resetReach();
    fetchMock.mockResolvedValueOnce(json({ title: "Server error" }, 500));
    await expect(api.createNote("Refused", [])).rejects.toMatchObject({ status: 500 });
    fetchMock.mockResolvedValueOnce(json({ title: "Invalid" }, 400));
    await expect(api.createNote("", [])).rejects.toMatchObject({ status: 400 });

    expect((await pendingChanges()).length).toBe(2);
  });

  it("sends a new note with the ID and time it was written, once", async () => {
    fetchMock.mockImplementationOnce(offline);
    const created = await api.createNote("Offline thought", [], { kind: "Quick" });

    fetchMock.mockImplementationOnce(async (_url: string, init: RequestInit) =>
      json({ imported: true, note: wire(created.id, JSON.parse(init.body as string).content as string) }, 201),
    );
    const result = await sendPendingChanges(outboxSender);

    expect(result).toMatchObject({ sent: 1, copies: 0, failed: [] });
    const [url] = fetchMock.mock.calls[1] as [string]; // after the save that failed
    expect(url).toBe("/api/v1/notes/import");
    expect(body(fetchMock.mock.calls[1]!)).toMatchObject({ id: created.id, content: "Offline thought", kind: "Quick", createdAtUtc: created.createdAtUtc });
    expect(await pendingChanges()).toEqual([]);
  });

  it("sends an edit with the version it was made to, and shows it in the lists until then", async () => {
    const seen = await import("./noteCrypto").then(({ decodeNote }) => decodeNote(wire("0192f3a2-0000-7abc-8def-000000000002", "Before")));
    fetchMock.mockImplementationOnce(offline);
    const edited = await api.updateNote(seen.id, "After", [], seen);
    expect(edited).toMatchObject({ content: "After", pending: true, createdAtUtc: seen.createdAtUtc });
    expect(edited.updatedAtUtc > seen.updatedAtUtc).toBe(true);

    fetchMock.mockResolvedValueOnce(json({ items: [wire(seen.id, "Before")], nextCursor: null }));
    expect((await api.listNotes({ state: "feed" })).items[0]).toMatchObject({ content: "After", pending: true });

    fetchMock.mockResolvedValueOnce(json(wire(seen.id, "After", "2026-10-02T10:00:00Z")));
    expect(await sendPendingChanges(outboxSender)).toMatchObject({ sent: 1, copies: 0 });
    const [url, init] = fetchMock.mock.calls[2] as [string, RequestInit]; // after the failed save and the list
    expect([url, init.method]).toEqual([`/api/v1/notes/${seen.id}`, "PUT"]);
    expect(body(fetchMock.mock.calls[2]!)).toMatchObject({ content: "After", expectedUpdatedAtUtc: "2026-10-01T09:00:00.1234567Z" });
    expect(await pendingChanges()).toEqual([]);
  });

  it("saves the offline text as a separate note when the note was edited elsewhere meanwhile", async () => {
    const seen = await import("./noteCrypto").then(({ decodeNote }) => decodeNote(wire("0192f3a2-0000-7abc-8def-000000000003", "Before")));
    await keepEdit(seen, "Mine, from the plane", []);

    fetchMock
      .mockResolvedValueOnce(json({ title: "This note changed since it was opened." }, 409))
      .mockResolvedValueOnce(json(wire(seen.id, "Theirs, from the laptop", "2026-10-02T10:00:00Z")))
      .mockResolvedValueOnce(json(wire("0192f3a2-0000-7abc-8def-000000000004", "Mine, from the plane"), 201));
    const result = await sendPendingChanges(outboxSender);

    expect(result).toMatchObject({ sent: 0, copies: 1, failed: [] });
    const [url, init] = fetchMock.mock.calls[2] as [string, RequestInit];
    expect([url, init.method]).toEqual(["/api/v1/notes", "POST"]);
    expect(body(fetchMock.mock.calls[2]!)).toMatchObject({ content: "Mine, from the plane" });
    expect(await pendingChanges()).toEqual([]);
  });

  it("makes no copy when the refused edit is already on the server (its first answer was lost)", async () => {
    const seen = await import("./noteCrypto").then(({ decodeNote }) => decodeNote(wire("0192f3a2-0000-7abc-8def-000000000005", "Before")));
    await keepEdit(seen, "After", []);

    fetchMock.mockResolvedValueOnce(json({ title: "Changed" }, 409)).mockResolvedValueOnce(json(wire(seen.id, "After", "2026-10-02T10:00:00Z")));
    expect(await sendPendingChanges(outboxSender)).toMatchObject({ copies: 0, failed: [] });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(await pendingChanges()).toEqual([]);
  });

  it("keeps changes made in the same millisecond in the order they were made", async () => {
    const now = vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-11-21T12:00:00Z"));
    try {
      const notes = [];
      fetchMock.mockImplementationOnce(offline);
      for (const text of ["First", "Second", "Third"]) notes.push(await api.createNote(text, [])); // then kept at once
      const pending = await pendingChanges();
      expect(pending.map((entry) => entry.noteId)).toEqual(notes.map((note) => note.id));
      expect(pending[1]!.queuedAt).toBeGreaterThan(pending[0]!.queuedAt);
      expect(pending[2]!.queuedAt).toBeGreaterThan(pending[1]!.queuedAt);
    } finally {
      now.mockRestore();
    }
  });

  it("keeps the labels of a note written offline and sends them, or the note alone once a label is gone", async () => {
    fetchMock.mockImplementationOnce(offline);
    const created = await api.createNote("Standup", [], { labelIds: ["l-work"] });
    expect(created).toMatchObject({ labelIds: ["l-work"], pending: true });
    const other = await api.createNote("Retro", [], { labelIds: ["l-gone"] }); // kept at once: known to be offline

    fetchMock.mockImplementationOnce(async () => json({ imported: true, note: { ...wire(created.id, "Standup"), labelIds: ["l-work"] } }, 201));
    fetchMock.mockImplementationOnce(async () =>
      json({ title: "One or more validation errors occurred.", errors: { labelIds: ["One or more labels do not exist."] } }, 400),
    );
    fetchMock.mockImplementationOnce(async () => json({ imported: true, note: wire(other.id, "Retro") }, 201));
    expect(await sendPendingChanges(outboxSender)).toMatchObject({ sent: 2, failed: [] });

    expect(body(fetchMock.mock.calls[1]!)).toMatchObject({ id: created.id, labelIds: ["l-work"] });
    expect(body(fetchMock.mock.calls[2]!)).toMatchObject({ id: other.id, labelIds: ["l-gone"] });
    expect(body(fetchMock.mock.calls[3]!)).toMatchObject({ id: other.id, labelIds: [] });
    expect(await pendingChanges()).toEqual([]);
  });

  it("keeps a mood with a note written or edited offline, and sends it", async () => {
    fetchMock.mockImplementationOnce(offline);
    const created = await api.createNote("Feeling fine", [], { kind: "Quick", mood: "Good" });
    expect(created).toMatchObject({ mood: "Good", pending: true });
    fetchMock.mockImplementationOnce(async () => json({ imported: true, note: { ...wire(created.id, "Feeling fine"), mood: "Good" } }, 201));
    await sendPendingChanges(outboxSender);
    expect(body(fetchMock.mock.calls[1]!)).toMatchObject({ id: created.id, mood: "Good" });

    const seen = { ...(await import("./noteCrypto").then(({ decodeNote }) => decodeNote(wire("0192f3a2-0000-7abc-8def-000000000006", "Before")))), mood: "Bad" as const };
    const kept = await keepEdit(seen, "After", [], null);
    expect(kept.mood).toBeNull();
    const textOnly = await keepEdit(seen, "After again", []);
    expect(textOnly.mood).toBeNull(); // the mood kept before stays
    fetchMock.mockResolvedValueOnce(json(wire(seen.id, "After again", "2026-10-02T10:00:00Z")));
    await sendPendingChanges(outboxSender);
    expect(body(fetchMock.mock.calls[2]!)).toMatchObject({ content: "After again", mood: "None" });
  });

  it("keeps the changes while the server still cannot be reached", async () => {
    fetchMock.mockImplementationOnce(offline);
    await api.createNote("Still waiting", []);

    fetchMock.mockImplementation(offline);
    expect(await sendPendingChanges(outboxSender)).toMatchObject({ sent: 0, stopped: true });
    expect((await pendingChanges()).length).toBe(1);
  });

  it("queues an edit of a note that is still waiting, so it goes out in order", async () => {
    fetchMock.mockImplementationOnce(offline);
    const created = await api.createNote("First draft", []);
    await api.updateNote(created.id, "Second draft", [], created); // no request: it joins the waiting note

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [entry] = await pendingChanges();
    expect(entry).toMatchObject({ type: "create", content: "Second draft", revision: 2 });
  });

  it("keeps an edit made while the note was being sent, as an edit of the version just saved", async () => {
    fetchMock.mockImplementationOnce(offline);
    const created = await api.createNote("One", []);
    const sender: Sender = {
      ...outboxSender,
      async create(entry) {
        await keepEdit(created, "Two", []); // typed while the first text was on its way
        return { ...created, pending: undefined, updatedAtUtc: "2026-10-02T10:00:00Z", content: "One", id: entry.noteId } as Note;
      },
    };

    await sendPendingChanges(sender);

    const [entry] = await pendingChanges();
    expect(entry).toMatchObject({ type: "update", content: "Two", baseUpdatedAtUtc: "2026-10-02T10:00:00Z" });
  });

  it("deletes another account's changes when someone else signs in, and everything on sign-out", async () => {
    fetchMock.mockImplementationOnce(offline);
    await api.createNote("Mine", []);

    setOutboxOwner({ userId: "0192f3a1-0000-7000-8000-000000000999", keepsNotes: true });
    await vi.waitFor(async () => expect(await rawOutbox()).toBe("[]"));

    setOutboxOwner({ userId, keepsNotes: true });
    await api.createNote("Mine again", []); // kept at once: known to be offline
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 })).mockResolvedValueOnce(json({ token: "t", headerName: "X-XSRF-TOKEN" }));
    await api.logout();
    expect(await rawOutbox()).toBe("[]");
  });
});

/** A request that never gets an answer: like a hanging network, it only ends when it is cancelled. */
function hang(_url: string, init?: RequestInit): Promise<Response> {
  return new Promise((_, reject) => init?.signal?.addEventListener("abort", () => reject(new DOMException("The operation was aborted.", "AbortError"))));
}

describe("saving on a network that hangs or is known to be down (#208)", () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    setContentSession({ userId, mode: "AtRest", keys: null });
    setOutboxOwner({ userId, keepsNotes: true });
    await forgetPendingChanges();
    resetReach();
    noteApiResponse(new Response(null, { status: 200 })); // no saved copies shown: online
    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockResolvedValueOnce(json({ token: "token-1", headerName: "X-XSRF-TOKEN" }));
    await refreshAntiforgeryToken();
    fetchMock.mockReset();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  /**
   * Runs `save` with fake clocks once its request is on its way, and says whether it had answered before `advance` ran
   * out (`early`). IndexedDB (fake-indexeddb) runs on setImmediate, which stays real.
   */
  async function timed<T>(save: () => Promise<T>, advance = WRITE_WAIT_MS): Promise<{ value: T; early: boolean }> {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    let settled = false;
    let value: T | undefined;
    let failed: unknown = null;
    const calls = fetchMock.mock.calls.length;
    const running = save().then(
      (result) => ((value = result), (settled = true)),
      (error: unknown) => ((failed = error), (settled = true)),
    );
    for (let i = 0; i < 200 && fetchMock.mock.calls.length === calls; i++) await new Promise((resolve) => setImmediate(resolve));
    await vi.advanceTimersByTimeAsync(advance - 1);
    for (let i = 0; i < 20; i++) await new Promise((resolve) => setImmediate(resolve));
    const early = settled;
    await vi.advanceTimersByTimeAsync(1);
    vi.useRealTimers();
    await running;
    if (failed) throw failed;
    return { value: value as T, early };
  }

  it("keeps a new note on the device when the save gets no answer within the deadline", async () => {
    fetchMock.mockImplementation(hang);

    const { value: created, early } = await timed(() => api.createNote("Written in airplane mode", []));

    expect(early).toBe(false); // it waited for the server until the deadline, then kept the note
    expect(created).toMatchObject({ content: "Written in airplane mode", pending: true });
    const [entry] = await pendingChanges();
    expect(entry).toMatchObject({ noteId: created.id, type: "create" });
    expect(entry!.unsure).toBeDefined(); // the server may have it
    // It was sent with the ID it keeps, and the request was cancelled (hung sockets are limited per host).
    expect(body(fetchMock.mock.calls[0]!)).toMatchObject({ id: created.id, content: "Written in airplane mode" });
    expect((fetchMock.mock.calls[0]![1] as RequestInit).signal?.aborted).toBe(true);
  });

  it("keeps every kind of save: edits, todo lists, quick notes, ticked items, habit marks and daily notes", async () => {
    fetchMock.mockImplementation(hang);
    const todo = await timed(() => api.createNote("- [ ] Milk", [], { kind: "Todo" }));
    resetReach();
    const quick = await timed(() => api.createNote("Call Sam", [], { kind: "Quick" }));
    resetReach();
    const daily = await timed(() => api.createNote("Day one", [], { dailyDate: "2026-12-03" }));
    resetReach();
    const habit = await import("./noteCrypto").then(({ decodeNote }) => decodeNote({ ...wire("0192f3a2-0000-7abc-8def-000000000010", "Run"), kind: "Habit" }));
    const marked = await timed(() => api.updateNote(habit.id, "Run\n\n2026-12-03", [], habit)); // a habit mark or a ticked item: an edit

    expect([todo, quick, daily, marked].map(({ early }) => early)).toEqual([false, false, false, false]);
    expect([todo.value.kind, quick.value.kind, daily.value.dailyDate, marked.value.content]).toEqual(["Todo", "Quick", "2026-12-03", "Run\n\n2026-12-03"]);
    expect((await pendingChanges()).map((entry) => entry.type)).toEqual(["create", "create", "create", "update"]);
  });

  it("answers even when the request ignores being cancelled", async () => {
    fetchMock.mockImplementation(() => new Promise(() => undefined));

    const { value, early } = await timed(() => api.createNote("Still saved", []));

    expect(early).toBe(false);
    expect(value.pending).toBe(true);
  });

  it("fails instead of spinning for ever when this device keeps no notes", async () => {
    setOutboxOwner({ userId, keepsNotes: false });
    fetchMock.mockImplementation(hang);

    await expect(timed(() => api.createNote("Lost", []), WRITE_GIVE_UP_MS)).rejects.toMatchObject({ status: 0 });
    expect(await pendingChanges()).toEqual([]);
  });

  it("keeps saves at once, without asking the server, while the app knows it is unreachable", async () => {
    markUnreachable(); // a request just failed
    const first = await api.createNote("Second note offline", []);
    const seen = await import("./noteCrypto").then(({ decodeNote }) => decodeNote(wire("0192f3a2-0000-7abc-8def-000000000011", "Before")));
    await api.updateNote(seen.id, "After", [], seen);
    resetReach();
    noteApiResponse(new Response(null, { status: 200, headers: { "X-Maple-Offline": "1" } })); // the offline notice shows
    const second = await api.createNote("Third note offline", []);

    expect(fetchMock).not.toHaveBeenCalled();
    expect([first.pending, second.pending]).toEqual([true, true]);
    expect((await pendingChanges()).length).toBe(3);

    // Once the server answers again, saves go to it again.
    noteApiResponse(new Response(null, { status: 200 }));
    fetchMock.mockImplementationOnce(async (_url: string, init: RequestInit) => json(wire(body([_url, init]).id as string, "Online again"), 201));
    expect((await api.createNote("Online again", [])).pending).toBeUndefined();
  });

  it("does not let the reminders, which have no copy here, hold up refreshing the lists", async () => {
    markUnreachable();
    await expect(api.reminders.list()).rejects.toMatchObject({ status: 0 });
    expect(fetchMock).not.toHaveBeenCalled();

    resetReach();
    fetchMock.mockImplementation(hang);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    const listed = api.reminders.list().catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(COPY_WAIT_MS);
    expect(await listed).toMatchObject({ status: 0 });
  });

  it("sends a note whose save got no answer exactly once, even when the server had it", async () => {
    fetchMock.mockImplementation(hang);
    const { value: created } = await timed(() => api.createNote("Reached the server, answer lost", []));
    const sentId = body(fetchMock.mock.calls[0]!).id;

    // Back online: the server already has the note under the ID it was sent with, and says so.
    fetchMock.mockReset();
    fetchMock.mockImplementationOnce(async () => json({ imported: false, note: wire(created.id, "Reached the server, answer lost") }));
    expect(await sendPendingChanges(outboxSender)).toMatchObject({ sent: 1, copies: 0, failed: [] });
    expect(body(fetchMock.mock.calls[0]!)).toMatchObject({ id: sentId });
    expect(await pendingChanges()).toEqual([]);

    expect(await sendPendingChanges(outboxSender)).toMatchObject({ sent: 0 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("makes no copy of a note edited again after a save whose answer was lost", async () => {
    const seen = await import("./noteCrypto").then(({ decodeNote }) => decodeNote(wire("0192f3a2-0000-7abc-8def-000000000012", "Before")));
    fetchMock.mockImplementation(hang);
    const first = await timed(() => api.updateNote(seen.id, "After", [], seen)); // reached the server; the answer did not
    await api.updateNote(seen.id, "After, and more", [], first.value); // typed later, kept behind it

    fetchMock.mockReset();
    fetchMock
      .mockResolvedValueOnce(json({ title: "This note changed since it was opened." }, 409))
      .mockResolvedValueOnce(json(wire(seen.id, "After", "2026-10-02T10:00:00Z"))) // our own first save
      .mockResolvedValueOnce(json(wire(seen.id, "After, and more", "2026-10-02T11:00:00Z")));
    expect(await sendPendingChanges(outboxSender)).toMatchObject({ sent: 1, copies: 0, failed: [] });

    expect(body(fetchMock.mock.calls[2]!)).toMatchObject({ content: "After, and more", expectedUpdatedAtUtc: "2026-10-02T10:00:00Z" });
    expect(await pendingChanges()).toEqual([]);
  });

  it("sends the newer text of a new note edited again after its first save got no answer", async () => {
    fetchMock.mockImplementation(hang);
    const { value: created } = await timed(() => api.createNote("One", []));
    await api.updateNote(created.id, "One and two", [], created);

    fetchMock.mockReset();
    fetchMock
      .mockResolvedValueOnce(json({ imported: false, note: wire(created.id, "One", "2026-10-02T10:00:00Z") }))
      .mockResolvedValueOnce(json(wire(created.id, "One and two", "2026-10-02T11:00:00Z")));
    expect(await sendPendingChanges(outboxSender)).toMatchObject({ sent: 1, copies: 0, failed: [] });

    const [url, init] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect([url, init.method]).toEqual([`/api/v1/notes/${created.id}`, "PUT"]);
    expect(body(fetchMock.mock.calls[1]!)).toMatchObject({ content: "One and two", expectedUpdatedAtUtc: "2026-10-02T10:00:00Z" });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

describe("writing offline with end-to-end encryption", () => {
  let keys: DataKeys;
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    keys = await importDataKey(fromBase64(v.dataKeyB64));
    setContentSession({ userId, mode: "EndToEnd", keys });
    setOutboxOwner({ userId, keepsNotes: true });
    await forgetPendingChanges();
    resetReach();
    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockResolvedValueOnce(json({ token: "token-1", headerName: "X-XSRF-TOKEN" }));
    await refreshAntiforgeryToken();
    fetchMock.mockReset();
  });

  it("keeps the text encrypted on the device and sends it encrypted", async () => {
    fetchMock.mockImplementationOnce(offline);
    const created = await api.createNote("Secret plan #launch", []);
    expect(created).toMatchObject({ content: "Secret plan #launch", tags: ["launch"], pending: true });
    expect(await rawOutbox()).not.toMatch(/Secret|launch/);

    fetchMock.mockImplementationOnce(async (_url: string, init: RequestInit) => {
      const sent = JSON.parse(init.body as string) as { id: string };
      const note = { ...wire(sent.id, ""), content: null, encryptedContent: toBase64(await encryptNote(keys, userId, sent.id, "Secret plan #launch")) };
      return json({ imported: true, note }, 201);
    });
    expect(await sendPendingChanges(outboxSender)).toMatchObject({ sent: 1 });
    const sent = body(fetchMock.mock.calls[1]!);
    expect(sent).toMatchObject({ id: created.id });
    expect(sent).not.toHaveProperty("content");
    expect(JSON.stringify(sent)).not.toContain("Secret");
  });

  it("keeps the mood encrypted on the device and sends it encrypted", async () => {
    fetchMock.mockImplementationOnce(offline);
    const created = await api.createNote("Quiet day", [], { mood: "Great" });
    expect(created.mood).toBe("Great");
    expect(await rawOutbox()).not.toMatch(/great/i);

    fetchMock.mockImplementationOnce(async (_url: string, init: RequestInit) => {
      const sent = JSON.parse(init.body as string) as { id: string };
      const note = { ...wire(sent.id, ""), content: null, encryptedContent: toBase64(await encryptNote(keys, userId, sent.id, "Quiet day")) };
      return json({ imported: true, note }, 201);
    });
    await sendPendingChanges(outboxSender);
    const sent = body(fetchMock.mock.calls[1]!) as { id: string; mood?: unknown; encrypted: { mood: string } };
    expect(sent.mood).toBeUndefined();
    expect(await decryptMood(keys, userId, sent.id, fromBase64(sent.encrypted.mood))).toBe("great");
  });
});
