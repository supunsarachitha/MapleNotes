import type { NoteKind, Preferences } from "./types";

// The registry of note kinds: what each kind of note needs from the rest of the app, in one table. Every entry is
// required (`satisfies Record<NoteKind, NoteKindInfo>`), so a kind added to the server's NoteKind enum (and so to
// the generated API types) fails `tsc` here until it is registered. The server keeps the same facts in
// Domain/NoteKinds.cs. Plain data only, since lib/types.ts, the export and import code and the offline copy import
// it: no React or icons (the side menu's labels and icons are in lib/menu.ts, keyed by `menu`).

/** An on/off account preference, such as the ones that turn a kind's page on and off (Settings → Side menu). */
export type KindSwitch = { [K in keyof Preferences]-?: Preferences[K] extends boolean ? K : never }[keyof Preferences];

export interface NoteKindInfo {
  /** What a note of this kind is called on its own: the badge in the trash and on cards in mixed lists. */
  name: string;
  /** Whether a card in a mixed list (search, tags, labels) shows `name` as a badge. */
  badge: boolean;
  /** The export's top-level folder for this kind; "" keeps the notes at the top. Same as the server's. */
  exportFolder: string;
  /** The side-menu item (lib/menu.ts) that opens the kind's page. */
  menu: string;
  /** The page's address. */
  href: string;
  /** The preference that turns the kind's page on; null when it is always on. */
  featureSwitch: KindSwitch | null;
  /** Listed among notes (Home, searches, tags, labels, the calendar, the archive) while its switch is on. */
  listedWithNotes: boolean;
  /** Counted by the server when a count names no kinds (calendar, tag and label counts); the offline copy agrees. */
  countedByDefault: boolean;
  /** Whether a note of this kind can have a mood (the server keeps none for the others). */
  mood: boolean;
  /** Whether stickers are offered where a note of this kind is written. */
  stickers: boolean;
  /** Whether a reminder can be set on it. */
  reminders: boolean;
  /** Whether labels marked "hide from Home and Quick notes" hide it from the feed. */
  hiddenByLabels: boolean;
  /** Whether editing a card of this kind shows the title field. */
  title: (preferences: Preferences) => boolean;
  /** The Help section (help/guide.ts) that explains it. */
  help: string;
}

/** Every kind of note, in the order the app lists them (the side menu's default order follows it). */
export const NOTE_KINDS = {
  Note: {
    name: "Note",
    badge: false,
    exportFolder: "",
    menu: "home",
    href: "/",
    featureSwitch: null,
    listedWithNotes: true,
    countedByDefault: true,
    mood: true,
    stickers: true,
    reminders: true,
    hiddenByLabels: true,
    title: () => true,
    help: "writing",
  },
  Todo: {
    name: "Todo list",
    badge: true,
    exportFolder: "todo",
    menu: "todo",
    href: "/todo",
    featureSwitch: "todoLists",
    listedWithNotes: true,
    countedByDefault: true,
    mood: false,
    stickers: false,
    reminders: false,
    hiddenByLabels: false,
    title: () => false,
    help: "todo",
  },
  Quick: {
    name: "Quick note",
    badge: true,
    exportFolder: "quick-notes",
    menu: "quick",
    href: "/quick",
    featureSwitch: "quickNotes",
    listedWithNotes: true,
    countedByDefault: true,
    mood: true,
    stickers: true,
    reminders: true,
    hiddenByLabels: true,
    title: (preferences) => preferences.quickNoteTitles,
    help: "quick",
  },
  Habit: {
    name: "Habit",
    badge: true,
    exportFolder: "habits",
    menu: "habits",
    href: "/habits",
    featureSwitch: "habitTracker",
    listedWithNotes: false,
    countedByDefault: false,
    mood: false,
    stickers: false,
    reminders: false,
    hiddenByLabels: false,
    title: () => false,
    help: "habits",
  },
  Budget: {
    name: "Budget",
    badge: true,
    exportFolder: "budgets",
    menu: "budgets",
    href: "/budgets",
    featureSwitch: "budgets",
    listedWithNotes: false,
    countedByDefault: false,
    mood: false,
    stickers: false,
    reminders: false,
    hiddenByLabels: false,
    title: () => false,
    help: "budgets",
  },
} as const satisfies Record<NoteKind, NoteKindInfo>;

/** Every kind of note: exports and the trash cover them all. */
export const ALL_KINDS = Object.keys(NOTE_KINDS) as NoteKind[];

/** The side-menu item of each kind, in kind order. */
export type KindMenuItem = (typeof NOTE_KINDS)[NoteKind]["menu"];
export const KIND_MENU_ITEMS = ALL_KINDS.map((kind) => NOTE_KINDS[kind].menu) as KindMenuItem[];

/** Whether the kind's page is turned on. */
export function kindTurnedOn(kind: NoteKind, preferences: Preferences): boolean {
  const toggle: KindSwitch | null = NOTE_KINDS[kind].featureSwitch;
  return toggle === null || preferences[toggle];
}

/** The kinds the server counts when none are named (calendar, tags, labels): every kind but habits and budgets. */
export const COUNTED_BY_DEFAULT: NoteKind[] = ALL_KINDS.filter((kind) => NOTE_KINDS[kind].countedByDefault);

/** Whether notes of this kind can have a mood (the server keeps none for todo lists, habits and budgets). */
export const moodAllowed = (kind: NoteKind): boolean => NOTE_KINDS[kind].mood;

/** Whether stickers are offered where a note of this kind is written: notes and quick notes, as with moods. */
export const stickersAllowed = (kind: NoteKind): boolean => NOTE_KINDS[kind].stickers;
