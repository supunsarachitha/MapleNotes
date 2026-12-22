import type {
  AdminUser,
  AuditFilter,
  BackupCheck,
  BackupSettings,
  BackupStatus,
  PushDevice,
  SignedInSession,
  SignInNotice,
  Reminder,
  ReminderRepeat,
  AuditPage,
  AuditVerification,
  Attachment,
  AttachmentWire,
  AuthStatus,
  CompactResult,
  ConfirmationStatus,
  ConversionBatch,
  CredentialProof,
  DeletedContent,
  EmptyTrashResult,
  EncryptedNoteWire,
  EncryptionMode,
  EncryptionStatus,
  KdfParamsWire,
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
  InstanceSettings,
  InstanceStorage,
  Preferences,
  Prelogin,
  StorageUsage,
  ProblemDetails,
  Tag,
  TagWire,
  Passkey,
  PasskeyCreationOptions,
  PasskeyRequestOptions,
  PasskeyUnlockKey,
  TwoFactorSetup,
  TwoFactorStatus,
  User,
  UserRole,
} from "./types";
import { moodAllowed } from "./types";
import { uuidv7 } from "../crypto/encoding";
import { ApiError, isConfirmationRequired, isEnrolmentRequired } from "./apiError";
import { askToConfirm } from "./confirmation";
import type { NewPasskeyWire, PasskeyAssertionWire } from "./passkeys";
import { isSavedAnswer, noteApiResponse } from "./offline";
import { calendarFromCopy, labelsFromCopy, listFromCopy, tagsFromCopy } from "./copyQuery";
import { copyChanged, copyUsable, forgetCopy, readCopy, type CopyFetcher } from "./noteCopy";
import {
  answerFromCopy,
  COPY_WAIT_MS,
  isUnreachable,
  markUnreachable,
  MISSING,
  readWithCopy,
  resetReach,
  SEARCH_WAIT_MS,
  serverKnownUnreachable,
  type OpenedCopy,
} from "./offlineReads";
import {
  canKeepOffline,
  forgetPendingChanges,
  hasPendingChange,
  keepEdit,
  keepsChanges,
  keepNewNote,
  keepSwitch,
  pendingDailyNote,
  withPendingChanges,
  type OutboxEntry,
  type Sender,
  type Switches,
} from "./outbox";
import {
  decodeAttachment,
  decodeLabels,
  decodeNote,
  decodeTags,
  encodeLabelName,
  encodeNewLabel,
  encodeUpload,
  encodeImport,
  encodeNewNote,
  encodeNoteUpdate,
  matchesSearch,
  needsTagList,
  openMoodFromDevice,
  readsEndToEnd,
  tagFilterParams,
} from "./noteCrypto";

export { ApiError } from "./apiError";

/** Fired on `window` when a request is refused because the account must set up a second factor first. */
export const ENROLMENT_REQUIRED_EVENT = "maple:second-factor-required";

// State-changing requests must carry an antiforgery token (see AuthController on the server). Tokens are bound to
// the signed-in user, so a new one is fetched after signing in or out.
let antiforgery: { token: string; header: string } | null = null;

/**
 * How long a JSON request waits for an antiforgery token before it is sent without one. Offline on a network that
 * neither answers nor fails, the token never comes, and unlocking (prelogin, answered by the service worker from its
 * saved copy) would wait for ever. A server that is reached refuses the request without a token, and `request`
 * fetches one then (with no time limit) and retries.
 */
export const TOKEN_WAIT_MS = 5_000;

/** Fetches a new antiforgery token; with `timeoutMs`, gives up (an AbortError) when no answer came by then. */
export async function refreshAntiforgeryToken(timeoutMs?: number): Promise<{ token: string; header: string }> {
  const controller = timeoutMs === undefined ? undefined : new AbortController();
  const timer = controller && setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch("/api/v1/auth/antiforgery", {
      credentials: "same-origin",
      ...(controller ? { signal: controller.signal } : {}),
    });
    if (!response.ok) throw new ApiError(response.status, await readProblem(response));
    const body = (await response.json()) as { token: string; headerName: string };
    antiforgery = { token: body.token, header: body.headerName };
    return antiforgery;
  } finally {
    clearTimeout(timer);
  }
}

