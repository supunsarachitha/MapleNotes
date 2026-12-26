import type {
  EmptyTrashResult,
  Label,
  LabelColor,
  LabelWire,
  LinkPreview,
  Note,
  NoteKind,
  NoteMood,
  NotePage,
  NotePageWire,
  NoteState,
  NoteWire,
  Tag,
  TagWire,
} from "../types";
import { moodAllowed } from "../types";
import { uuidv7 } from "../../crypto/encoding";
import { ApiError } from "../apiError";
import { calendarFromCopy, labelsFromCopy, listFromCopy, tagsFromCopy } from "../copyQuery";
import { copyUsable, readCopy, type CopyFetcher } from "../noteCopy";
import { answerFromCopy, MISSING, readWithCopy, SEARCH_WAIT_MS, type OpenedCopy } from "../offlineReads";
import { canKeepOffline, keepEdit, keepNewNote, keepSwitch, pendingDailyNote, pendingNote, withPendingChanges, type Switches } from "../outbox";
import {
  decodeLabels,
  decodeNote,
  decodeTags,
  encodeLabelName,
  encodeNewLabel,
  encodeImport,
  encodeNewNote,
  encodeNoteUpdate,
  matchesSearch,
  needsTagList,
  readsEndToEnd,
  tagFilterParams,
} from "../noteCrypto";
import { request, query } from "./request";
import { saveOrKeep, changes, settle } from "./saving";

// The server cannot read end-to-end notes, so for an account with such notes the browser searches: it scans pages of
// notes, as the server's own search does, and returns the matches with the cursor to continue from.
const SEARCH_BATCH = 100;
const SEARCH_SCAN_LIMIT = 5_000;

// How the copy of every note on this device (lib/noteCopy.ts) answers each read. The same readers serve a read the
// server cannot answer (readWithCopy) and the answer shown at once while the server's is on its way (api.fromCopy).
const tagsInCopy = (kinds?: NoteKind[]) => async (copy: OpenedCopy) => tagsFromCopy(await copy.notes(), kinds);
const notesInCopy = (params: NoteListParams) => async (copy: OpenedCopy) =>
  listFromCopy(await copy.notes(), params, { labels: copy.labels, labelsOn: copy.labelsOn }) ?? MISSING;
const calendarInCopy = (from: string, to: string, timeZone: string, kinds: NoteKind[]) => async (copy: OpenedCopy) =>
  calendarFromCopy(await copy.notes(), from, to, timeZone, kinds);
// Archived notes are not in the copy; a note written here and not sent yet is answered from the change kept for it.
const noteInCopy = (id: string) => async (copy: OpenedCopy) => (await pendingNote(id, (await copy.note(id)) ?? undefined)) ?? MISSING;
const labelsInCopy = (kinds?: NoteKind[]) => async (copy: OpenedCopy) => labelsFromCopy(copy.labels, await copy.notes(), kinds);
const dailyInCopy = (date: string) => async (copy: OpenedCopy) => {
  const note = (await copy.notes()).find((candidate) => candidate.dailyDate === date);
  return note ? withPendingNote(note) : pendingDailyNote(date);
};

/**
 * A note with the change this device has not sent yet shown in it (lib/outbox.ts), or null when that change archived it
 * or moved it to the trash here (a daily note then no longer shows as the day's note).
 */
async function withPendingNote(note: Note): Promise<Note | null> {
  return (await withPendingChanges({ items: [note], nextCursor: null }, { state: "active", kinds: [], firstPage: false })).items[0] ?? null;
}

async function listTags(kinds?: NoteKind[]): Promise<Tag[]> {
  return readWithCopy(
    async (timeoutMs) => decodeTags(await request<TagWire[]>("GET", `/api/v1/tags${query({ kind: kinds })}`, undefined, true, true, timeoutMs)),
    tagsInCopy(kinds),
  );
}

/**
 * Notes from the server (or, when it cannot be reached, from the copy of every note on this device, lib/noteCopy.ts),
 * with the changes this device has not sent yet shown in them (lib/outbox.ts).
 */
