import { MENU_INFO, MENU_ITEMS } from "./menu";

// Searching Settings: a fixed index of the settings on each section's page, and a small word-prefix matcher.
// Each entry points at an element on its section's page by id (settingAnchor), so a result can open the section and
// scroll to the setting. SettingsPage.test.tsx renders every section and checks each anchor is there.

/** The id of a setting's element on its page: "setting-" and the label in lower case, words joined by dashes. */
export function settingAnchor(label: string): string {
  return `setting-${words(label).join("-")}`;
}

/** One searchable setting. */
export interface SettingsEntry {
  /** The section it is in: /settings/{section}. */
  section: string;
  /** The card it is in, when that is not the setting itself. */
  group?: string;
  /** Its name, as on the page. */
  label: string;
  /** Other words people may search for it by. */
  keywords?: string[];
  /** The id of its element on the section's page; settingAnchor(label) unless given. */
  anchor?: string;
  /** Shown only to accounts with an end-to-end key (like the Recovery key card). */
  endToEndOnly?: boolean;
}

/** A section of Settings as the search sees it (SETTINGS_SECTIONS). */
export interface SearchableSection {
  id: string;
  title: string;
  summary: string;
}

/** One search result: a setting, or a whole section (no anchor). */
export interface SettingsResult {
  key: string;
  section: string;
  sectionTitle: string;
  label: string;
  /** Where it is ("Section → group"), or for a section what it holds. */
  path: string;
  anchor: string | null;
  score: number;
}

/** Every setting, in the order of the pages. */
/** The side-menu items Settings → Side menu can hide, by name ("todo", "quick notes", … "help"), as search words. */
const SWITCHABLE_MENU_ITEMS = MENU_ITEMS.filter((id) => MENU_INFO[id].toggle).map((id) => MENU_INFO[id].label.toLowerCase());

