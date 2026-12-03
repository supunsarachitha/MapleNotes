import "fake-indexeddb/auto";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "../components/Toaster";
import { forgetCopy, refreshCopy, resetCopyForTests, setCopyOwner, type CopyFetcher } from "../lib/noteCopy";
import { setContentSession } from "../lib/noteCrypto";
import { noteApiResponse } from "../lib/offline";
import { resetReach } from "../lib/offlineReads";
import { DEFAULT_PREFERENCES } from "../lib/preferences";
import { queryKeys } from "../lib/queries";
import type { AuthStatus, NoteWire } from "../lib/types";
import { HomePage } from "./HomePage";

// Searching offline: Home's search looks through every note kept on this device, also notes never opened here.

const userId = "0192f3a2-0000-7abc-8def-0000000000aa";

function wire(n: number, content: string, kind: NoteWire["kind"] = "Note"): NoteWire {
  const created = new Date(Date.UTC(2026, 9, 1) + n * 60_000).toISOString();
  return {
    id: `0192f3a2-0000-7abc-8def-${String(n).padStart(12, "0")}`,
    kind,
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

function renderHome() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  client.setQueryData<AuthStatus>(queryKeys.status, {
    setupRequired: false,
    registrationOpen: false,
    sessionPersistent: true,
    user: {
      id: userId,
      username: "maple",
      displayName: "Maple",
      role: "User",
      encryptionMode: "AtRest",
      hasEndToEndKey: false,
      createdAtUtc: "2026-09-28T12:00:00Z",
      preferences: { ...DEFAULT_PREFERENCES, quickNotes: true },
    },
  });
  return render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <HomePage />
      </ToastProvider>
    </QueryClientProvider>,
  );
}

beforeEach(async () => {
  resetCopyForTests();
  resetReach();
  await forgetCopy();
  setContentSession({ userId, mode: "AtRest", keys: null });
  noteApiResponse(new Response(null));
});

afterEach(() => {
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});

describe("searching offline", () => {
  it("finds notes saved on this device that were never opened, and says where it searched", async () => {
    const notes = [wire(1, "Packing list for Lisbon"), wire(2, "Dentist at 3"), wire(3, "Lisbon restaurants", "Quick")];
    const fetcher: CopyFetcher = {
      versions: async () => notes.map((note) => ({ id: note.id, version: "1" })),
      batch: async (ids) => notes.filter((note) => ids.includes(note.id)),
      labels: async () => [],
    };
    setCopyOwner({ userId, username: "maple", mode: "AtRest", persistent: true, labelsOn: false });
    await refreshCopy(fetcher, { force: true });
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));
    window.history.replaceState(null, "", "/?q=lisbon");

    renderHome();

    const results = await screen.findAllByRole("article");
    expect(results.map((card) => card.textContent)).toEqual([
      expect.stringContaining("Lisbon restaurants"),
      expect.stringContaining("Packing list for Lisbon"),
    ]);
    const notice = screen.getAllByRole("status").find((element) => /saved on this device/.test(element.textContent ?? ""));
    expect(notice?.textContent).toBe("Offline: searching the 3 notes saved on this device.");
  });
});