export async function antiforgeryHeaders(timeoutMs?: number): Promise<Record<string, string>> {
  const current = antiforgery ?? (await refreshAntiforgeryToken(timeoutMs));
  return { [current.header]: current.token };
}

async function readProblem(response: Response): Promise<ProblemDetails> {
  try {
    return (await response.json()) as ProblemDetails;
  } catch {
    return { status: response.status };
  }
}

type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

/** How long the app waits for the session's secret before it shows the unlock screen instead (lib/e2ee.ts). */
export const SESSION_KEY_WAIT_MS = 5_000;

/**
 * Sends a JSON request. A request refused because the session must confirm it is its owner (403
 * `confirmation_required`) asks the person once (lib/confirmation.ts) and is repeated after they confirm; pass
 * `askConfirmation = false` where the caller handles that itself.
 */
export async function request<T>(
  method: Method,
  path: string,
  body?: unknown,
  retry = true,
  askConfirmation = true,
  timeoutMs?: number,
): Promise<T> {
  const headers: Record<string, string> = { Accept: "application/json" };
  const raw = body instanceof Blob; // sent as it is, with its own type (an image, for example)
  if (body !== undefined) headers["Content-Type"] = raw ? body.type : "application/json";
  // `timeoutMs` covers the whole request, the antiforgery token included.
  const deadline = timeoutMs === undefined ? undefined : Date.now() + timeoutMs;
  const left = () => (deadline === undefined ? undefined : Math.max(0, deadline - Date.now()));
  const unreachable = () => new ApiError(0, { title: "Cannot reach the server. Check your connection and try again." });
  if (method !== "GET") {
    try {
      Object.assign(headers, await antiforgeryHeaders(Math.min(TOKEN_WAIT_MS, left() ?? TOKEN_WAIT_MS)));
    } catch {
      // Offline (the fetch failed, got no answer within TOKEN_WAIT_MS, or a proxy answered for the server, such as
      // Cloudflare's 530 with the tunnel down), the token cannot be fetched, but the service worker may still answer
      // from a saved copy (the password settings for unlocking). A server that is reached refuses the request without
      // one, and the retry below fetches it again, failing then with the real reason.
    }
  }

  // With `timeoutMs`, a request that has not been answered by then is cancelled and fails as unreachable: a network
  // that neither answers nor fails would otherwise keep the caller waiting for ever.
  if (left() === 0) throw unreachable();
  const controller = timeoutMs === undefined ? undefined : new AbortController();
  const timer = controller && setTimeout(() => controller.abort(), left());
  let response: Response;
  try {
    response = await fetch(path, {
      method,
      headers,
      body: body === undefined ? undefined : raw ? body : JSON.stringify(body),
      credentials: "same-origin",
      ...(controller ? { signal: controller.signal } : {}),
    });
  } catch {
    throw unreachable();
  } finally {
    clearTimeout(timer);
  }
  noteApiResponse(response);
  // The server itself answered: saves stop being kept on the device without trying it (lib/offlineReads.ts).
  if (!isUnreachable(response.status) && !isSavedAnswer(response)) resetReach();
  // The session has ended: nothing of the account stays on the device (the service worker deletes its copies too).
  if (response.status === 401 && method === "GET") void forgetCopy();

  if (!response.ok) {
    const problem = await readProblem(response);
    // A stale token (for example after the session changed in another tab): refresh once and retry.
    if (response.status === 400 && method !== "GET" && retry && problem.title?.toLowerCase().includes("antiforgery")) {
      try {
        await refreshAntiforgeryToken(left());
      } catch (error) {
        if (deadline !== undefined && !(error instanceof ApiError)) throw unreachable(); // ran out of time
        throw error;
      }
      return request<T>(method, path, body, false, askConfirmation, left());
    }
    const error = new ApiError(response.status, problem);
    if (askConfirmation && isConfirmationRequired(error) && (await askToConfirm())) {
      // The person took their time to confirm: the request gets its whole time again.
      return request<T>(method, path, body, retry, false, timeoutMs);
    }
    // The server started requiring a second factor while the app was open: let the app fetch the account again and
    // show the set-up screen (App.tsx) instead of failing request by request.
    if (isEnrolmentRequired(error)) window.dispatchEvent(new Event(ENROLMENT_REQUIRED_EVENT));
    throw error;
  }

  // Some answers carry no body (204 No Content, 202 Accepted when a backup starts): nothing to read then.
  if (response.status === 204) return undefined as T;
  const text = await response.text();
  return (text === "" ? undefined : JSON.parse(text)) as T;
}