export const SETTINGS_INDEX: SettingsEntry[] = [
  // Account
  { section: "account", label: "Profile", keywords: ["display name", "name", "username", "role", "member since"] },
  { section: "account", label: "Storage", keywords: ["space", "usage", "quota", "size", "disk"] },
  { section: "account", label: "Delete account", keywords: ["remove account", "close account", "erase"] },

  // Appearance
  { section: "appearance", group: "Appearance", label: "Theme", keywords: ["light", "dark", "dark mode", "light or dark", "device", "system", "night"] },
  { section: "appearance", group: "Appearance", label: "Accent colour", keywords: ["color", "colour", "accent", "maple", "brand"] },
  { section: "appearance", group: "Appearance", label: "Week starts on", keywords: ["week start", "first day", "monday", "sunday", "saturday", "calendar", "language", "locale"] },
  { section: "appearance", group: "Appearance", label: "Time zone", keywords: ["timezone", "zone", "clock", "utc", "time"] },
  { section: "appearance", group: "Appearance", label: "Note text size", keywords: ["font", "font size", "text size", "bigger", "smaller", "large", "zoom"] },
  { section: "appearance", group: "Appearance", label: "Menu text size", keywords: ["font", "font size", "sidebar", "side menu", "bigger", "smaller"] },

  // Side menu
  { section: "menu", label: "Menu items", keywords: ["order", "reorder", "arrange", "hide", "show", "sidebar", ...SWITCHABLE_MENU_ITEMS] },
  { section: "menu", group: "Below the menu", label: "Calendar", keywords: ["month", "sidebar"] },

  // Writing
  { section: "writing", group: "Titles and dates", label: "Note titles", keywords: ["title", "heading"] },
  { section: "writing", group: "Titles and dates", label: "Start titles with today's date", keywords: ["date in title", "today"] },
  { section: "writing", group: "Titles and dates", label: "Titles on quick notes", keywords: ["quick note title"] },
  { section: "writing", group: "Titles and dates", label: "Date format", keywords: ["dates", "day month year", "format"] },
  { section: "writing", group: "Editing", label: "Open the editor in full screen", keywords: ["fullscreen", "distraction free", "focus mode", "editor"] },
  { section: "writing", group: "Editing", label: "Suggest tags while typing", keywords: ["tags", "hashtag", "autocomplete", "suggestions"] },
  { section: "writing", group: "Editing", label: "Double-tap to edit", keywords: ["double click", "tap", "edit"] },
  { section: "writing", group: "Editing", label: "Add the time when a note opens", keywords: ["time", "timestamp", "stamp", "clock", "journal", "log"] },
  { section: "writing", group: "Extras", label: "Daily notes", keywords: ["today", "journal", "diary"] },
  { section: "writing", group: "Extras", label: "Daily-note template", keywords: ["template", "journal", "daily template"] },
  { section: "writing", group: "Extras", label: "Mood tracker", keywords: ["mood", "smiley", "feelings", "emotion"] },
  { section: "writing", group: "Extras", label: "Stickers", keywords: ["sticker", "emoji", "pictures"] },
  { section: "writing", group: "Extras", label: "Sticker packs", keywords: ["sticker pack", "zip"] },

  // Notes & files
  { section: "notes", group: "Deleting, photos and links", label: "Trash", keywords: ["delete", "deleted", "bin", "recycle", "restore"] },
  { section: "notes", group: "Deleting, photos and links", label: "Keep deleted notes", keywords: ["trash days", "retention", "empty trash", "delete"] },
  { section: "notes", group: "Deleting, photos and links", label: "Shrink photos before uploading", keywords: ["photos", "images", "pictures", "resize", "compress", "webp", "jpeg", "upload"] },
  { section: "notes", group: "Deleting, photos and links", label: "Photo size", keywords: ["image size", "resolution", "quality", "pixels"] },
  { section: "notes", group: "Deleting, photos and links", label: "Link previews", keywords: ["links", "url", "preview", "privacy"] },
  {
    section: "notes",
    group: "Offline",
    label: "Keep all notes on this device",
    keywords: ["offline", "download", "sync", "airplane", "no connection", "cache", "device", "storage", "space", "update now"],
  },

  // Notifications
  { section: "notifications", label: "Notifications", keywords: ["reminders", "push", "alerts", "notify", "test notification"] },

  // Budgets
  { section: "budgets", group: "Money", label: "Currency", keywords: ["money", "dollar", "euro", "pound", "rupee", "symbol"] },
  { section: "budgets", group: "Forecast", label: "Allowance for surprises", keywords: ["contingency", "percentage", "buffer", "forecast", "extra"] },

  // Labels
  { section: "labels", group: "Labels", label: "Use labels", keywords: ["labels", "colours", "categories"] },
  { section: "labels", label: "Add labels to new notes", keywords: ["default labels", "new notes"] },
  { section: "labels", label: "Your labels", keywords: ["rename", "recolour", "colour", "delete label", "hide label", "create label"] },

  // Backup & data
  { section: "data", label: "Backup & restore", keywords: ["export", "backup", "download", "zip", "markdown", "html", "json", "pdf"] },
  { section: "data", group: "Backup & restore", label: "Restore", keywords: ["import", "upload", "backup", "zip", "md", "txt"] },
  { section: "data", label: "Trash", keywords: ["deleted", "bin", "recycle", "restore", "open the trash"] },
  { section: "data", label: "Delete all notes and files", keywords: ["start over", "wipe", "erase", "reset", "delete"] },

  // Privacy & security
  { section: "security", label: "Password", keywords: ["change password", "sign in"] },
  { section: "security", label: "Two-factor sign-in", keywords: ["2fa", "two factor", "totp", "authenticator", "mfa", "otp", "code", "recovery codes"] },
  { section: "security", label: "Passkeys", keywords: ["passkey", "fingerprint", "face", "webauthn", "biometric", "security key", "pin"] },
  { section: "security", label: "Encryption", keywords: ["end-to-end", "e2ee", "end to end", "at rest", "encrypt"] },
  { section: "security", label: "Recovery key", keywords: ["recovery", "lost password", "end-to-end"], endToEndOnly: true },
  { section: "security", label: "Sessions", keywords: ["devices", "sign out", "signed in", "log out", "sign out everywhere"] },

  // Administration
  { section: "admin", group: "Administration", label: "Server storage", keywords: ["disk", "database", "space", "backups"] },
  { section: "admin", group: "Administration", label: "Open registration", keywords: ["sign up", "signups", "register", "new accounts"] },
  { section: "admin", group: "Administration", label: "Storage limit", keywords: ["quota", "space", "limit"] },
  { section: "admin", group: "Administration", label: "Stay signed in for", keywords: ["session length", "keep me signed in", "days"] },
  { section: "admin", group: "Administration", label: "Require a second factor", keywords: ["2fa", "two-factor", "passkey", "enforce", "policy", "mfa"] },
  { section: "admin", group: "Administration", label: "Name and icon", keywords: ["app name", "branding", "logo", "icon"] },
  { section: "admin", group: "Administration", label: "Accounts", keywords: ["users", "members", "administrators", "reset password", "delete user"] },
  {
    section: "admin",
    label: "Backup to a folder",
    keywords: ["backup", "back up now", "nas", "smb", "cifs", "share", "network drive", "synology", "schedule", "nightly", "restore", "check folder"],
  },
  { section: "admin", group: "Backup to a folder", label: "Back up now", keywords: ["backup now", "run backup"] },
  { section: "admin", label: "Audit log", keywords: ["log", "history", "events", "sign-ins"] },

  // About
  { section: "about", label: "About", keywords: ["version", "verify this app", "fingerprints", "genuine", "integrity", "release"] },
];