async function listNotes(params: NoteListParams): Promise<NotePage> {
  const page = await readWithCopy((timeoutMs) => fetchNotes(params, timeoutMs), notesInCopy(params), params.q ? SEARCH_WAIT_MS : undefined);
  return withPendingIn(page, params);
}

/** The changes this device has not sent yet, shown in a page of notes (lib/outbox.ts). */
function withPendingIn(page: NotePage, params: NoteListParams): Promise<NotePage> {
  return withPendingChanges(
    page,
    {
      state: params.state,
      kinds: params.kinds ?? ["Note"],
      firstPage: !params.cursor,
      tag: params.tag,
      label: params.label,
      q: params.q,
      createdFrom: params.createdFrom,
      createdBefore: params.createdBefore,
    },
    noteFromCopy,
  );
}

/** A note as the copy of every note on this device holds it (pinned or moved out of the archive here, for example). */
async function noteFromCopy(id: string): Promise<Note | null> {
  if (!(await copyUsable())) return null;
  const item = (await readCopy())?.notes.find((candidate) => candidate.id === id);
  return item ? decodeNote(item.wire) : null;
}

async function fetchNotes(params: NoteListParams, timeoutMs?: number): Promise<NotePage> {
  if (params.tag && needsTagList()) decodeTags(await request<TagWire[]>("GET", "/api/v1/tags", undefined, true, true, timeoutMs)); // e.g. a link straight to ?tag=work: find work/… first
  const { tag, kinds, ...fields } = params;
  const rest = { ...fields, kind: kinds };
  const filter = tag ? await tagFilterParams(tag) : {};
  if (!params.q || !readsEndToEnd()) {
    const page = await request<NotePageWire>("GET", `/api/v1/notes${query({ ...rest, ...filter })}`, undefined, true, true, timeoutMs);
    return { items: await Promise.all(page.items.map(decodeNote)), nextCursor: page.nextCursor };
  }

  const limit = params.limit ?? 20;
  const matches: Note[] = [];
  let cursor = params.cursor;
  for (let scanned = 0; ; ) {
    const page = await request<NotePageWire>(
      "GET",
      `/api/v1/notes${query({ state: params.state, kind: kinds, label: params.label, createdFrom: params.createdFrom, createdBefore: params.createdBefore, cursor, limit: SEARCH_BATCH, ...filter })}`,
      undefined,
      true,
      true,
      timeoutMs,
    );
    const notes = await Promise.all(page.items.map(decodeNote));
    matches.push(...notes.filter((note) => matchesSearch(note, params.q!)));
    scanned += notes.length;
    if (!page.nextCursor) return { items: matches, nextCursor: null };
    if (matches.length >= limit || scanned >= SEARCH_SCAN_LIMIT) return { items: matches, nextCursor: page.nextCursor };
    cursor = page.nextCursor;
  }
}

export interface NoteListParams {
  state: NoteState;
  /** Which kinds of notes; the server's default is the timeline ("Note"). */
  kinds?: NoteKind[];
  /** Only notes created from this instant (ISO 8601)… */
  createdFrom?: string;
  /** …and before this one. */
  createdBefore?: string;
  cursor?: string;
  limit?: number;
  tag?: string;
  /** Only notes with this label (its ID). */
  label?: string;
  q?: string;
}

/** The longest note the server accepts (NoteService.MaxContentLength). */
export const MAX_CONTENT_LENGTH = 100_000;

/**
 * Refuses text the server would refuse for its length before it is kept on this device: kept, it would be refused
 * later, in the background, and the person would no longer have it in front of them.
 */
function checkLength(content: string): void {
  if (content.length <= MAX_CONTENT_LENGTH) return;
  const message = `A note can be at most ${MAX_CONTENT_LENGTH.toLocaleString("en-US")} characters long.`;
  throw new ApiError(400, { title: message, status: 400, errors: { content: [message] } });
}