/**
 * Confirms the session with a password proof the caller already has, before a request that carries the same proof:
 * the server wants both (a recent confirmation and the password for this change), and the person should not be asked
 * for the password twice. A wrong password fails here, with the same field error the change itself would give.
 */
async function confirmWith(proof: CredentialProof): Promise<void> {
  await request<ConfirmationStatus>("POST", "/api/v1/auth/confirm", { proof }, true, false);
}

/**
 * Before something the browser starts without an API request of its own (a download link, an export built in this
 * browser): asks the person to confirm unless this session already counts as confirmed. Resolves false when they
 * cancel.
 */
export async function ensureConfirmed(): Promise<boolean> {
  const { confirmedUntilUtc } = await api.confirmation.status();
  return confirmedUntilUtc !== null || (await askToConfirm());
}

/** Sends multipart/form-data (file conversions), with the antiforgery token. */
async function sendForm(method: "POST" | "PUT", path: string, form: FormData): Promise<void> {
  let response: Response;
  try {
    response = await fetch(path, { method, body: form, headers: await antiforgeryHeaders(), credentials: "same-origin" });
  } catch {
    throw new ApiError(0, { title: "Cannot reach the server. Check your connection and try again." });
  }
  if (!response.ok) throw new ApiError(response.status, await readProblem(response));
}

function query(params: Record<string, string | number | string[] | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    for (const item of Array.isArray(value) ? value : [value]) {
      if (item !== undefined && item !== "") search.append(key, String(item));
    }
  }
  const text = search.toString();
  return text ? `?${text}` : "";
}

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
const noteInCopy = (id: string) => async (copy: OpenedCopy) => (await copy.note(id)) ?? MISSING; // archived notes are not in the copy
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

/** What PATCH /api/v1/notes/{id} can change; omitted fields stay as they are. */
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

