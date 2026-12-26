import { Archive, Bell, CalendarCheck, CircleHelp, Hash, Home, ListTodo, Wallet, Zap, type LucideIcon } from "lucide-react";
import { ALL_KINDS, KIND_MENU_ITEMS, NOTE_KINDS, kindTurnedOn, type KindMenuItem, type KindSwitch } from "./noteKinds";
import type { NoteKind, Preferences } from "./types";

/** The side-menu items that are not a kind of note's page. */
const OTHER_ITEMS = ["reminders", "tags", "archive", "help"] as const;
export type MenuItemId = KindMenuItem | (typeof OTHER_ITEMS)[number];

/**
 * The side menu's items in their default order (the server knows the same names): each kind's page in the order of
 * lib/noteKinds.ts, then the rest. Settings is not one: it is the gear in the top bar, and saved orders that still
 * list it simply skip it.
 */
export const MENU_ITEMS: readonly MenuItemId[] = [...KIND_MENU_ITEMS, ...OTHER_ITEMS];

export interface MenuItemInfo {
  label: string;
  href: string;
  icon: LucideIcon;
  /** Whether the item shows, given the features the user has turned on. */
  shown: (preferences: Preferences) => boolean;
  /** The feature switch that hides it, if any. */
  feature?: string;
  /** The preference the item's eye in Settings → Side menu turns on and off; items without one always show. */
  toggle?: KindSwitch | "tags" | "archive" | "helpMenu";
}

/** Each kind's page in the menu. Its id, address and feature switch come from the note-kind registry (lib/noteKinds.ts). */
const KIND_MENU: Record<NoteKind, Pick<MenuItemInfo, "label" | "icon" | "feature">> = {
  Note: { label: "Home", icon: Home },
  Todo: { label: "Todo", icon: ListTodo, feature: "Todo lists" },
  Quick: { label: "Quick notes", icon: Zap, feature: "Quick notes" },
  Habit: { label: "Habits", icon: CalendarCheck, feature: "Habit tracker" },
  Budget: { label: "Budgets", icon: Wallet, feature: "Budgets" },
};

function kindItem(kind: NoteKind): MenuItemInfo {
  const { href, featureSwitch } = NOTE_KINDS[kind];
  const { label, icon, feature } = KIND_MENU[kind];
  const shown = (preferences: Preferences) => kindTurnedOn(kind, preferences);
  return featureSwitch === null ? { label, href, icon, shown } : { label, href, icon, shown, feature, toggle: featureSwitch };
}

export const MENU_INFO: Record<MenuItemId, MenuItemInfo> = {
  ...(Object.fromEntries(ALL_KINDS.map((kind) => [NOTE_KINDS[kind].menu, kindItem(kind)])) as Record<KindMenuItem, MenuItemInfo>),
  reminders: { label: "Reminders", href: "/reminders", icon: Bell, shown: () => true },
  tags: { label: "Tags", href: "/tags", icon: Hash, shown: (p) => p.tags, feature: "Tags page", toggle: "tags" },
  archive: { label: "Archive", href: "/archive", icon: Archive, shown: (p) => p.archive, feature: "Archive", toggle: "archive" },
  help: { label: "Help", href: "/help", icon: CircleHelp, shown: (p) => p.helpMenu, feature: "Help in the menu", toggle: "helpMenu" },
};

const isMenuItem = (value: string): value is MenuItemId => (MENU_ITEMS as readonly string[]).includes(value);

/**
 * Every menu item in the order the user chose (`menuOrder`, comma-separated). Items it leaves out, such as ones added
 * in a later version, follow in their default order; unknown or repeated names are ignored.
 */
export function menuOrder(saved: string): MenuItemId[] {
  const chosen: MenuItemId[] = [];
  for (const item of saved.split(",")) {
    if (isMenuItem(item) && !chosen.includes(item)) chosen.push(item);
  }
  return [...chosen, ...MENU_ITEMS.filter((item) => !chosen.includes(item))];
}

/** The value to save for an order: empty when it is the default order, so later changes to the default apply. */
export function saveMenuOrder(order: MenuItemId[]): string {
  return order.join(",") === MENU_ITEMS.join(",") ? "" : order.join(",");
}

/** The order with one item moved to another position. */
export function moveItem<T>(items: T[], from: number, to: number): T[] {
  if (from === to || from < 0 || to < 0 || from >= items.length || to >= items.length) return items;
  const next = [...items];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item!);
  return next;
}