/** Lower-case words without accents: "Two-factor sign-in" → two, factor, sign, in. */
function words(text: string): string[] {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replaceAll("'", "")
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}

/** Whether every query word starts a word of the text, in any order. */
function allPrefix(query: string[], text: string[]): boolean {
  return query.every((q) => text.some((word) => word.startsWith(q)));
}

/**
 * Scores how well a query matches one candidate; 0 means not at all. Every word of the query must start a word of
 * the label, a keyword, the group or section title, or the summary. Better places score higher: the label starting
 * with the query, then the label's words, keywords, where it is, and last the section's summary.
 */
function score(query: string[], label: string, keywords: string[], where: string[], summary: string): number {
  const labelWords = words(label);
  if (labelWords.join(" ").startsWith(query.join(" "))) return 100;
  if (allPrefix(query, labelWords)) return 80;
  if (keywords.some((keyword) => allPrefix(query, words(keyword)))) return 60;
  const everything = [...labelWords, ...keywords.flatMap(words), ...where.flatMap(words)];
  if (allPrefix(query, everything)) return 40;
  if (allPrefix(query, [...everything, ...words(summary)])) return 20;
  return 0;
}

/**
 * The settings and sections matching a query, best first (then in page order). Only the given sections are searched,
 * so hidden sections (Administration for members, Budgets while it is off) never show up.
 */
export function searchSettings(
  query: string,
  sections: SearchableSection[],
  options: { endToEnd?: boolean; entries?: SettingsEntry[] } = {},
): SettingsResult[] {
  const asked = words(query);
  if (asked.length === 0) return [];
  const results: SettingsResult[] = [];
  const entries = options.entries ?? SETTINGS_INDEX;
  sections.forEach((section) => {
    // A section with a setting of the same name (Notifications, About) shows once, as that setting.
    if (entries.some((entry) => entry.section === section.id && entry.label === section.title)) return;
    const sectionScore = score(asked, section.title, [], [], section.summary);
    if (sectionScore > 0) {
      results.push({
        key: section.id,
        section: section.id,
        sectionTitle: section.title,
        label: section.title,
        path: section.summary,
        anchor: null,
        // A section ranks just above its own settings that match only as well.
        score: sectionScore + 1,
      });
    }
  });
  entries.forEach((entry) => {
    const section = sections.find((candidate) => candidate.id === entry.section);
    if (!section || (entry.endToEndOnly && !options.endToEnd)) return;
    const entryScore = score(asked, entry.label, entry.keywords ?? [], [entry.group ?? "", section.title], entry.label === section.title ? section.summary : "");
    if (entryScore === 0) return;
    const group = entry.group && entry.group !== section.title && entry.group !== entry.label ? entry.group : null;
    results.push({
      key: `${entry.section}/${entry.label}`,
      section: entry.section,
      sectionTitle: section.title,
      label: entry.label,
      path: group ? `${section.title} → ${group}` : section.title,
      anchor: entry.anchor ?? settingAnchor(entry.label),
      score: entryScore,
    });
  });
  // Array.prototype.sort is stable, so equal scores keep the page order.
  return results.sort((a, b) => b.score - a.score);
}