// Sign-in endpoints take keys derived from the password, never the password itself; lib/auth.ts derives them.
export const api = {
  status: () => request<AuthStatus>("GET", "/api/v1/auth/status"),

  prelogin: (username: string) => request<Prelogin>("POST", "/api/v1/auth/prelogin", { username }),

  async login(body: { username: string; authKey: string; rememberMe: boolean; password?: string; twoFactorCode?: string }): Promise<User> {
    const user = await request<User>("POST", "/api/v1/auth/login", body);
    await refreshAntiforgeryToken();
    return user;
  },

  async register(body: { username: string; kdf: KdfParamsWire; authKey: string; displayName?: string }): Promise<User> {
    const user = await request<User>("POST", "/api/v1/auth/register", body);
    await refreshAntiforgeryToken();
    return user;
  },

  async logout(): Promise<void> {
    await forgetCopy(); // first, like the service worker's copies: the person asked for nothing to stay here
    await request<void>("POST", "/api/v1/auth/logout");
    // Only once signed out: a sign-out that cannot reach the server leaves the session, and its changes, as they were.
    await forgetPendingChanges();
    await refreshAntiforgeryToken();
  },

  changePassword: (body: { current: CredentialProof; newKdf: KdfParamsWire; newAuthKey: string; newWrappedKey?: string }) =>
    request<void>("PUT", "/api/v1/auth/password", body),

  /** This session's secret (see crypto/keystore.ts). */
  /** Given up after SESSION_KEY_WAIT_MS, so an end-to-end account reaches the unlock screen on a hanging network. */
  sessionKey: () => request<{ key: string }>("GET", "/api/v1/auth/session-key", undefined, true, true, SESSION_KEY_WAIT_MS),

  /** The account's signed-in browsers and devices, most recently used first. */
  sessions: () => request<SignedInSession[]>("GET", "/api/v1/auth/sessions"),

  /** Signs another browser or device out (this one signs out with logout). */
  endSession: (id: string) => request<void>("DELETE", `/api/v1/auth/sessions/${id}`),
  /** Sign-ins from new devices not dismissed yet; this browser's own is left out. */
  signInNotices: () => request<SignInNotice[]>("GET", "/api/v1/auth/sign-in-notices"),
  /** Dismisses a new-device notice on every device ("It was me"). */
  dismissSignInNotice: (id: string) => request<void>("POST", `/api/v1/auth/sign-in-notices/${id}/dismiss`),

  async signOutEverywhere(): Promise<void> {
    await forgetCopy();
    await request<void>("POST", "/api/v1/auth/sign-out-everywhere");
    await forgetPendingChanges();
    await refreshAntiforgeryToken();
  },

  /** Notes, decrypted; searches and tag filters also cover end-to-end notes (see noteCrypto.ts). */
  listNotes,

  async createNote(
    content: string,
    attachmentIds: string[],
    options: { isPinned?: boolean; kind?: NoteKind; dailyDate?: string; mood?: NoteMood | null; labelIds?: string[] } = {},
  ): Promise<Note> {
    const { isPinned = false, kind = "Note", dailyDate, mood, labelIds } = options;
    // The note's ID is chosen here and sent with it: the server answers a second send of it with the note it already
    // has, so a send whose answer was lost, sent again later from the outbox, does not add the note twice.
    const id = uuidv7();
    const fields = await encodeNewNote(content, kind, mood, id);
    const labels = labelIds && labelIds.length > 0 ? { labelIds } : {};
    return saveOrKeep(
      async (timeoutMs) =>
        changes(await decodeNote(await request<NoteWire>("POST", "/api/v1/notes", { ...fields, attachmentIds, isPinned, kind, dailyDate, ...labels }, true, true, timeoutMs))),
      // Kept on this device and sent later, when the server cannot be reached (lib/outbox.ts).
      (sent) => keepNewNote(content, attachmentIds, options, sent ? { id } : undefined),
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
          return await decodeNote(await request<NoteWire>("GET", `/api/v1/notes/${id}`, undefined, true, true, timeoutMs));
        } catch (error) {
          if (error instanceof ApiError && error.status === 404) return null;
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
    // A note with a change still waiting here gets this one queued behind it, so they reach the server in order.
    if (seen && (await hasPendingChange(id))) {
      const kept = await keepEdit(seen, content, attachmentIds, mood);
      void syncNow();
      return kept;
    }
    // End-to-end notes that can have a mood always send one, so requests do not show which notes have one.
    const sentMood = mood === undefined && readsEndToEnd() && seen && moodAllowed(seen.kind) ? (seen.mood ?? null) : mood;
    const fields = await encodeNoteUpdate(id, content, sentMood);
    return saveOrKeep(
      async (timeoutMs) => changes(await decodeNote(await request<NoteWire>("PUT", `/api/v1/notes/${id}`, { ...fields, attachmentIds }, true, true, timeoutMs))),
      seen ? (sent) => keepEdit(seen, content, attachmentIds, mood, sent) : null,
    );
  },

  /**
   * Changes a note's pinning, archiving, trash, kind or labels. With `seen` (the note as it was shown), pinning,
   * archiving and the trash are kept on this device when the server cannot be reached, like a save (`saveOrKeep`), and
   * sent later in the order they were made; the most recent change wins (lib/outbox.ts). Kinds and labels still need
   * the server.
   */
  async patchNote(id: string, patch: NoteChanges, seen?: Note): Promise<Note> {
    const send = async (timeoutMs?: number) =>
      changes(await decodeNote(await request<NoteWire>("PATCH", `/api/v1/notes/${id}`, patch, true, true, timeoutMs)));
    const switches = onlySwitches(patch);
    if (!seen || !switches) return send();
    // A note with a change still waiting here gets this one queued with it, so they reach the server in order.
    if (await hasPendingChange(id)) {
      const kept = await keepSwitch(seen, switches);
      void syncNow();
      return kept;
    }
    return saveOrKeep(send, () => keepSwitch(seen, switches));
  },

  /** Deletes a note for good, whether or not it is in the trash. */
  deleteNote: async (id: string) => changes(await request<void>("DELETE", `/api/v1/notes/${id}`)),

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

  /** Writing and feature preferences; the whole object is replaced (fields left out take their defaults). */
  setPreferences: (preferences: Preferences) => request<Preferences>("PUT", "/api/v1/account/preferences", preferences),

  /** How much this account stores (its own notes and files only). */
  storage: () => request<StorageUsage>("GET", "/api/v1/account/storage"),

  encryption: () => request<EncryptionStatus>("GET", "/api/v1/account/encryption"),

  /**
   * Off or at rest; or back to end-to-end while the account still has its key (the first time uses e2ee.enable). An
   * account with an end-to-end key also sends the new mode sealed with it (lib/modeRecord.ts).
   */
  setEncryption: (mode: EncryptionMode, proof: CredentialProof, modeRecord?: string) =>
    request<EncryptionStatus>("PUT", "/api/v1/account/encryption", { mode, proof, ...(modeRecord ? { modeRecord } : {}) }),

  /** The browser's conversion of existing content after a change to or from end-to-end encryption. */
  conversion: {
    batch: (limit = 10) => request<ConversionBatch>("GET", `/api/v1/account/conversion${query({ limit })}`),
    note: async (id: string, body: { updatedAtUtc: string; content?: string; encrypted?: EncryptedNoteWire; mood?: NoteMood }) =>
      changes(await request<void>("PUT", `/api/v1/account/conversion/notes/${id}`, body)),
    attachment: (id: string, form: FormData) => sendForm("PUT", `/api/v1/account/conversion/attachments/${id}`, form),
  },

  /** End-to-end key material; the server stores it wrapped and cannot open it (docs/e2ee-spec.md §3, §6). */
  e2ee: {
    key: () => request<{ wrappedKey: string }>("GET", "/api/v1/account/e2ee"),
    enable: (body: { proof: CredentialProof; wrappedKey: string; recoveryWrappedKey: string; recoveryAuthKey: string; modeRecord: string }) =>
      request<EncryptionStatus>("POST", "/api/v1/account/e2ee", body),
    replaceRecoveryKey: (body: { proof: CredentialProof; recoveryWrappedKey: string; recoveryAuthKey: string }) =>
      request<void>("PUT", "/api/v1/account/e2ee/recovery", body),
  },

  /** Password reset with the recovery key of an end-to-end account. */
  recovery: {
    key: (username: string, recoveryAuthKey: string) =>
      request<{ userId: string; recoveryWrappedKey: string }>("POST", "/api/v1/auth/recovery/key", { username, recoveryAuthKey }),
    async reset(body: {
      username: string;
      recoveryAuthKey: string;
      newKdf: KdfParamsWire;
      newAuthKey: string;
      newWrappedKey: string;
      newRecoveryWrappedKey: string;
      newRecoveryAuthKey: string;
      twoFactorCode?: string;
    }): Promise<User> {
      const user = await request<User>("POST", "/api/v1/auth/recovery/reset", body);
      await refreshAntiforgeryToken();
      return user;
    },
  },

  /** Signing in with a passkey, and the account's passkeys (lib/passkeys.ts talks to the browser). */
  passkeys: {
    list: () => request<Passkey[]>("GET", "/api/v1/account/passkeys"),
    creationOptions: () => request<PasskeyCreationOptions>("POST", "/api/v1/account/passkeys/options"),
    async add(body: { proof: CredentialProof; challengeId: string; name?: string; credential: NewPasskeyWire }): Promise<Passkey> {
      await confirmWith(body.proof);
      return request<Passkey>("POST", "/api/v1/account/passkeys", body);
    },
    rename: (id: string, name: string) => request<Passkey>("PATCH", `/api/v1/account/passkeys/${id}`, { name }),
    async remove(id: string, proof: CredentialProof): Promise<void> {
      await confirmWith(proof);
      await request<void>("DELETE", `/api/v1/account/passkeys/${id}`, { proof });
    },
    signInOptions: () => request<PasskeyRequestOptions>("POST", "/api/v1/auth/passkey/options"),
    async signIn(body: { challengeId: string; credential: PasskeyAssertionWire; rememberMe: boolean }) {
      const answer = await request<{ user: User; passkeyId: string; wrappedKey: string | null }>("POST", "/api/v1/auth/passkey/login", body);
      await refreshAntiforgeryToken();
      return answer;
    },
    setUnlockKey: (id: string, body: { proof: CredentialProof; wrappedKey: string }) =>
      request<Passkey>("PUT", `/api/v1/account/passkeys/${id}/e2ee`, body),
    unlockKeys: () => request<PasskeyUnlockKey[]>("GET", "/api/v1/account/passkeys/e2ee"),
  },

  /** Optional two-factor sign-in with an authenticator app. */
  twoFactor: {
    status: () => request<TwoFactorStatus>("GET", "/api/v1/account/two-factor"),
    setup: () => request<TwoFactorSetup>("POST", "/api/v1/account/two-factor/setup"),
    /** Turns it on and returns the recovery codes. Other sessions end; this one is signed in again. */
    async enable(body: { proof: CredentialProof; secret: string; code: string }): Promise<string[]> {
      const { codes } = await request<{ codes: string[] }>("POST", "/api/v1/account/two-factor", body);
      await refreshAntiforgeryToken();
      return codes;
    },
    async disable(body: { proof: CredentialProof; code: string }): Promise<void> {
      await confirmWith(body.proof);
      await request<void>("DELETE", "/api/v1/account/two-factor", body);
    },
    async replaceRecoveryCodes(body: { proof: CredentialProof; code: string }): Promise<string[]> {
      await confirmWith(body.proof);
      return (await request<{ codes: string[] }>("POST", "/api/v1/account/two-factor/recovery-codes", body)).codes;
    },
  },

  /** Step-up confirmation: proving inside this session that its owner is present (lib/confirmation.ts). */
  confirmation: {
    status: () => request<ConfirmationStatus>("GET", "/api/v1/auth/confirm"),
    confirm: (body: { proof: CredentialProof } | { code: string } | { challengeId: string; passkey: PasskeyAssertionWire }) =>
      request<ConfirmationStatus>("POST", "/api/v1/auth/confirm", body, true, false),
    passkeyOptions: () => request<PasskeyRequestOptions>("POST", "/api/v1/auth/confirm/passkey-options"),
  },

  /** Changes the name the app shows for this account; an empty name goes back to the username. */
  updateDisplayName: (displayName: string) => request<User>("PUT", "/api/v1/account/display-name", { displayName }),

  /** Deletes every note, tag and file of the account; the account, its keys and settings stay. */
  async deleteAllContent(proof: CredentialProof): Promise<DeletedContent> {
    const deleted = await request<DeletedContent>("DELETE", "/api/v1/account/content", { proof });
    await forgetPendingChanges(); // changes to notes that no longer exist
    await forgetCopy();
    copyChanged();
    return deleted;
  },

  async deleteAccount(proof: CredentialProof): Promise<void> {
    await request<void>("DELETE", "/api/v1/account", { proof });
    await forgetPendingChanges();
    await forgetCopy();
    await refreshAntiforgeryToken();
  },

  reminders: {
    list: () => readWithoutCopy<Reminder[]>("/api/v1/reminders"),
    set: (noteId: string, at: string, timeZone: string, repeat: ReminderRepeat) =>
      request<Reminder>("PUT", `/api/v1/notes/${noteId}/reminder`, { at, timeZone, repeat }),
    remove: (noteId: string) => request<void>("DELETE", `/api/v1/notes/${noteId}/reminder`),
  },
  push: {
    key: () => request<{ publicKey: string }>("GET", "/api/v1/push/key"),
    devices: () => request<PushDevice[]>("GET", "/api/v1/account/push-subscriptions"),
    subscribe: (subscription: { endpoint: string; p256dh: string; auth: string; name: string }) =>
      request<PushDevice>("POST", "/api/v1/account/push-subscriptions", subscription),
    unsubscribe: (id: string) => request<void>("DELETE", `/api/v1/account/push-subscriptions/${id}`),
    test: (id: string) => request<void>("POST", `/api/v1/account/push-subscriptions/${id}/test`),
  },
  admin: {
    settings: () => request<InstanceSettings>("GET", "/api/v1/admin/settings"),
    /** Replaces all the settings, so send every field. */
    updateSettings: (settings: InstanceSettings) => request<InstanceSettings>("PUT", "/api/v1/admin/settings", settings),
    users: () => request<AdminUser[]>("GET", "/api/v1/admin/users"),
    audit: (filter: AuditFilter, before?: number | null) =>
      request<AuditPage>("GET", `/api/v1/admin/audit?filter=${filter}&limit=50${before ? `&before=${before}` : ""}`),
    /** Checks the audit log's hash chain and names the first entry that was changed or follows a deleted one. */
    verifyAudit: () => request<AuditVerification>("GET", "/api/v1/admin/audit/verify"),
    updateUser: (id: string, changes: { isDisabled?: boolean; role?: UserRole; turnOffTwoFactor?: boolean }) =>
      request<void>("PATCH", `/api/v1/admin/users/${id}`, changes),
    deleteUser: (id: string) => request<void>("DELETE", `/api/v1/admin/users/${id}`),
    /** The instance's totals on its data volume; never another account's usage. */
    storage: () => request<InstanceStorage>("GET", "/api/v1/admin/storage"),
    /** Replaces the app's icon with a PNG, JPEG or WebP image (at most 256 KB). */
    setIcon: (image: Blob) => request<void>("PUT", "/api/v1/admin/branding/icon", image),
    /** Goes back to the maple leaf. */
    removeIcon: () => request<void>("DELETE", "/api/v1/admin/branding/icon"),
    /** Rebuilds the database without the space deleted content left behind. */
    compactDatabase: () => request<CompactResult>("POST", "/api/v1/admin/storage/compact"),
    /** The scheduled backup to the folder Docker mounts (MAPLE_BACKUP_DIR). */
    backup: {
      status: () => request<BackupStatus>("GET", "/api/v1/admin/backup"),
      /** Turns daily backups on, or changes their time or the read-back check. */
      save: (settings: BackupSettings) => request<BackupSettings>("PUT", "/api/v1/admin/backup", settings),
      /** Turns daily backups off; files in the folder are kept. */
      turnOff: () => request<void>("DELETE", "/api/v1/admin/backup"),
      /** Writes, reads back and deletes a small test file in the folder. */
      check: () => request<BackupCheck>("POST", "/api/v1/admin/backup/check"),
      run: () => request<void>("POST", "/api/v1/admin/backup/run"),
      stop: () => request<void>("POST", "/api/v1/admin/backup/stop"),
    },
  },
};

/**
 * A read the device keeps no copy of, under the note lists' query key (the reminders): refreshing the lists after a save
 * waits for it (lib/queries.ts). While the server is known to be unreachable it fails at once, otherwise after
 * COPY_WAIT_MS; the app keeps showing what it last had.
 */
function readWithoutCopy<T>(path: string): Promise<T> {
  if (serverKnownUnreachable()) return Promise.reject(new ApiError(0, { title: "Cannot reach the server. Check your connection and try again." }));
  return request<T>("GET", path, undefined, true, true, COPY_WAIT_MS);
}

/** How long a save that can be kept on this device waits for the server; after that it is kept here (lib/outbox.ts). */
export const WRITE_WAIT_MS = 5_000;
/** A save that cannot be kept here (a session that keeps no notes on the device) fails after this long. */
export const WRITE_GIVE_UP_MS = 30_000;
/** Sending a kept change gives up after this long; it stays kept and is sent again later (lib/outbox.ts). */
export const SEND_WAIT_MS = 20_000;

/**
 * A save (a new note, or an edit: Home, todo lists, quick notes, ticked items, habit marks, daily notes; pinning,
 * archiving, the trash) that never
 * waits for ever. While the app knows the server cannot be reached (the offline notice shows, or a request just found
 * it unreachable), the change is kept on this device at once (`keep(false)`: never sent). Otherwise it is sent and
 * waits at most WRITE_WAIT_MS; with no answer by then, or an answer that the server cannot be reached, it is kept
 * (`keep(true)`: the server may have it, which the outbox recognises). `keep` is null where nothing can be kept.
 */
async function saveOrKeep<T>(send: (timeoutMs: number) => Promise<T>, keep: ((sent: boolean) => Promise<T>) | null): Promise<T> {
  if (!keep || !keepsChanges()) return withDeadline(send, WRITE_GIVE_UP_MS);
  if (serverKnownUnreachable()) return keep(false);
  try {
    return await withDeadline(send, WRITE_WAIT_MS);
  } catch (error) {
    if (!(error instanceof ApiError) || !isUnreachable(error.status)) throw error;
    markUnreachable(); // the next saves and reads do not wait for it again
    return keep(true);
  }
}

/**
 * `send` with `ms` to finish. `request` cancels its fetch by then already; this also covers anything else on the way
 * (encrypting, a fetch that ignores being cancelled), so the caller is answered whatever happens.
 */
function withDeadline<T>(send: (timeoutMs: number) => Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new ApiError(0, { title: "Cannot reach the server. Check your connection and try again." })), ms);
  });
  return Promise.race([send(ms), late]).finally(() => clearTimeout(timer));
}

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
    const body = { ...fields, attachmentIds: entry.attachmentIds, expectedUpdatedAtUtc: entry.baseUpdatedAtUtc };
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

