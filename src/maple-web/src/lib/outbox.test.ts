// @vitest-environment node
import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { decryptMood, encryptNote } from "../crypto/content";
import { importDataKey, type DataKeys } from "../crypto/datakey";
import { fromBase64, toBase64 } from "../crypto/encoding";
import v from "../crypto/test-vectors.json";
import { api, onSyncRequest, outboxSender, refreshAntiforgeryToken, SEND_WAIT_MS, WRITE_GIVE_UP_MS } from "./api";
import { noteApiResponse } from "./offline";
import { COPY_WAIT_MS, markUnreachable, resetReach } from "./offlineReads";
import { decodeNote, setContentSession } from "./noteCrypto";
import { forgetPendingChanges, keepEdit, keepSwitch, pendingChanges, sendPendingChanges, setOutboxOwner, type Sender } from "./outbox";
import type { Note, NoteWire } from "./types";

// Local-first saving (#245): every change is kept on the device at once, shows in the lists, and is sent in the
// background without writing over a newer version.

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

  it("keeps a new note at once, without asking the server, and shows it at the top of the timeline", async () => {
    const created = await api.createNote("Written on the train #travel", []);

    expect(fetchMock).not.toHaveBeenCalled();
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

  it("keeps changes while a proxy answers for a server that is down, and gives up only what the server refuses", async () => {
    const kept = await api.createNote("Kept", []);
    await api.createNote("Kept behind the tunnel", []);
    // Cloudflare's pages for a tunnel or origin that is down (520-530) count as unreachable, as they do for reads.
    fetchMock.mockResolvedValueOnce(new Response("<html>Error 1033</html>", { status: 530 }));
    expect(await sendPendingChanges(outboxSender)).toMatchObject({ sent: 0, stopped: true });
    fetchMock.mockResolvedValueOnce(json({ title: "Bad gateway" }, 502));
    expect(await sendPendingChanges(outboxSender)).toMatchObject({ sent: 0, stopped: true });
    expect((await pendingChanges()).length).toBe(2);

    fetchMock
      .mockResolvedValueOnce(json({ imported: true, note: wire(kept.id, "Kept") }, 201))
      .mockResolvedValueOnce(json({ title: "Invalid" }, 400));
    expect(await sendPendingChanges(outboxSender)).toMatchObject({ sent: 1, failed: ["Invalid"], stopped: false });
    expect(await pendingChanges()).toEqual([]);
  });

  it("sends a new note with the ID and time it was written, once", async () => {
    const created = await api.createNote("Offline thought", [], { kind: "Quick" });

    fetchMock.mockImplementationOnce(async (_url: string, init: RequestInit) =>
      json({ imported: true, note: wire(created.id, JSON.parse(init.body as string).content as string) }, 201),
    );
    const result = await sendPendingChanges(outboxSender);

    expect(result).toMatchObject({ sent: 1, copies: 0, failed: [] });
    const [url] = fetchMock.mock.calls[0] as [string];
    expect(url).toBe("/api/v1/notes/import");
    expect(body(fetchMock.mock.calls[0]!)).toMatchObject({ id: created.id, content: "Offline thought", kind: "Quick", createdAtUtc: created.createdAtUtc });
    expect(await pendingChanges()).toEqual([]);
  });

  it("sends an edit made offline with the version it was made to, and shows it in the lists until then", async () => {
    const seen = await import("./noteCrypto").then(({ decodeNote }) => decodeNote(wire("0192f3a2-0000-7abc-8def-000000000002", "Before")));
    markUnreachable();
    const edited = await api.updateNote(seen.id, "After", [], seen);
    expect(edited).toMatchObject({ content: "After", pending: true, createdAtUtc: seen.createdAtUtc });
    expect(edited.updatedAtUtc > seen.updatedAtUtc).toBe(true);

    resetReach();
    fetchMock.mockResolvedValueOnce(json({ items: [wire(seen.id, "Before")], nextCursor: null }));
    expect((await api.listNotes({ state: "feed" })).items[0]).toMatchObject({ content: "After", pending: true });

    fetchMock.mockResolvedValueOnce(json(wire(seen.id, "After", "2026-10-02T10:00:00Z")));
    expect(await sendPendingChanges(outboxSender)).toMatchObject({ sent: 1, copies: 0 });
    const [url, init] = fetchMock.mock.calls[1] as [string, RequestInit]; // after the list
    expect([url, init.method]).toEqual([`/api/v1/notes/${seen.id}`, "PUT"]);
    expect(body(fetchMock.mock.calls[1]!)).toMatchObject({ content: "After", expectedUpdatedAtUtc: "2026-10-01T09:00:00.1234567Z" });
    expect(await pendingChanges()).toEqual([]);
  });

  it("saves the offline text as a separate note when the note was edited elsewhere meanwhile", async () => {
    const seen = await import("./noteCrypto").then(({ decodeNote }) => decodeNote(wire("0192f3a2-0000-7abc-8def-000000000003", "Before")));
    markUnreachable(); // written offline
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
    markUnreachable(); // written offline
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
      for (const text of ["First", "Second", "Third"]) notes.push(await api.createNote(text, []));
      const pending = await pendingChanges();
      expect(pending.map((entry) => entry.noteId)).toEqual(notes.map((note) => note.id));
      expect(pending[1]!.queuedAt).toBeGreaterThan(pending[0]!.queuedAt);
      expect(pending[2]!.queuedAt).toBeGreaterThan(pending[1]!.queuedAt);
    } finally {
      now.mockRestore();
    }
  });

  it("keeps the labels of a note written offline and sends them, or the note alone once a label is gone", async () => {
    const created = await api.createNote("Standup", [], { labelIds: ["l-work"] });
    expect(created).toMatchObject({ labelIds: ["l-work"], pending: true });
    const other = await api.createNote("Retro", [], { labelIds: ["l-gone"] });

    fetchMock.mockImplementationOnce(async () => json({ imported: true, note: { ...wire(created.id, "Standup"), labelIds: ["l-work"] } }, 201));
    fetchMock.mockImplementationOnce(async () =>
      json({ title: "One or more validation errors occurred.", errors: { labelIds: ["One or more labels do not exist."] } }, 400),
    );
    fetchMock.mockImplementationOnce(async () => json({ imported: true, note: wire(other.id, "Retro") }, 201));
    expect(await sendPendingChanges(outboxSender)).toMatchObject({ sent: 2, failed: [] });

    expect(body(fetchMock.mock.calls[0]!)).toMatchObject({ id: created.id, labelIds: ["l-work"] });
    expect(body(fetchMock.mock.calls[1]!)).toMatchObject({ id: other.id, labelIds: ["l-gone"] });
    expect(body(fetchMock.mock.calls[2]!)).toMatchObject({ id: other.id, labelIds: [] });
    expect(await pendingChanges()).toEqual([]);
  });

  it("keeps a mood with a note written or edited offline, and sends it", async () => {
    const created = await api.createNote("Feeling fine", [], { kind: "Quick", mood: "Good" });
    expect(created).toMatchObject({ mood: "Good", pending: true });
    fetchMock.mockImplementationOnce(async () => json({ imported: true, note: { ...wire(created.id, "Feeling fine"), mood: "Good" } }, 201));
    await sendPendingChanges(outboxSender);
    expect(body(fetchMock.mock.calls[0]!)).toMatchObject({ id: created.id, mood: "Good" });

    const seen = { ...(await import("./noteCrypto").then(({ decodeNote }) => decodeNote(wire("0192f3a2-0000-7abc-8def-000000000006", "Before")))), mood: "Bad" as const };
    const kept = await keepEdit(seen, "After", [], null);
    expect(kept.mood).toBeNull();
    const textOnly = await keepEdit(seen, "After again", []);
    expect(textOnly.mood).toBeNull(); // the mood kept before stays
    fetchMock.mockResolvedValueOnce(json(wire(seen.id, "After again", "2026-10-02T10:00:00Z")));
    await sendPendingChanges(outboxSender);
    expect(body(fetchMock.mock.calls[1]!)).toMatchObject({ content: "After again", mood: "None" });
  });

  it("keeps the changes while the server still cannot be reached", async () => {
    await api.createNote("Still waiting", []);

    fetchMock.mockImplementation(offline);
    expect(await sendPendingChanges(outboxSender)).toMatchObject({ sent: 0, stopped: true });
    expect((await pendingChanges()).length).toBe(1);
  });

  it("queues an edit of a note that is still waiting, so it goes out in order", async () => {
    const created = await api.createNote("First draft", []);
    await api.updateNote(created.id, "Second draft", [], created); // no request: it joins the waiting note

    expect(fetchMock).not.toHaveBeenCalled();
    const [entry] = await pendingChanges();
    expect(entry).toMatchObject({ type: "create", content: "Second draft", revision: 2 });
  });

  it("keeps an edit made while the note was being sent, as an edit of the version just saved", async () => {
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
    await api.createNote("Mine", []);

    setOutboxOwner({ userId: "0192f3a1-0000-7000-8000-000000000999", keepsNotes: true });
    await vi.waitFor(async () => expect(await rawOutbox()).toBe("[]"));

    setOutboxOwner({ userId, keepsNotes: true });
    await api.createNote("Mine again", []);
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 })).mockResolvedValueOnce(json({ token: "t", headerName: "X-XSRF-TOKEN" }));
    await api.logout();
    expect(await rawOutbox()).toBe("[]");
  });
});

