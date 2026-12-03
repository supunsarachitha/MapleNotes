// @vitest-environment node
import { describe, expect, it } from "vitest";
import { calendarFromCopy, decodeCursor, encodeCursor, labelsFromCopy, listFromCopy, tagsFromCopy, ticksOf } from "./copyQuery";
import type { LabelWire, Note, NoteKind } from "./types";

// Answering lists from the copy of every note the way the server does: filters, order and its cursors.

let next = 0;
function note(content: string, createdAtUtc: string, extra: Partial<Note> = {}): Note {
  next++;
  const id = `0192f3a2-0000-7abc-8def-${String(next).padStart(12, "0")}`;
  const tags = [...content.matchAll(/#([\w/]+)/g)].map((match) => match[1]!.toLowerCase());
  return {
    id,
    kind: "Note",
    content,
    isPinned: false,
    isArchived: false,
    createdAtUtc,
    updatedAtUtc: createdAtUtc,
    tags,
    attachments: [],
    labelIds: [],
    ...extra,
  };
}

const context = { labels: [] as LabelWire[], labelsOn: false };

describe("the copy's lists", () => {
  it("reads the server's cursors and writes its format", () => {
    // NoteCursor.Encode: base64url("{ticks}.{id:N}")
    const id = "0192f3a2-0000-7abc-8def-000000000001";
    const ticks = ticksOf("2026-10-01T09:00:00.1234567Z");
    expect(typeof ticks).toBe("bigint");
    expect(ticksOf("2026-10-01T09:00:00Z")).toBe(BigInt(Date.parse("2026-10-01T09:00:00Z")) * 10_000n + 621_355_968_000_000_000n);
    expect(ticks - ticksOf("2026-10-01T09:00:00Z")).toBe(1_234_567n);
    const cursor = encodeCursor({ ticks, id });
    expect(atob(cursor.replace(/-/g, "+").replace(/_/g, "/"))).toBe(`${ticks}.0192f3a200007abc8def000000000001`);
    expect(decodeCursor(cursor)).toEqual({ ticks, id: "0192f3a200007abc8def000000000001" });
    expect(decodeCursor("not a cursor")).toBeNull();
  });

  it("pages newest first, and a cursor continues where the last page ended", () => {
    const notes = Array.from({ length: 5 }, (_, day) => note(`Day ${day}`, `2026-10-0${day + 1}T09:00:00Z`));
    const first = listFromCopy(notes, { state: "feed", limit: 2 }, context)!;
    expect(first.items.map((n) => n.content)).toEqual(["Day 4", "Day 3"]);
    const second = listFromCopy(notes, { state: "feed", limit: 2, cursor: first.nextCursor! }, context)!;
    expect(second.items.map((n) => n.content)).toEqual(["Day 2", "Day 1"]);
    const last = listFromCopy(notes, { state: "feed", limit: 2, cursor: second.nextCursor! }, context)!;
    expect(last).toEqual({ items: [notes[0]], nextCursor: null });
  });

  it("splits the feed from pinned notes, filters kinds, and leaves the archive and the trash to the server", () => {
    const plain = note("Plain", "2026-10-01T09:00:00Z");
    const pinned = note("Pinned", "2026-10-02T09:00:00Z", { isPinned: true });
    const todo = note("- [ ] milk", "2026-10-03T09:00:00Z", { kind: "Todo" });
    const habit = note("Read", "2026-10-04T09:00:00Z", { kind: "Habit" });
    const notes = [plain, pinned, todo, habit];

    expect(listFromCopy(notes, { state: "feed" }, context)!.items).toEqual([plain]);
    expect(listFromCopy(notes, { state: "pinned" }, context)!.items).toEqual([pinned]);
    expect(listFromCopy(notes, { state: "active", kinds: ["Todo", "Habit"] }, context)!.items).toEqual([habit, todo]);
    expect(listFromCopy(notes, { state: "archived" }, context)).toBeNull();
    expect(listFromCopy(notes, { state: "trash" }, context)).toBeNull();
  });

  it("filters by tag (with nested tags), label, day and search", () => {
    const work = note("Standup #work", "2026-10-01T09:00:00Z", { labelIds: ["l1"] });
    const meetings = note("Retro #work/meetings", "2026-10-02T09:00:00Z");
    const workshop = note("Saw #workshop", "2026-10-02T12:00:00Z");
    const notes = [work, meetings, workshop];

    expect(listFromCopy(notes, { state: "active", tag: "work" }, context)!.items).toEqual([meetings, work]);
    expect(listFromCopy(notes, { state: "active", label: "l1" }, context)!.items).toEqual([work]);
    expect(
      listFromCopy(notes, { state: "active", createdFrom: "2026-10-02T00:00:00Z", createdBefore: "2026-10-02T10:00:00Z" }, context)!.items,
    ).toEqual([meetings]);
    expect(listFromCopy(notes, { state: "active", q: "RETRO" }, context)!.items).toEqual([meetings]);
  });

  it("keeps notes with a hiding label out of Home and Quick notes only while labels are on", () => {
    const hidden = note("Private", "2026-10-01T09:00:00Z", { labelIds: ["secret"] });
    const todo = note("- [ ] hidden todo", "2026-10-02T09:00:00Z", { kind: "Todo", labelIds: ["secret"] });
    const labels: LabelWire[] = [{ id: "secret", name: "Secret", color: "Red", noteCount: 2, hideNotes: true }];
    const kinds: NoteKind[] = ["Note", "Todo"];

    expect(listFromCopy([hidden, todo], { state: "feed", kinds }, { labels, labelsOn: true })!.items).toEqual([todo]);
    expect(listFromCopy([hidden, todo], { state: "feed", kinds, label: "secret" }, { labels, labelsOn: true })!.items).toEqual([
      todo,
      hidden,
    ]);
    expect(listFromCopy([hidden, todo], { state: "feed", kinds }, { labels, labelsOn: false })!.items).toEqual([todo, hidden]);
  });

  it("counts the calendar's days in the account's time zone", () => {
    // 23:30 in Los Angeles on the 1st is the 2nd in UTC and in Tokyo.
    const notes = [
      note("Late", "2026-10-02T06:30:00Z"),
      note("Habit", "2026-10-02T06:30:00Z", { kind: "Habit" }),
      note("Next", "2026-10-02T20:00:00Z"),
    ];

    expect(calendarFromCopy(notes, "2026-10-01", "2026-10-31", "America/Los_Angeles")).toEqual([
      { date: "2026-10-01", count: 1 },
      { date: "2026-10-02", count: 1 },
    ]);
    expect(calendarFromCopy(notes, "2026-10-01", "2026-10-31", "Asia/Tokyo", ["Note", "Habit"])).toEqual([
      { date: "2026-10-02", count: 2 },
      { date: "2026-10-03", count: 1 },
    ]);
  });

  it("counts tags and labels over the active notes of the kinds asked for", () => {
    const notes = [
      note("#a #b", "2026-10-01T09:00:00Z", { labelIds: ["l1"] }),
      note("#a", "2026-10-02T09:00:00Z", { kind: "Todo", labelIds: ["l1", "l2"] }),
      note("#a", "2026-10-03T09:00:00Z", { kind: "Habit", labelIds: ["l2"] }),
    ];
    expect(tagsFromCopy(notes)).toEqual([
      { name: "a", noteCount: 2 },
      { name: "b", noteCount: 1 },
    ]);
    expect(tagsFromCopy(notes, ["Habit"])).toEqual([{ name: "a", noteCount: 1 }]);
    const labels: LabelWire[] = [
      { id: "l1", name: "One", color: "Red", noteCount: 99 },
      { id: "l2", name: "Two", color: "Blue", noteCount: 99 },
    ];
    expect(labelsFromCopy(labels, notes, ["Note"]).map((label) => label.noteCount)).toEqual([1, 0]);
    expect(labelsFromCopy(labels, notes).map((label) => label.noteCount)).toEqual([2, 1]);
  });
});