/** After a change this app made, the copy of every note on this device is brought up to date soon (lib/noteCopy.ts). */
function changes<T>(value: T): T {
  copyChanged();
  return value;
}

/** How the copy of every note on this device fetches from the API (lib/noteCopy.ts); the requests are never kept. */
export const copyFetcher: CopyFetcher = {
  versions: async () =>
    (await request<{ items: Array<{ id: string; version: string }> }>("GET", "/api/v1/notes/versions", undefined, true, false, COPY_FETCH_WAIT_MS)).items,
  batch: (ids) => request<NoteWire[]>("POST", "/api/v1/notes/batch", { ids }, true, false, COPY_FETCH_WAIT_MS),
  labels: () => request<LabelWire[]>("GET", "/api/v1/labels", undefined, true, false, COPY_FETCH_WAIT_MS),
};

/** A refresh of the copy gives up on a request after this long; the next refresh tries again. */
const COPY_FETCH_WAIT_MS = 30_000;

let syncListener: (() => void) | null = null;

/** Asks the app to send the kept changes now (lib/outboxSync.ts registers what that does). */
export function syncNow(): void {
  syncListener?.();
}

export function onSyncRequest(listener: (() => void) | null): void {
  syncListener = listener;
}

/**
 * Uploads a file with progress reporting (fetch cannot report upload progress, so this uses XMLHttpRequest).
 * The server streams the file straight to encrypted storage. In end-to-end mode the file is encrypted here first, and
 * the ID and encrypted metadata travel as form fields ahead of it. A sticker is marked as one: with a form field, or in
 * the encrypted metadata in end-to-end mode.
 */