/** The switches of a change, when it changes nothing else (only those can be kept offline); null otherwise. */
function onlySwitches(patch: NoteChanges): Switches | null {
  const { isPinned, isArchived, isTrashed, ...rest } = patch;
  if (Object.values(rest).some((value) => value !== undefined)) return null;
  const switches: Switches = {
    ...(isPinned !== undefined ? { isPinned } : {}),
    ...(isArchived !== undefined ? { isArchived } : {}),
    ...(isTrashed !== undefined ? { isTrashed } : {}),
  };
  return Object.keys(switches).length > 0 ? switches : null;
}

export interface NoteChanges {
  isPinned?: boolean;
  isArchived?: boolean;
  kind?: NoteKind;
  /** Move to the trash, or restore from it. */
  isTrashed?: boolean;
  /** The complete set of labels the note should have. */
  labelIds?: string[];
}

/** Notes, labels and tags (lib/api.ts joins every area into `api`). */
export const notesApi = {
  /** Notes, decrypted; searches and tag filters also cover end-to-end notes (see noteCrypto.ts). */
  listNotes,

  async createNote(
    content: string,
    attachmentIds: string[],
    options: { isPinned?: boolean; kind?: NoteKind; dailyDate?: string; mood?: NoteMood | null; labelIds?: string[] } = {},
  ): Promise<Note> {
    const { isPinned = false, kind = "Note", dailyDate, mood, labelIds } = options;
    checkLength(content);
    // The note's ID is chosen here and sent with it: the server answers a second send of it with the note it already
    // has, so a send whose answer was lost, sent again later from the outbox, does not add the note twice.
    const id = uuidv7();
    const labels = labelIds && labelIds.length > 0 ? { labelIds } : {};
    return saveOrKeep(
      async (timeoutMs) => {
        const fields = await encodeNewNote(content, kind, mood, id);
        const body = { ...fields, attachmentIds, isPinned, kind, dailyDate, ...labels };
        return changes(await decodeNote(await request<NoteWire>("POST", "/api/v1/notes", body, true, true, timeoutMs)));
      },
      // Kept on this device at once and sent in the background (lib/outbox.ts).
      () => keepNewNote(content, attachmentIds, options, id),
    );
  },

  /** How many active notes of these kinds were created on each day from `from` to `to` (yyyy-MM-dd), in a time zone. */
  calendar: (from: string, to: string, timeZone: string, kinds: NoteKind[]) =>
    readWithCopy(
      (timeoutMs) =>
        request<Array<{ date: string; count: number }>>("GET", `/api/v1/notes/calendar${query({ from, to, timeZone, kind: kinds })}`, undefined, true, true, timeoutMs),
      calendarInCopy(from, to, timeZone, kinds),
    ),

  /** A link's title, description and site, fetched by the server; null when the page has none. */
  async linkPreview(url: string): Promise<LinkPreview | null> {
    return (await request<LinkPreview | undefined>("GET", `/api/v1/link-preview${query({ url })}`)) ?? null;
  },

  /** Which of these note IDs the account already has (at most 500 at a time). */
  async existingNotes(ids: string[]): Promise<string[]> {
    return (await request<{ existing: string[] }>("POST", "/api/v1/notes/import/existing", { ids })).existing;
  },

  /**
   * Restores one note with its original ID, dates, state, kind, daily date, mood and labels (the account's own, at most 20).
   * A note the account already has is left as it is (`imported: false`). An end-to-end note whose ID another account uses is encrypted again for a new ID.
   */
  async importNote(
    note: {
      id: string | null;
      content: string;
      createdAt: Date;
      updatedAt: Date;
      pinned: boolean;
      archived: boolean;
      kind: NoteKind;
      dailyDate: string | null;
      mood?: NoteMood | null;
    },
    attachmentIds: string[],
    labelIds: string[] = [],
    timeoutMs?: number,
  ): Promise<{ imported: boolean; note: Note }> {
    const body = {
      createdAtUtc: note.createdAt.toISOString(),
      updatedAtUtc: note.updatedAt.toISOString(),
      attachmentIds,
      isPinned: note.pinned,
      isArchived: note.archived,
      kind: note.kind,
      dailyDate: note.dailyDate,
      labelIds,
    };
    const send = async (fresh: boolean) => {
      const result = await request<{ imported: boolean; note: NoteWire }>(
        "POST",
        "/api/v1/notes/import",
        { ...body, ...(await encodeImport(note.id, note.content, fresh, note.kind, note.mood)) },
        true,
        true,
        timeoutMs,
      );
      return { imported: result.imported, note: changes(await decodeNote(result.note)) };
    };
    try {
      return await send(false);
    } catch (error) {
      if (!(error instanceof ApiError) || error.status !== 409 || !readsEndToEnd()) throw error;
      return send(true);
    }
  },

  /** One note, or null when it no longer exists. */
  async note(id: string): Promise<Note | null> {
    return readWithCopy(
      async (timeoutMs) => {
        try {
          return await pendingNote(id, await decodeNote(await request<NoteWire>("GET", `/api/v1/notes/${id}`, undefined, true, true, timeoutMs)));
        } catch (error) {
          // Not on the server (yet): a note written here is sent in the background.
          if (error instanceof ApiError && error.status === 404) return pendingNote(id);
          throw error;
        }
      },
      noteInCopy(id),
    );
  },

  /** The daily note of a day (`yyyy-MM-dd`), or null when the day has none yet. */
  async dailyNote(date: string): Promise<Note | null> {
    return readWithCopy(
      async (timeoutMs) => {
        try {
          return await withPendingNote(await decodeNote(await request<NoteWire>("GET", `/api/v1/notes/daily/${date}`, undefined, true, true, timeoutMs)));
        } catch (error) {
          if (!(error instanceof ApiError) || (error.status !== 404 && !canKeepOffline(error.status))) throw error;
          // The day's note may have been started offline, on this device.
          const pending = await pendingDailyNote(date);
          if (pending || error.status === 404) return pending;
          throw error;
        }
      },
      dailyInCopy(date),
    );
  },

  /**
   * Replaces a note's text, and its mood unless `mood` is undefined (null takes it off). `seen` is the note as it was
   * shown: with it, an edit that cannot reach the server is kept on this device and sent later, and only if the note
   * has not been edited elsewhere meanwhile (lib/outbox.ts).
   */
  async updateNote(id: string, content: string, attachmentIds: string[], seen?: Note, mood?: NoteMood | null): Promise<Note> {
    checkLength(content);
    return saveOrKeep(
      async (timeoutMs) => {
        // End-to-end notes that can have a mood always send one, so requests do not show which notes have one.
        const sentMood = mood === undefined && readsEndToEnd() && seen && moodAllowed(seen.kind) ? (seen.mood ?? null) : mood;
        const fields = await encodeNoteUpdate(id, content, sentMood);
        return changes(await decodeNote(await request<NoteWire>("PUT", `/api/v1/notes/${id}`, { ...fields, attachmentIds }, true, true, timeoutMs)));
      },
      // Kept on this device at once, behind any change already waiting for the note, and sent in the background.
      seen ? () => keepEdit(seen, content, attachmentIds, mood) : null,
    );
  },

  /**
   * Changes a note's pinning, archiving, trash, kind or labels. With `seen` (the note as it was shown), pinning,
   * archiving and the trash are saved like an edit (`saveOrKeep`): kept on this device at once and sent in the
   * background in the order they were made; the most recent change wins (lib/outbox.ts). Kinds and labels still need
   * the server, after this device has sent what it keeps for the note.
   */
  async patchNote(id: string, patch: NoteChanges, seen?: Note): Promise<Note> {
    const send = async (timeoutMs?: number) =>
      changes(await decodeNote(await request<NoteWire>("PATCH", `/api/v1/notes/${id}`, patch, true, true, timeoutMs)));
    const switches = onlySwitches(patch);
    if (!seen || !switches) {
      await settle(id);
      return send();
    }
    return saveOrKeep(send, () => keepSwitch(seen, switches));
  },

  /** Deletes a note for good, whether or not it is in the trash. */
  deleteNote: async (id: string) => {
    await settle(id); // a change kept here would otherwise bring it back
    return changes(await request<void>("DELETE", `/api/v1/notes/${id}`));
  },

  /** Deletes every note in the trash for good. */
  emptyTrash: () => request<EmptyTrashResult>("DELETE", "/api/v1/notes/trash"),

  /** Coloured labels, with end-to-end names decrypted (and encrypted when saved, see noteCrypto.ts). */
  labels: {
    async list(kinds?: NoteKind[]): Promise<Label[]> {
      return decodeLabels(
        await readWithCopy(
          (timeoutMs) => request<LabelWire[]>("GET", `/api/v1/labels${query({ kind: kinds })}`, undefined, true, true, timeoutMs),
          labelsInCopy(kinds),
        ),
      );
    },
    async create(name: string, color: LabelColor): Promise<Label> {
      const wire = await request<LabelWire>("POST", "/api/v1/labels", { ...(await encodeNewLabel(name)), color });
      return changes((await decodeLabels([wire]))[0]!);
    },
    async update(id: string, edit: { name?: string; color?: LabelColor; hideNotes?: boolean }): Promise<Label> {
      const name = edit.name === undefined ? {} : await encodeLabelName(id, edit.name);
      const wire = await request<LabelWire>("PUT", `/api/v1/labels/${id}`, { ...name, color: edit.color, hideNotes: edit.hideNotes });
      return changes((await decodeLabels([wire]))[0]!);
    },
    remove: async (id: string) => changes(await request<void>("DELETE", `/api/v1/labels/${id}`)),
  },

  /** Tags with end-to-end tag names decrypted. */
  listTags,

  /**
   * The same reads answered by the copy of every note on this device alone, with the changes not sent yet shown in
   * them: shown at once while the server's answer is on its way (lib/copyFirst.ts). Each resolves undefined when this
   * device holds no complete copy, or the copy does not hold what was asked for (the archive, the trash).
   */
  fromCopy: {
    async listNotes(params: NoteListParams): Promise<NotePage | undefined> {
      const page = await answerFromCopy(notesInCopy(params));
      return page && withPendingIn(page, params);
    },
    note: (id: string): Promise<Note | null | undefined> => answerFromCopy(noteInCopy(id)),
    dailyNote: (date: string): Promise<Note | null | undefined> => answerFromCopy(dailyInCopy(date)),
    calendar: (from: string, to: string, timeZone: string, kinds: NoteKind[]) => answerFromCopy(calendarInCopy(from, to, timeZone, kinds)),
    listTags: (kinds?: NoteKind[]): Promise<Tag[] | undefined> => answerFromCopy(tagsInCopy(kinds)),
    async labels(kinds?: NoteKind[]): Promise<Label[] | undefined> {
      const wires = await answerFromCopy(labelsInCopy(kinds));
      return wires && decodeLabels(wires);
    },
  },

  deleteAttachment: async (id: string) => changes(await request<void>("DELETE", `/api/v1/attachments/${id}`)),
};

/** How the copy of every note on this device fetches from the API (lib/noteCopy.ts); the requests are never kept. */
export const copyFetcher: CopyFetcher = {
  versions: async () =>
    (await request<{ items: Array<{ id: string; version: string }> }>("GET", "/api/v1/notes/versions", undefined, true, false, COPY_FETCH_WAIT_MS)).items,
  batch: (ids) => request<NoteWire[]>("POST", "/api/v1/notes/batch", { ids }, true, false, COPY_FETCH_WAIT_MS),
  labels: () => request<LabelWire[]>("GET", "/api/v1/labels", undefined, true, false, COPY_FETCH_WAIT_MS),
};

/** A refresh of the copy gives up on a request after this long; the next refresh tries again. */
const COPY_FETCH_WAIT_MS = 30_000;
