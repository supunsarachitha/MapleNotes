import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "../components/Toaster";
import { api } from "../lib/api";
import { DEFAULT_PREFERENCES } from "../lib/preferences";
import { queryKeys } from "../lib/queries";
import { SETTINGS_INDEX, settingAnchor } from "../lib/settingsSearch";
import type { AuthStatus, User } from "../lib/types";
import { SETTINGS_SECTIONS, SettingsPage } from "./SettingsPage";

const member: User = {
  id: "u",
  username: "maple",
  displayName: "Maple",
  role: "User",
  encryptionMode: "AtRest",
  hasEndToEndKey: false,
  createdAtUtc: "2026-09-29T08:00:00Z",
  preferences: DEFAULT_PREFERENCES,
};

/** An administrator with an end-to-end key and every optional setting turned on, so every setting shows. */
const everything: User = {
  ...member,
  role: "Admin",
  hasEndToEndKey: true,
  preferences: { ...DEFAULT_PREFERENCES, budgets: true, dailyNotes: true, stickers: true, trash: true, shrinkPhotos: true, noteTitles: true, labels: true },
};

function renderSettings(account: User = member, path = "/settings") {
  window.history.replaceState(null, "", path);
  vi.spyOn(api, "encryption").mockResolvedValue({ mode: "AtRest", inProgress: false, totalItems: 0, remainingItems: 0 });
  vi.spyOn(api.passkeys, "list").mockResolvedValue([]);
  vi.spyOn(api, "sessions").mockResolvedValue([]);
  vi.spyOn(api.twoFactor, "status").mockResolvedValue({ enabled: false, recoveryCodesLeft: 0 });
  vi.spyOn(api, "storage").mockResolvedValue({ notesBytes: 1, noteCount: 1, filesBytes: 1, fileCount: 1, totalBytes: 2, quotaBytes: null });
  vi.spyOn(api.push, "devices").mockResolvedValue([]);
  vi.spyOn(api.labels, "list").mockResolvedValue([]);
  vi.spyOn(api.admin, "settings").mockResolvedValue({ allowRegistration: false, storageQuotaMb: null, sessionDays: 30, secondFactorRule: "Off", appName: null } as never);
  vi.spyOn(api.admin, "users").mockResolvedValue([]);
  vi.spyOn(api.admin, "storage").mockResolvedValue({ databaseBytes: 1, filesBytes: 1, backupsBytes: 0, freeBytes: null, totalBytes: 2 });
  vi.spyOn(api.admin, "audit").mockResolvedValue({ items: [], nextCursor: null });
  vi.spyOn(api.admin.backup, "status").mockResolvedValue({
    folder: { path: "/app/backup-target", connected: true, error: null, message: null, freeBytes: null },
    settings: { timeOfDay: "03:00", timeZone: "UTC", verifyAfterUpload: true },
    running: null,
    nextRunAtUtc: null,
    lastSuccess: null,
    runs: [],
    copies: 0,
    copiesBytes: 0,
    problem: null,
    serverBytes: 0,
    keepDaily: 7,
    keepWeekly: 4,
    keepMonthly: 12,
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData<AuthStatus>(queryKeys.status, { setupRequired: false, registrationOpen: false, linkPreviewsAvailable: true, user: account });
  render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <SettingsPage user={account} />
      </ToastProvider>
    </QueryClientProvider>,
  );
}

const scrollIntoView = vi.fn();

beforeEach(() => {
  scrollIntoView.mockClear();
  Element.prototype.scrollIntoView = scrollIntoView;
});

afterEach(() => {
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});

describe("Settings search index", () => {
  it("points every entry at an element on its section's page", { timeout: 30_000 }, async () => {
    const sectionIds = SETTINGS_SECTIONS.map((section) => section.id);
    for (const id of sectionIds) {
      renderSettings(everything, `/settings/${id}`);
      for (const entry of SETTINGS_INDEX.filter((candidate) => candidate.section === id)) {
        const anchor = entry.anchor ?? settingAnchor(entry.label);
        await waitFor(() => expect(document.getElementById(anchor), `${id}: ${entry.label} (#${anchor})`).not.toBeNull());
        expect(document.querySelectorAll(`[id="${anchor}"]`), `#${anchor} is unique`).toHaveLength(1);
      }
      cleanup();
    }
    // Every entry belongs to a real section.
    expect(SETTINGS_INDEX.filter((entry) => !sectionIds.includes(entry.section))).toEqual([]);
  });
});

describe("Settings search", () => {
  it("has its own search box, which the app's note search boxes are not", () => {
    renderSettings();
    const box = screen.getByRole("searchbox", { name: "Search settings" });
    expect(box).toHaveAttribute("id", "settings-search");
    expect(box).toHaveAttribute("enterkeyhint", "search");
    expect(box).toHaveAttribute("type", "search");
  });

  it("shows matching settings in place of the sections, each with where it is", async () => {
    renderSettings();
    await userEvent.type(screen.getByRole("searchbox", { name: "Search settings" }), "dark");

    expect(screen.queryByRole("navigation", { name: "Settings sections" })).not.toBeInTheDocument();
    const results = within(screen.getByRole("list", { name: "Matching settings" })).getAllByRole("link");
    expect(results[0]).toHaveTextContent("ThemeAppearance");
    expect(results[0]).toHaveAttribute("href", "/settings/appearance#setting-theme");
    expect(screen.getByText(`${results.length} settings found`)).toHaveAttribute("role", "status");
  });

  it("opens the section of a picked setting, scrolls to it, focuses and highlights it", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      renderSettings();
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      await user.type(screen.getByRole("searchbox", { name: "Search settings" }), "keep deleted");
      await user.click(screen.getByRole("link", { name: /^Keep deleted notes/ }));

      expect(window.location.pathname).toBe("/settings/notes");
      expect(window.location.hash).toBe("#setting-keep-deleted-notes");
      expect(screen.getByRole("heading", { level: 1, name: "Notes & files" })).toBeInTheDocument();
      const setting = document.getElementById("setting-keep-deleted-notes")!;
      await waitFor(() => expect(scrollIntoView).toHaveBeenCalled());
      expect(scrollIntoView.mock.contexts[0]).toBe(setting);
      expect(setting).toHaveFocus();
      expect(setting).toHaveAttribute("tabindex", "-1");
      expect(setting).toHaveClass("setting-highlight");
      // The search is cleared, so going back to the list shows the sections again.
      expect(screen.getByRole("searchbox", { name: "Search settings" })).toHaveValue("");

      act(() => {
        vi.advanceTimersByTime(3000);
      });
      expect(setting).not.toHaveClass("setting-highlight");
    } finally {
      vi.useRealTimers();
    }
  });

  it("scrolls without animation when the device asks for reduced motion", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query === "(prefers-reduced-motion: reduce)", media: query, addEventListener() {}, removeEventListener() {} }));
    renderSettings();
    await userEvent.type(screen.getByRole("searchbox", { name: "Search settings" }), "2fa");
    await userEvent.click(screen.getByRole("link", { name: /^Two-factor sign-in/ }));

    await waitFor(() => expect(scrollIntoView).toHaveBeenCalledWith({ block: "center", behavior: "auto" }));
    expect(document.getElementById("setting-two-factor-sign-in")).toHaveFocus();
  });

  it("reveals a setting named in the address, as links from elsewhere can", async () => {
    renderSettings(member, "/settings/appearance#setting-week-starts-on");
    await waitFor(() => expect(document.getElementById("setting-week-starts-on")).toHaveFocus());
    expect(scrollIntoView).toHaveBeenCalledWith({ block: "center", behavior: "smooth" });
  });

  it("says when nothing matches, and Esc or the clear button brings the sections back", async () => {
    renderSettings();
    const box = screen.getByRole("searchbox", { name: "Search settings" });
    await userEvent.type(box, "xylophone");
    expect(screen.getByText("No settings match “xylophone”")).toBeInTheDocument();

    await userEvent.keyboard("{Escape}");
    expect(box).toHaveValue("");
    expect(screen.getByRole("navigation", { name: "Settings sections" })).toBeInTheDocument();

    await userEvent.type(box, "theme");
    await userEvent.click(screen.getByRole("button", { name: "Clear search" }));
    expect(box).toHaveValue("");
    expect(box).toHaveFocus();
    expect(screen.getByRole("navigation", { name: "Settings sections" })).toBeInTheDocument();
  });

  it("finds only the sections this account sees", async () => {
    renderSettings();
    const box = screen.getByRole("searchbox", { name: "Search settings" });
    for (const [query, label] of [["audit", "Audit log"], ["registration", "Open registration"], ["currency", "Currency"], ["recovery key", "Recovery key"]]) {
      await userEvent.clear(box);
      await userEvent.type(box, query!);
      const found = screen.queryAllByRole("link").map((link) => link.firstElementChild?.firstElementChild?.textContent);
      expect(found, query).not.toContain(label);
    }
    cleanup();

    renderSettings(everything);
    const all = screen.getByRole("searchbox", { name: "Search settings" });
    for (const [query, label] of [["audit", "Audit log"], ["registration", "Open registration"], ["currency", "Currency"], ["recovery key", "Recovery key"]]) {
      await userEvent.clear(all);
      await userEvent.type(all, query!);
      expect(within(screen.getByRole("list", { name: "Matching settings" })).getAllByRole("link")[0], query).toHaveTextContent(new RegExp(`^${label}`));
    }
  });
});