describe("pinning, archiving and the trash offline (#230)", () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  const ids = ["0192f3a2-0000-7abc-8def-000000000101", "0192f3a2-0000-7abc-8def-000000000102", "0192f3a2-0000-7abc-8def-000000000103"];
  const patched = (call: unknown[]) => [(call[1] as RequestInit).method, call[0], body(call)];

  beforeEach(async () => {
    setContentSession({ userId, mode: "AtRest", keys: null });
    setOutboxOwner({ userId, keepsNotes: true });
    await forgetPendingChanges();
    resetReach();
    noteApiResponse(new Response(null, { status: 200 }));
    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockResolvedValueOnce(json({ token: "token-1", headerName: "X-XSRF-TOKEN" }));
    await refreshAntiforgeryToken();
    fetchMock.mockReset();
  });

  const note = (id: string, content: string, changes: Partial<NoteWire> = {}) => decodeNote({ ...wire(id, content), ...changes });
  const page = (...items: NoteWire[]) => json({ items, nextCursor: null });

  it("keeps a pin at once, moves the note to the top at once, and sends it once", async () => {
    const seen = await note(ids[0]!, "Shopping list");
    const pinned = await api.patchNote(seen.id, { isPinned: true }, seen);
    expect(pinned).toMatchObject({ id: seen.id, isPinned: true, pending: true, content: "Shopping list" });

    // It leaves the timeline and joins the pinned notes, marked as not saved yet.
    fetchMock.mockResolvedValueOnce(page(wire(ids[1]!, "Other"), wire(seen.id, "Shopping list")));
    expect((await api.listNotes({ state: "feed" })).items.map((item) => item.id)).toEqual([ids[1]]);
    fetchMock.mockResolvedValueOnce(page());
    expect((await api.listNotes({ state: "pinned" })).items).toMatchObject([{ id: seen.id, isPinned: true, pending: true }]);

    fetchMock.mockResolvedValueOnce(json({ ...wire(seen.id, "Shopping list"), isPinned: true }));
    expect(await sendPendingChanges(outboxSender)).toMatchObject({ sent: 1, failed: [], stopped: false });
    expect(patched(fetchMock.mock.calls[2]!)).toEqual(["PATCH", `/api/v1/notes/${seen.id}`, { isPinned: true }]);
    expect(await pendingChanges()).toEqual([]);
    expect(await sendPendingChanges(outboxSender)).toMatchObject({ sent: 0 });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("keeps a switch while a proxy answers for the server (530), and gives it up when the note is gone", async () => {
    const seen = await note(ids[0]!, "Behind the tunnel");
    expect(await api.patchNote(seen.id, { isArchived: true }, seen)).toMatchObject({ isArchived: true, pending: true });
    const other = await note(ids[1]!, "Gone");
    await api.patchNote(other.id, { isTrashed: true }, other);
    fetchMock.mockResolvedValueOnce(new Response("<html>Error 1033</html>", { status: 530 }));
    expect(await sendPendingChanges(outboxSender)).toMatchObject({ sent: 0, stopped: true });
    expect((await pendingChanges()).map((entry) => entry.noteId)).toEqual([seen.id, other.id]);

    fetchMock.mockResolvedValueOnce(json({ ...wire(seen.id, "Behind the tunnel"), isArchived: true })).mockResolvedValueOnce(json({ title: "Not found" }, 404));
    expect(await sendPendingChanges(outboxSender)).toMatchObject({ sent: 1, failed: [] }); // deleted elsewhere: nothing to tell
    expect(await pendingChanges()).toEqual([]);
  });

  it("archives and trashes notes while known to be offline, without a request, and sends them in the order made", async () => {
    const [a, b] = [await note(ids[0]!, "Old idea"), await note(ids[1]!, "Draft")];
    markUnreachable();
    await api.patchNote(a.id, { isArchived: true }, a);
    const trashed = await api.patchNote(b.id, { isTrashed: true }, b);
    expect(trashed.trashedAtUtc).not.toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();

    // Home no longer shows either of them; the archive and the trash do (when they can be read).
    resetReach();
    fetchMock.mockResolvedValueOnce(page(wire(a.id, "Old idea"), wire(b.id, "Draft"), wire(ids[2]!, "Stays")));
    expect((await api.listNotes({ state: "feed" })).items.map((item) => item.id)).toEqual([ids[2]]);
    fetchMock.mockResolvedValueOnce(page());
    expect((await api.listNotes({ state: "archived" })).items).toMatchObject([{ id: a.id, isArchived: true, pending: true }]);
    fetchMock.mockResolvedValueOnce(page());
    expect((await api.listNotes({ state: "trash", kinds: ["Note", "Todo"] })).items).toMatchObject([{ id: b.id, pending: true }]);

    fetchMock.mockResolvedValueOnce(json({ ...wire(a.id, "Old idea"), isArchived: true })).mockResolvedValueOnce(json(wire(b.id, "Draft")));
    expect(await sendPendingChanges(outboxSender)).toMatchObject({ sent: 2, failed: [] });
    expect(fetchMock.mock.calls.slice(3).map(patched)).toEqual([
      ["PATCH", `/api/v1/notes/${a.id}`, { isArchived: true }],
      ["PATCH", `/api/v1/notes/${b.id}`, { isTrashed: true }],
    ]);
    expect(await pendingChanges()).toEqual([]);
  });

  it("lets the most recent change win and sends nothing for a change undone offline", async () => {
    const seen = await note(ids[0]!, "Toggle me");
    markUnreachable();
    const once = await api.patchNote(seen.id, { isPinned: true }, seen);
    const twice = await api.patchNote(seen.id, { isPinned: false }, once);
    expect(twice).toMatchObject({ isPinned: false, pending: undefined }); // back to what the server has
    expect(await pendingChanges()).toEqual([]);

    const trashed = await api.patchNote(seen.id, { isTrashed: true }, seen);
    const pinned = await api.patchNote(seen.id, { isPinned: true }, { ...seen, pending: true });
    const restored = await api.patchNote(seen.id, { isTrashed: false }, trashed); // Undo
    expect(restored.trashedAtUtc).toBeNull();
    expect(pinned.isPinned).toBe(true);
    expect((await pendingChanges())[0]).toMatchObject({ switches: { isPinned: true } });
    expect((await pendingChanges())[0]!.switches).not.toHaveProperty("isTrashed");

    fetchMock.mockResolvedValueOnce(json({ ...wire(seen.id, "Toggle me"), isPinned: true }));
    await sendPendingChanges(outboxSender);
    expect(fetchMock.mock.calls.map(patched)).toEqual([["PATCH", `/api/v1/notes/${seen.id}`, { isPinned: true }]]);
  });

  it("sends a waiting text change first and the switch after it, losing neither", async () => {
    const seen = await note(ids[0]!, "Before");
    markUnreachable();
    const edited = await api.updateNote(seen.id, "After", [], seen);
    const archived = await api.patchNote(seen.id, { isArchived: true }, edited);
    expect(archived).toMatchObject({ content: "After", isArchived: true, pending: true });
    const other = await note(ids[1]!, "Pinned later");
    await api.patchNote(other.id, { isPinned: true }, other);
    // A text change of a note whose switch waits goes into the same entry, so it is not sent ahead of it.
    const [first] = await pendingChanges();
    expect(first).toMatchObject({ type: "update", content: "After", switches: { isArchived: true } });

    fetchMock
      .mockResolvedValueOnce(json(wire(seen.id, "After", "2026-10-02T10:00:00Z")))
      .mockResolvedValueOnce(json({ ...wire(seen.id, "After", "2026-10-02T10:00:00Z"), isArchived: true }))
      .mockResolvedValueOnce(json({ ...wire(other.id, "Pinned later"), isPinned: true }));
    expect(await sendPendingChanges(outboxSender)).toMatchObject({ sent: 3, copies: 0, failed: [] });
    const calls = fetchMock.mock.calls as [string, RequestInit][];
    expect(calls.map(([url, init]) => `${init.method} ${url}`)).toEqual([
      `PUT /api/v1/notes/${seen.id}`,
      `PATCH /api/v1/notes/${seen.id}`,
      `PATCH /api/v1/notes/${other.id}`,
    ]);
    expect(body(calls[0]!)).toMatchObject({ content: "After", expectedUpdatedAtUtc: "2026-10-01T09:00:00.1234567Z" });
    expect(body(calls[1]!)).toEqual({ isArchived: true });
    expect(await pendingChanges()).toEqual([]);
  });

  it("keeps the text of a note edited after a switch, and sends the edit against the version it was made to", async () => {
    const seen = await note(ids[0]!, "Before");
    markUnreachable();
    const pinned = await api.patchNote(seen.id, { isPinned: true }, seen);
    expect(pinned.updatedAtUtc).toBe(seen.updatedAtUtc); // a switch alone does not count as an edit
    await api.updateNote(seen.id, "After", [], pinned);
    expect((await pendingChanges())[0]).toMatchObject({ type: "update", baseUpdatedAtUtc: seen.updatedAtUtc, switches: { isPinned: true } });

    fetchMock.mockResolvedValueOnce(json(wire(seen.id, "After", "2026-10-02T10:00:00Z"))).mockResolvedValueOnce(json(wire(seen.id, "After")));
    await sendPendingChanges(outboxSender);
    expect((fetchMock.mock.calls as [string, RequestInit][]).map(([, init]) => init.method)).toEqual(["PUT", "PATCH"]);
  });

  it("creates a note written offline before it is moved to the trash", async () => {
    const created = await api.createNote("Scratch", []);
    const trashed = await api.patchNote(created.id, { isTrashed: true }, created);
    expect(trashed).toMatchObject({ pending: true });
    expect(trashed.trashedAtUtc).not.toBeNull();
    fetchMock.mockResolvedValueOnce(page());
    expect((await api.listNotes({ state: "feed" })).items).toEqual([]); // not shown on Home any more

    fetchMock
      .mockImplementationOnce(async () => json({ imported: true, note: wire(created.id, "Scratch") }, 201))
      .mockResolvedValueOnce(json(wire(created.id, "Scratch")));
    expect(await sendPendingChanges(outboxSender)).toMatchObject({ sent: 2, failed: [] });
    const calls = (fetchMock.mock.calls as [string, RequestInit][]).slice(1);
    expect(calls.map(([url, init]) => `${init.method} ${url}`)).toEqual(["POST /api/v1/notes/import", `PATCH /api/v1/notes/${created.id}`]);
    expect(await pendingChanges()).toEqual([]);
  });

  it("sends a switch made while the note's text was on its way in the same round", async () => {
    const seen = await note(ids[0]!, "Before");
    await keepEdit(seen, "After", []);
    const sender: Sender = {
      ...outboxSender,
      async update() {
        await keepSwitch(seen, { isArchived: true }); // archived while the text was being sent
        return { ...seen, content: "After", updatedAtUtc: "2026-10-02T10:00:00Z" };
      },
      patch: vi.fn(async () => undefined),
    };
    expect(await sendPendingChanges(sender)).toMatchObject({ sent: 2 });
    expect(sender.patch).toHaveBeenCalledWith(seen.id, { isArchived: true });
    expect(await pendingChanges()).toEqual([]);
  });

  it("keeps a switch while the server still cannot be reached, and gives it up when the note is gone", async () => {
    const [a, b, c] = [await note(ids[0]!, "A"), await note(ids[1]!, "B"), await note(ids[2]!, "C")];
    markUnreachable();
    await api.patchNote(a.id, { isPinned: true }, a);
    await api.patchNote(b.id, { isArchived: true }, b);
    await api.patchNote(c.id, { isTrashed: true }, c);

    fetchMock.mockResolvedValueOnce(new Response("<html>Error 1033</html>", { status: 530 }));
    expect(await sendPendingChanges(outboxSender)).toMatchObject({ sent: 0, stopped: true });
    expect((await pendingChanges()).length).toBe(3);

    fetchMock
      .mockResolvedValueOnce(json({ title: "Not found" }, 404)) // deleted on another device: nothing to pin
      .mockResolvedValueOnce(json({ title: "Invalid", status: 400 }, 400))
      .mockResolvedValueOnce(json(wire(c.id, "C")));
    const result = await sendPendingChanges(outboxSender);
    expect(result).toMatchObject({ sent: 1, stopped: false });
    expect(result.failed).toEqual(["Invalid"]);
    expect(await pendingChanges()).toEqual([]);
  });

  it("does not keep a change of kind or labels, which still needs the server", async () => {
    const seen = await note(ids[0]!, "Quick one");
    markUnreachable();
    fetchMock.mockImplementation(offline);
    await expect(api.patchNote(seen.id, { kind: "Quick" }, seen)).rejects.toMatchObject({ status: 0 });
    await expect(api.patchNote(seen.id, { labelIds: [] }, seen)).rejects.toMatchObject({ status: 0 });
    await expect(api.patchNote(seen.id, { isPinned: true, kind: "Quick" }, seen)).rejects.toMatchObject({ status: 0 });
    expect(await pendingChanges()).toEqual([]);
  });

  it("does not keep a switch for a session that keeps no notes on this device", async () => {
    setOutboxOwner({ userId, keepsNotes: false });
    const seen = await note(ids[0]!, "Not kept");
    fetchMock.mockImplementationOnce(offline);
    await expect(api.patchNote(seen.id, { isTrashed: false }, seen)).rejects.toMatchObject({ status: 0 });
    expect(await pendingChanges()).toEqual([]);
  });
});

/** A request that never gets an answer: like a hanging network, it only ends when it is cancelled. */
function hang(_url: string, init?: RequestInit): Promise<Response> {
  return new Promise((_, reject) => init?.signal?.addEventListener("abort", () => reject(new DOMException("The operation was aborted.", "AbortError"))));
}

describe("saving never waits for the network (#245)", () => {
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
    onSyncRequest(null);
    vi.useRealTimers();
  });

  /**
   * Runs `work` with fake clocks once its first request is on its way, and says whether it had finished before
   * `advance` ran out (`early`). IndexedDB (fake-indexeddb) runs on setImmediate, which stays real.
   */
  async function timed<T>(work: () => Promise<T>, advance: number): Promise<{ value: T; early: boolean }> {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    let settled = false;
    let value: T | undefined;
    let failed: unknown = null;
    const calls = fetchMock.mock.calls.length;
    const running = work().then(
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

  it("keeps every kind of save at once on a network that hangs: notes, todo lists, quick notes, daily notes, ticks and habit marks", async () => {
    fetchMock.mockImplementation(hang);
    const todo = await api.createNote("- [ ] Milk", [], { kind: "Todo" });
    const quick = await api.createNote("Call Sam", [], { kind: "Quick" });
    const daily = await api.createNote("Day one", [], { dailyDate: "2026-12-03" });
    const habit = await decodeNote({ ...wire("0192f3a2-0000-7abc-8def-000000000010", "Run"), kind: "Habit" });
    const marked = await api.updateNote(habit.id, "Run\n\n2026-12-03", [], habit); // a habit mark or a ticked item: an edit

    expect(fetchMock).not.toHaveBeenCalled();
    expect([todo.kind, quick.kind, daily.dailyDate, marked.content]).toEqual(["Todo", "Quick", "2026-12-03", "Run\n\n2026-12-03"]);
    expect([todo, quick, daily, marked].every((note) => note.pending)).toBe(true);
    expect((await pendingChanges()).map((entry) => entry.type)).toEqual(["create", "create", "create", "update"]);
  });

  it("asks the app to send every save at once", async () => {
    const prompted = vi.fn(async () => undefined);
    onSyncRequest(prompted);
    const created = await api.createNote("Sent in the background", []);
    await api.updateNote(created.id, "Sent in the background, edited", [], created);
    const seen = await decodeNote(wire("0192f3a2-0000-7abc-8def-000000000015", "Pin me"));
    await api.patchNote(seen.id, { isPinned: true }, seen);

    expect(prompted).toHaveBeenCalledTimes(3);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("sends a save made while a round is on its way in that same round", async () => {
    const first = await api.createNote("First", []);
    let second: Note | null = null;
    fetchMock.mockImplementation(async (_url: string, init: RequestInit) => {
      const sent = JSON.parse(init.body as string) as { id: string; content: string };
      if (sent.id === first.id) {
        second = await api.createNote("Second, written while the first was sent", []);
        void sendPendingChanges(outboxSender); // what the save's prompt does
      }
      return json({ imported: true, note: wire(sent.id, sent.content) }, 201);
    });

    expect(await sendPendingChanges(outboxSender)).toMatchObject({ sent: 2, stopped: false });
    expect(fetchMock.mock.calls.map((call) => body(call).id)).toEqual([first.id, second!.id]);
    expect(await pendingChanges()).toEqual([]);
  });

  it("fails instead of spinning for ever when this device keeps no notes", async () => {
    setOutboxOwner({ userId, keepsNotes: false });
    fetchMock.mockImplementation(hang);

    await expect(timed(() => api.createNote("Lost", []), WRITE_GIVE_UP_MS)).rejects.toMatchObject({ status: 0 });
    expect(await pendingChanges()).toEqual([]);
  });

  it("saves straight to the server, as before, for a session that keeps no notes on this device", async () => {
    setOutboxOwner({ userId, keepsNotes: false });
    fetchMock.mockImplementationOnce(async (_url: string, init: RequestInit) => json(wire(body([_url, init]).id as string, "Online"), 201));
    const created = await api.createNote("Online", []);
    expect(created.pending).toBeUndefined();
    expect((fetchMock.mock.calls[0] as [string])[0]).toBe("/api/v1/notes");
    expect(await pendingChanges()).toEqual([]);
  });

  it("refuses a note that is too long before keeping it, so the text stays in front of the person", async () => {
    await expect(api.createNote("x".repeat(100_001), [])).rejects.toMatchObject({ status: 400, message: "A note can be at most 100,000 characters long." });
    expect(await pendingChanges()).toEqual([]);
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

  it("gives up a send that gets no answer, keeps the change, and sends it exactly once when the server had it", async () => {
    const created = await api.createNote("Reached the server, answer lost", []);
    fetchMock.mockImplementation(hang);
    const { value: round, early } = await timed(() => sendPendingChanges(outboxSender), SEND_WAIT_MS);
    expect(early).toBe(false);
    expect(round).toMatchObject({ sent: 0, stopped: true });
    expect((fetchMock.mock.calls[0]![1] as RequestInit).signal?.aborted).toBe(true); // hung sockets are limited per host
    const [entry] = await pendingChanges();
    expect(entry!.unsure).toBeDefined(); // the server may have it

    // Back online: the server already has the note under the ID it was sent with, and says so.
    fetchMock.mockReset();
    fetchMock.mockImplementationOnce(async () => json({ imported: false, note: wire(created.id, "Reached the server, answer lost") }));
    expect(await sendPendingChanges(outboxSender)).toMatchObject({ sent: 1, copies: 0, failed: [] });
    expect(body(fetchMock.mock.calls[0]!)).toMatchObject({ id: created.id });
    expect(await pendingChanges()).toEqual([]);

    expect(await sendPendingChanges(outboxSender)).toMatchObject({ sent: 0 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("makes no copy of a note edited again after a send whose answer was lost", async () => {
    const seen = await decodeNote(wire("0192f3a2-0000-7abc-8def-000000000012", "Before"));
    const first = await api.updateNote(seen.id, "After", [], seen);
    fetchMock.mockImplementation(hang);
    await timed(() => sendPendingChanges(outboxSender), SEND_WAIT_MS); // reached the server; the answer did not
    await api.updateNote(seen.id, "After, and more", [], first); // typed later, kept behind it

    fetchMock.mockReset();
    fetchMock
      .mockResolvedValueOnce(json({ title: "This note changed since it was opened." }, 409))
      .mockResolvedValueOnce(json(wire(seen.id, "After", "2026-10-02T10:00:00Z"))) // our own first save
      .mockResolvedValueOnce(json(wire(seen.id, "After, and more", "2026-10-02T11:00:00Z")));
    expect(await sendPendingChanges(outboxSender)).toMatchObject({ sent: 1, copies: 0, failed: [] });

    expect(body(fetchMock.mock.calls[2]!)).toMatchObject({ content: "After, and more", expectedUpdatedAtUtc: "2026-10-02T10:00:00Z" });
    expect(await pendingChanges()).toEqual([]);
  });

  it("sends the newer text of a new note edited again after its first send got no answer", async () => {
    const created = await api.createNote("One", []);
    fetchMock.mockImplementation(hang);
    await timed(() => sendPendingChanges(outboxSender), SEND_WAIT_MS);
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

  it("makes an edit typed right after a confirmed send to the server's version, not the time it was kept", async () => {
    const created = await api.createNote("One", []);
    fetchMock.mockResolvedValueOnce(json({ imported: true, note: wire(created.id, "One", "2026-10-02T10:00:00.7654321Z") }, 201));
    await sendPendingChanges(outboxSender);

    // The lists still show the kept note (with the time it was kept) until they refresh; then the connection drops.
    markUnreachable();
    await api.updateNote(created.id, "One and two", [], created);
    expect((await pendingChanges())[0]).toMatchObject({ type: "update", baseUpdatedAtUtc: "2026-10-02T10:00:00.7654321Z" });
  });

  it("saves an edit made online as saving online always did: the last save wins, without the version", async () => {
    const seen = await decodeNote(wire("0192f3a2-0000-7abc-8def-000000000017", "Before"));
    await api.updateNote(seen.id, "Mine, typed on the phone", [], seen);
    expect((await pendingChanges())[0]).toMatchObject({ type: "update", madeOnline: true });

    fetchMock.mockResolvedValueOnce(json(wire(seen.id, "Mine, typed on the phone", "2026-10-02T10:00:00Z")));
    expect(await sendPendingChanges(outboxSender)).toMatchObject({ sent: 1, copies: 0 });
    const sent = body(fetchMock.mock.calls[0]!);
    expect(sent).toMatchObject({ content: "Mine, typed on the phone" });
    expect(sent).not.toHaveProperty("expectedUpdatedAtUtc");
  });

  it("keeps the conflict rule for an edit made offline: a note changed elsewhere gets the text as a separate note", async () => {
    const seen = await decodeNote(wire("0192f3a2-0000-7abc-8def-000000000018", "Before"));
    markUnreachable();
    await api.updateNote(seen.id, "Mine, from the plane", [], seen);
    expect((await pendingChanges())[0]).toMatchObject({ madeOnline: false });

    resetReach();
    fetchMock
      .mockResolvedValueOnce(json({ title: "This note changed since it was opened." }, 409))
      .mockResolvedValueOnce(json(wire(seen.id, "Theirs, from the laptop", "2026-10-02T10:00:00Z")))
      .mockResolvedValueOnce(json(wire("0192f3a2-0000-7abc-8def-000000000019", "Mine, from the plane"), 201));
    expect(await sendPendingChanges(outboxSender)).toMatchObject({ sent: 0, copies: 1, failed: [] });
    expect(body(fetchMock.mock.calls[0]!)).toMatchObject({ expectedUpdatedAtUtc: "2026-10-01T09:00:00.1234567Z" });
  });

  it("treats waiting text as written offline once any edit in it was made offline", async () => {
    const seen = await decodeNote(wire("0192f3a2-0000-7abc-8def-000000000020", "Before"));
    await api.updateNote(seen.id, "Started online", [], seen);
    markUnreachable();
    await api.updateNote(seen.id, "Started online, finished offline", [], seen);
    resetReach();
    await api.updateNote(seen.id, "Started online, finished offline, back online", [], seen);
    expect((await pendingChanges())[0]).toMatchObject({ madeOnline: false, baseUpdatedAtUtc: "2026-10-01T09:00:00.1234567Z" });
  });

  it("answers a note written here before the server has it, and shows a waiting edit in a note it has", async () => {
    const created = await api.createNote("Groceries", [], { kind: "Todo" });
    fetchMock.mockResolvedValueOnce(json({ title: "Not found" }, 404));
    expect(await api.note(created.id)).toMatchObject({ id: created.id, content: "Groceries", kind: "Todo", pending: true });

    const seen = await decodeNote(wire("0192f3a2-0000-7abc-8def-000000000016", "Before"));
    await api.updateNote(seen.id, "After", [], seen);
    fetchMock.mockResolvedValueOnce(json(wire(seen.id, "Before")));
    expect(await api.note(seen.id)).toMatchObject({ content: "After", pending: true });
  });

  it("sends what this device keeps for a note before a change only the server can make", async () => {
    const created = await api.createNote("Label me", []); // kept; its send has not gone out yet
    onSyncRequest(() => sendPendingChanges(outboxSender));
    fetchMock
      .mockResolvedValueOnce(json({ imported: true, note: wire(created.id, "Label me") }, 201))
      .mockResolvedValueOnce(json({ ...wire(created.id, "Label me"), labelIds: ["l-work"] }));
    await api.patchNote(created.id, { labelIds: ["l-work"] }, created);

    const calls = fetchMock.mock.calls as [string, RequestInit][];
    expect(calls.map(([url, init]) => `${init.method} ${url}`)).toEqual(["POST /api/v1/notes/import", `PATCH /api/v1/notes/${created.id}`]);
  });

  it("keeps changes while the account's storage is full, and says so", async () => {
    await api.createNote("No room", []);
    fetchMock.mockResolvedValueOnce(json({ title: "Your storage is full." }, 507));
    expect(await sendPendingChanges(outboxSender)).toMatchObject({ sent: 0, stopped: true, full: true });
    expect((await pendingChanges()).length).toBe(1);
  });

  it("keeps pinning, archiving and the trash at once on a network that hangs (#230)", async () => {
    const seen = await decodeNote(wire("0192f3a2-0000-7abc-8def-000000000013", "Pin me"));
    fetchMock.mockImplementation(hang);

    const pinned = await api.patchNote(seen.id, { isPinned: true }, seen);
    expect(pinned).toMatchObject({ isPinned: true, pending: true });
    expect(await api.patchNote(seen.id, { isArchived: true }, pinned)).toMatchObject({ isArchived: true, pending: true });
    expect(fetchMock).not.toHaveBeenCalled();
    expect((await pendingChanges())[0]).toMatchObject({ type: "switch", switches: { isPinned: true, isArchived: true } });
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
    const created = await api.createNote("Secret plan #launch", []);
    expect(created).toMatchObject({ content: "Secret plan #launch", tags: ["launch"], pending: true });
    expect(await rawOutbox()).not.toMatch(/Secret|launch/);

    fetchMock.mockImplementationOnce(async (_url: string, init: RequestInit) => {
      const sent = JSON.parse(init.body as string) as { id: string };
      const note = { ...wire(sent.id, ""), content: null, encryptedContent: toBase64(await encryptNote(keys, userId, sent.id, "Secret plan #launch")) };
      return json({ imported: true, note }, 201);
    });
    expect(await sendPendingChanges(outboxSender)).toMatchObject({ sent: 1 });
    const sent = body(fetchMock.mock.calls[0]!);
    expect(sent).toMatchObject({ id: created.id });
    expect(sent).not.toHaveProperty("content");
    expect(JSON.stringify(sent)).not.toContain("Secret");
  });

  it("keeps the mood encrypted on the device and sends it encrypted", async () => {
    const created = await api.createNote("Quiet day", [], { mood: "Great" });
    expect(created.mood).toBe("Great");
    expect(await rawOutbox()).not.toMatch(/great/i);

    fetchMock.mockImplementationOnce(async (_url: string, init: RequestInit) => {
      const sent = JSON.parse(init.body as string) as { id: string };
      const note = { ...wire(sent.id, ""), content: null, encryptedContent: toBase64(await encryptNote(keys, userId, sent.id, "Quiet day")) };
      return json({ imported: true, note }, 201);
    });
    await sendPendingChanges(outboxSender);
    const sent = body(fetchMock.mock.calls[0]!) as { id: string; mood?: unknown; encrypted: { mood: string } };
    expect(sent.mood).toBeUndefined();
    expect(await decryptMood(keys, userId, sent.id, fromBase64(sent.encrypted.mood))).toBe("great");
  });
  it("keeps the text of a note pinned offline encrypted on the device (#230)", async () => {
    const id = "0192f3a2-0000-7abc-8def-000000000014";
    const seen = { ...(await decodeNote(wire(id, ""))), content: "Secret pinned plan" };
    markUnreachable();
    expect(await api.patchNote(id, { isPinned: true }, seen)).toMatchObject({ isPinned: true, pending: true });
    expect(await rawOutbox()).not.toMatch(/Secret/);
    fetchMock.mockResolvedValueOnce(json({ items: [], nextCursor: null }));
    expect((await api.listNotes({ state: "pinned" })).items).toMatchObject([{ id, content: "Secret pinned plan", pending: true }]);
  });
});
