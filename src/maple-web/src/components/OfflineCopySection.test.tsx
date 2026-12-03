import "fake-indexeddb/auto";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { copyFetcher } from "../lib/api";
import { COPY_SWITCH_KEY, forgetCopy, readCopy, refreshCopy, resetCopyForTests, setCopyOwner } from "../lib/noteCopy";
import { noteApiResponse } from "../lib/offline";
import type { NoteWire } from "../lib/types";
import { OfflineCopySection } from "./OfflineCopySection";

// Settings → Notes & files → Offline: the device's switch, what the copy holds, and Update now.

const owner = { userId: "u1", username: "maple", mode: "AtRest", persistent: true, labelsOn: false };

function wire(n: number, content: string): NoteWire {
  const created = new Date(Date.UTC(2026, 9, 1) + n * 60_000).toISOString();
  return {
    id: `0192f3a2-0000-7abc-8def-${String(n).padStart(12, "0")}`,
    kind: "Note",
    content,
    isPinned: false,
    isArchived: false,
    createdAtUtc: created,
    updatedAtUtc: created,
    tags: [],
    attachments: [],
    labelIds: [],
  };
}

const notes = [wire(1, "One"), wire(2, "Two"), wire(3, "Three")];

beforeEach(async () => {
  localStorage.clear();
  resetCopyForTests();
  await forgetCopy();
  noteApiResponse(new Response(null));
  vi.spyOn(copyFetcher, "versions").mockImplementation(async () => notes.map((note) => ({ id: note.id, version: "1" })));
  vi.spyOn(copyFetcher, "batch").mockImplementation(async (ids) => notes.filter((note) => ids.includes(note.id)));
  vi.spyOn(copyFetcher, "labels").mockResolvedValue([]);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("the offline setting", () => {
  it("is on by default for a keep-me-signed-in session and shows what the copy holds", async () => {
    setCopyOwner(owner);
    await refreshCopy(copyFetcher, { force: true });
    render(<OfflineCopySection />);

    expect(screen.getByRole("switch", { name: "Keep all notes on this device" })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByText("Notes kept").nextElementSibling?.textContent).toBe("3");
    expect(screen.getByText("Space used").nextElementSibling?.textContent).toMatch(/^about \d+(\.\d)? (B|KB)$/);
    expect(screen.getByText("Last updated").nextElementSibling?.textContent).toBe("just now");
  });

  it("updates now when asked", async () => {
    setCopyOwner(owner);
    await refreshCopy(copyFetcher, { force: true });
    render(<OfflineCopySection />);
    notes.push(wire(4, "Four"));

    await userEvent.click(screen.getByRole("button", { name: "Update now" }));

    await waitFor(() => expect(screen.getByText("Notes kept").nextElementSibling?.textContent).toBe("4"));
    notes.pop();
  });

  it("deletes the copy when turned off, and stays off on this device", async () => {
    setCopyOwner(owner);
    await refreshCopy(copyFetcher, { force: true });
    render(<OfflineCopySection />);

    await userEvent.click(screen.getByRole("switch", { name: "Keep all notes on this device" }));

    expect(localStorage.getItem(COPY_SWITCH_KEY)).toBe("off");
    await waitFor(() =>
      expect(screen.getByRole("switch", { name: "Keep all notes on this device" })).toHaveAttribute("aria-checked", "false"),
    );
    expect(screen.queryByText("Notes kept")).toBeNull();
    act(() => setCopyOwner(owner));
    expect(await readCopy()).toBeNull();

    // On again: downloads at once, though the last refresh was moments ago.
    await userEvent.click(screen.getByRole("switch", { name: "Keep all notes on this device" }));
    await waitFor(() => expect(screen.getByText("Notes kept").nextElementSibling?.textContent).toBe("3"));
  });

  it("cannot be turned on for a session that ends with the browser", () => {
    setCopyOwner({ ...owner, persistent: false });
    render(<OfflineCopySection />);

    const toggle = screen.getByRole("switch", { name: "Keep all notes on this device" });
    expect(toggle).toBeDisabled();
    expect(toggle).toHaveAttribute("aria-checked", "false");
    expect(screen.getByText(/Only for sessions started with/)).toBeInTheDocument();
  });

  it("says when the device ran out of room", async () => {
    setCopyOwner(owner);
    vi.mocked(copyFetcher.batch).mockRejectedValueOnce(new DOMException("Full", "QuotaExceededError"));
    await refreshCopy(copyFetcher, { force: true });
    render(<OfflineCopySection />);

    expect(screen.getByRole("alert").textContent).toMatch(/ran out of room/);
  });
});
