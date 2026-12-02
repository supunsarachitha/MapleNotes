// @vitest-environment node
import { describe, expect, it } from "vitest";
import { SETTINGS_INDEX, searchSettings, settingAnchor, type SearchableSection } from "./settingsSearch";

const sections: SearchableSection[] = [
  { id: "account", title: "Account", summary: "Your name, how much you store, and deleting your account." },
  { id: "appearance", title: "Appearance", summary: "Light or dark, the accent colour, the first day of the week and the menu's text size." },
  { id: "notes", title: "Notes & files", summary: "The trash, photo uploads and link previews." },
  { id: "notifications", title: "Notifications", summary: "Reminders as notifications on this device and your others." },
  { id: "data", title: "Backup & data", summary: "Export, restore, the trash and starting over." },
  { id: "security", title: "Privacy & security", summary: "Your password, two-factor sign-in, encryption, recovery key and sessions." },
];
const withAdmin = [...sections, { id: "admin", title: "Administration", summary: "Accounts, sign-ups, storage, this server's name and the audit log." }];
const withBudgets = [...sections, { id: "budgets", title: "Budgets", summary: "Your currency and how forecasts are worked out." }];

const labels = (query: string, list = sections, endToEnd = false) => searchSettings(query, list, { endToEnd }).map((result) => result.label);

describe("settingAnchor", () => {
  it("makes ids from labels: lower case, words joined by dashes", () => {
    expect(settingAnchor("Theme")).toBe("setting-theme");
    expect(settingAnchor("Two-factor sign-in")).toBe("setting-two-factor-sign-in");
    expect(settingAnchor("Backup & restore")).toBe("setting-backup-restore");
    expect(settingAnchor("Start titles with today's date")).toBe("setting-start-titles-with-todays-date");
  });

  it("gives every setting in a section its own anchor", () => {
    const seen = new Set<string>();
    for (const entry of SETTINGS_INDEX) {
      const key = `${entry.section} ${entry.anchor ?? settingAnchor(entry.label)}`;
      expect(seen.has(key), key).toBe(false);
      seen.add(key);
    }
  });
});

describe("searchSettings", () => {
  it("finds a single setting by a word of its name or a synonym, ahead of sections that only mention it", () => {
    const results = searchSettings("dark", sections);
    expect(results[0]).toMatchObject({ label: "Theme", section: "appearance", path: "Appearance", anchor: "setting-theme" });
    expect(results.map((result) => result.label)).toContain("Appearance"); // its summary says "Light or dark"
  });

  it("matches case-insensitively, on word beginnings, and ranks the label's start first", () => {
    expect(labels("PASS")[0]).toBe("Password");
    expect(labels("pass")).toEqual(expect.arrayContaining(["Password", "Passkeys"]));
    expect(labels("two-fac")[0]).toBe("Two-factor sign-in");
    expect(labels("ark")).toEqual([]); // not inside words
  });

  it("knows common other names for settings", () => {
    expect(labels("2fa")).toEqual(["Two-factor sign-in"]);
    expect(labels("totp")).toEqual(["Two-factor sign-in"]);
    expect(labels("fingerprint")).toEqual(["Passkeys"]);
    expect(labels("export")).toContain("Backup & restore");
    expect(labels("language")).toContain("Week starts on");
    expect(labels("reminders")).toEqual(["Notifications"]);
    expect(labels("currency", withBudgets)[0]).toBe("Currency");
  });

  it("needs every word of the query, wherever each one matches", () => {
    expect(labels("delete account")[0]).toBe("Delete account");
    expect(labels("photo size")).toEqual(["Photo size"]);
    expect(labels("resize photos")).toEqual(["Shrink photos before uploading"]); // a keyword and a word of the label
    expect(labels("dark zzz")).toEqual([]);
  });

  it("shows where each setting is, and a section with what it holds", () => {
    const [trash] = searchSettings("keep deleted", sections);
    expect(trash).toMatchObject({ label: "Keep deleted notes", path: "Notes & files → Deleting, photos and links" });
    const section = searchSettings("backup & data", sections).find((result) => result.anchor === null);
    expect(section).toMatchObject({ label: "Backup & data", section: "data", path: "Export, restore, the trash and starting over." });
  });

  it("finds a trash setting in both sections that have one", () => {
    const trash = searchSettings("trash", sections).filter((result) => result.label === "Trash");
    expect(trash.map((result) => result.section)).toEqual(["notes", "data"]);
  });

  it("only searches the sections given, so hidden ones never show", () => {
    expect(labels("open registration")).toEqual([]);
    expect(labels("open registration", withAdmin)).toEqual(["Open registration"]);
    expect(labels("currency")).toEqual([]);
  });

  it("shows the recovery key only to accounts with an end-to-end key", () => {
    expect(labels("recovery key")).not.toContain("Recovery key");
    expect(labels("recovery key", sections, true)[0]).toBe("Recovery key");
  });

  it("finds nothing for an empty query", () => {
    expect(searchSettings("   ", sections)).toEqual([]);
  });
});