export async function uploadAttachment(
  file: File,
  onProgress: (fraction: number) => void,
  signal?: AbortSignal,
  options: { sticker?: boolean } = {},
): Promise<Attachment> {
  const headers = await antiforgeryHeaders();
  const sticker = options.sticker === true;
  const encrypted = await encodeUpload(file, sticker);
  const wire = await new Promise<AttachmentWire>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/api/v1/attachments");
    xhr.responseType = "json";
    for (const [name, value] of Object.entries(headers)) xhr.setRequestHeader(name, value);

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress(event.loaded / event.total);
    };
    xhr.onload = () => {
      if (xhr.status === 201) resolve(xhr.response as AttachmentWire);
      else reject(new ApiError(xhr.status, (xhr.response as ProblemDetails | null) ?? {}));
    };
    xhr.onerror = () => reject(new ApiError(0, { title: "Upload failed. Check your connection and try again." }));
    xhr.onabort = () => reject(new DOMException("Upload cancelled", "AbortError"));
    signal?.addEventListener("abort", () => xhr.abort());

    const form = new FormData();
    if (encrypted) {
      form.append("id", encrypted.id);
      form.append("metadata", encrypted.metadata);
      form.append("file", encrypted.body, "encrypted.bin");
    } else {
      if (sticker) form.append("sticker", "true");
      form.append("file", file, file.name);
    }
    xhr.send(form);
  });
  return decodeAttachment(wire);
}
