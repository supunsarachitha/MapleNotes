import { ALL_KINDS, NOTE_KINDS, kindTurnedOn } from "./noteKinds";
import { usePreferences } from "./preferences";
import type { NoteKind, Preferences } from "./types";

export { ALL_KINDS };

/**
 * The kinds of notes the user has turned on: searches, tag views and the archive cover these. Habits never appear
 * among notes; the Habits page lists them, and budgets likewise stay on the Budgets page (`listedWithNotes`).
 */
export function enabledKinds(preferences: Preferences): NoteKind[] {
  return ALL_KINDS.filter((kind) => NOTE_KINDS[kind].listedWithNotes && kindTurnedOn(kind, preferences));
}

export function useEnabledKinds(): NoteKind[] {
  return enabledKinds(usePreferences());
}
