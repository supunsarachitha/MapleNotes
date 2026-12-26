import { describe, expect, it } from "vitest";
import { GUIDE } from "../help/guide";
import { enabledKinds } from "./kinds";
import { MENU_INFO, MENU_ITEMS } from "./menu";
import { ALL_KINDS, COUNTED_BY_DEFAULT, KIND_MENU_ITEMS, NOTE_KINDS, kindTurnedOn, moodAllowed, stickersAllowed } from "./noteKinds";
import { DEFAULT_PREFERENCES } from "./preferences";
import type { Preferences } from "./types";

const everythingOn: Preferences = { ...DEFAULT_PREFERENCES, todoLists: true, quickNotes: true, habitTracker: true, budgets: true };
const everythingOff: Preferences = { ...DEFAULT_PREFERENCES, todoLists: false, quickNotes: false, habitTracker: false, budgets: false };

describe("note-kind registry", () => {
  it("lists every kind the server has, in the server's order", () => {
    expect(ALL_KINDS).toEqual(["Note", "Todo", "Quick", "Habit", "Budget"]);
  });

  it("gives each kind its own side-menu item, at the kind's address", () => {
    expect(KIND_MENU_ITEMS).toEqual(["home", "todo", "quick", "habits", "budgets"]);
    expect(MENU_ITEMS).toEqual(["home", "todo", "quick", "habits", "budgets", "reminders", "tags", "archive", "help"]);
    for (const kind of ALL_KINDS) {
      const item = MENU_INFO[NOTE_KINDS[kind].menu];
      expect(item.href).toBe(NOTE_KINDS[kind].href);
      expect(item.toggle).toBe(NOTE_KINDS[kind].featureSwitch ?? undefined);
    }
    expect(Object.keys(MENU_INFO)).toEqual([...MENU_ITEMS]);
  });

  it("names a feature switch that is a boolean preference", () => {
    for (const kind of ALL_KINDS) {
      const toggle = NOTE_KINDS[kind].featureSwitch;
      if (toggle !== null) expect(typeof DEFAULT_PREFERENCES[toggle]).toBe("boolean");
    }
    expect(ALL_KINDS.filter((kind) => kindTurnedOn(kind, everythingOff))).toEqual(["Note"]);
    expect(ALL_KINDS.filter((kind) => kindTurnedOn(kind, everythingOn))).toEqual([...ALL_KINDS]);
  });

  it("points at a Help section that exists", () => {
    const ids = GUIDE.map((section) => section.id);
    for (const kind of ALL_KINDS) expect(ids).toContain(NOTE_KINDS[kind].help);
  });

  it("keeps habits and budgets out of note lists and default counts", () => {
    expect(enabledKinds(everythingOn)).toEqual(["Note", "Todo", "Quick"]);
    expect(enabledKinds(everythingOff)).toEqual(["Note"]);
    expect(COUNTED_BY_DEFAULT).toEqual(["Note", "Todo", "Quick"]);
  });

  it("lets only notes and quick notes have moods, stickers, reminders and hiding labels", () => {
    const diary = ["Note", "Quick"];
    expect(ALL_KINDS.filter(moodAllowed)).toEqual(diary);
    expect(ALL_KINDS.filter(stickersAllowed)).toEqual(diary);
    expect(ALL_KINDS.filter((kind) => NOTE_KINDS[kind].reminders)).toEqual(diary);
    expect(ALL_KINDS.filter((kind) => NOTE_KINDS[kind].hiddenByLabels)).toEqual(diary);
  });

  it("uses the export folders the server writes", () => {
    expect(ALL_KINDS.map((kind) => NOTE_KINDS[kind].exportFolder)).toEqual(["", "todo", "quick-notes", "habits", "budgets"]);
  });

  it("shows the title field for notes always and for quick notes when their titles are on", () => {
    const titled = (preferences: Preferences) => ALL_KINDS.filter((kind) => NOTE_KINDS[kind].title(preferences));
    expect(titled({ ...everythingOn, quickNoteTitles: false })).toEqual(["Note"]);
    expect(titled({ ...everythingOn, quickNoteTitles: true })).toEqual(["Note", "Quick"]);
  });
});
