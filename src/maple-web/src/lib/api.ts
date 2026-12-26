import type { Note, NoteWire } from "./types";
import { ApiError } from "./apiError";
import { askToConfirm } from "./confirmation";
import type { OutboxEntry, Sender, Switches } from "./outbox";
import { decodeNote, encodeNewNote, encodeNoteUpdate, openMoodFromDevice } from "./noteCrypto";
import { request } from "./api/request";
import { changes, SEND_WAIT_MS } from "./api/saving";
import { authApi } from "./api/auth";
import { notesApi } from "./api/notes";
import { accountApi } from "./api/account";
import { remindersApi } from "./api/reminders";
import { adminApi } from "./api/admin";

export { ApiError } from "./apiError";
export {
  ENROLMENT_REQUIRED_EVENT,
  SESSION_KEY_WAIT_MS,
  TOKEN_WAIT_MS,
  antiforgeryHeaders,
  refreshAntiforgeryToken,
  request,
} from "./api/request";
export { SEND_WAIT_MS, SETTLE_WAIT_MS, WRITE_GIVE_UP_MS, onSyncRequest, syncNow } from "./api/saving";
export { copyFetcher, type NoteChanges, type NoteListParams } from "./api/notes";
export { uploadAttachment } from "./api/attachments";

/**
 * Before something the browser starts without an API request of its own (a download link, an export built in this
 * browser): asks the person to confirm unless this session already counts as confirmed. Resolves false when they
 * cancel.
 */
export async function ensureConfirmed(): Promise<boolean> {
  const { confirmedUntilUtc } = await api.confirmation.status();
  return confirmedUntilUtc !== null || (await askToConfirm());
}

// Each area lives in lib/api/; `api` joins them, in this order, into the one object the app and its tests use.
export const api = {
  ...authApi,
  ...notesApi,
  ...accountApi,
  ...remindersApi,
  ...adminApi,
};

/** Sends the changes kept on this device (lib/outbox.ts) through the API. */
export const outboxSender: Sender = {
  async create(entry: OutboxEntry, content: string): Promise<Note> {
    const mood = await openMoodFromDevice(entry.noteId, entry);
    // Restoring is idempotent by ID, so a note whose first send got through without an answer is not added twice, and it
    // keeps the time it was written. A daily note keeps its day unless another device started that day's note meanwhile.
    const note = {
      id: entry.noteId,
      content,
      createdAt: new Date(entry.createdAtUtc),
      updatedAt: new Date(entry.changedAtUtc),
      pinned: entry.isPinned,
      archived: false,
      kind: entry.kind,
      dailyDate: entry.dailyDate,
      mood,
    };
    const labelIds = entry.labelIds ?? [];
    try {
      return (await api.importNote(note, entry.attachmentIds, labelIds, SEND_WAIT_MS)).note;
    } catch (error) {
      // A label deleted (on another device) while the note waited here must not keep the note itself from the server.
      if (labelIds.length === 0 || !(error instanceof ApiError) || !error.fieldError("labelIds")) throw error;
      return (await api.importNote(note, entry.attachmentIds, [], SEND_WAIT_MS)).note;
    }
  },
  async update(entry: OutboxEntry, content: string): Promise<Note> {
    const mood = await openMoodFromDevice(entry.noteId, entry);
    const fields = await encodeNoteUpdate(entry.noteId, content, mood);
    // Text written online is saved as it always was: the last save wins. Text written offline is sent with the version
    // it was made to, and the server refuses it if the note changed meanwhile (lib/outbox.ts keeps it as a new note).
    const version = entry.madeOnline ? {} : { expectedUpdatedAtUtc: entry.baseUpdatedAtUtc };
    const body = { ...fields, attachmentIds: entry.attachmentIds, ...version };
    return changes(await decodeNote(await request<NoteWire>("PUT", `/api/v1/notes/${entry.noteId}`, body, true, true, SEND_WAIT_MS)));
  },
  async current(noteId: string): Promise<Note | null> {
    try {
      return await decodeNote(await request<NoteWire>("GET", `/api/v1/notes/${noteId}`, undefined, true, true, SEND_WAIT_MS));
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) return null;
      throw error;
    }
  },
  async saveCopy(entry: OutboxEntry, content: string): Promise<void> {
    // Habits keep their kind; a copy of a daily note is an ordinary note, since the day already has one.
    const mood = await openMoodFromDevice(entry.noteId, entry);
    const fields = await encodeNewNote(content, entry.kind, mood);
    await request<NoteWire>("POST", "/api/v1/notes", { ...fields, attachmentIds: [], kind: entry.kind }, true, true, SEND_WAIT_MS);
  },
  async patch(noteId: string, switches: Switches): Promise<void> {
    changes(await request<NoteWire>("PATCH", `/api/v1/notes/${noteId}`, switches, true, true, SEND_WAIT_MS));
  },
};
