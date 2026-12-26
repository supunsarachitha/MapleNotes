// The web app's wire types. Wherever the server's shape is what the app needs, they are taken from the types generated
// from the server's OpenAPI description (api.generated.ts, `npm run api:types`; see docs/development.md), so a server
// change that breaks the client fails the type check. Where the app deliberately differs (decrypted fields, values it
// narrows to a fixed list, fields it treats as optional), the hand-written type stays and a compile-time check at the
// end of this file keeps it compatible with the server's.

import type { components } from "./api.generated";

/** The server's schemas, as generated from docs/openapi.json. */
type Schemas = components["schemas"];

/**
 * A response as the server writes it. The description marks as required only the properties without a default,
 * because a request may leave those out; a response always carries every property, so they are all present here.
 */
export type Sent<T> = T extends readonly (infer U)[]
  ? Sent<U>[]
  : T extends object
    ? { -readonly [K in keyof T]-?: Sent<Exclude<T[K], undefined>> }
    : T;

/**
 * The server's type `T` with some properties narrowed by the app (for example a string the server checks against a
 * fixed list). Each override must name a property the server has and be assignable to the server's type.
 */
type Narrow<T, O extends { [K in keyof O]: K extends keyof T ? T[K] : never }> = Omit<T, keyof O> & O;

/**
 * The server's type `T` with some properties replaced by the app's own types, which are checked against the server's
 * separately (for example a nested object the app reads more loosely). Each must name a property the server has.
 */
type Replace<T, O extends { [K in keyof O]: K extends keyof T ? unknown : never }> = Omit<T, keyof O> & O;

/**
 * The server's type `T` with properties `K` optional for the app: the server always sends them, but the app reads them
 * with a default (and tests may leave them out). They must still be properties the server has.
 */
type Optional<T, K extends keyof T> = Omit<T, K> & Partial<Pick<T, K>>;

export type UserRole = Schemas["UserRole"];

/** How an account protects new notes and files (the database itself is always encrypted). */
export type EncryptionMode = Schemas["EncryptionMode"];

export type User = Optional<
  Narrow<Sent<Schemas["UserResponse"]>, { preferences: Preferences }>,
  "endToEndModeRecord" | "twoFactorEnabled" | "secondFactorEnrolmentRequired"
>;

/** The problem `code` of the 403 a session gets while it must set up a second factor first. */
export const SECOND_FACTOR_ENROLMENT_REQUIRED = "second_factor_enrolment_required";

/**
 * The problem `code` of the 403 an export, an administrator's change or a second-factor change gets when this session
 * has not signed in or confirmed it is its owner in the last ten minutes (POST /api/v1/auth/confirm).
 */
export const CONFIRMATION_REQUIRED = "confirmation_required";

/** Until when this session counts as recently confirmed; null when it does not. */
export type ConfirmationStatus = Sent<Schemas["ConfirmationResponse"]>;

/** Who must sign in with two-factor sign-in or a passkey (an instance setting). */
export const SECOND_FACTOR_RULES = ["Off", "Administrators", "Everyone"] as const;
export type SecondFactorRule = (typeof SECOND_FACTOR_RULES)[number];

/** The date formats offered in Settings, as .NET-style patterns (formatted by lib/dates.ts). */
export const DATE_FORMATS = [
  "yyyy-MM-dd",
  "dd/MM/yyyy",
  "MM/dd/yyyy",
  "dd.MM.yyyy",
  "d MMM yyyy",
  "MMM d, yyyy",
  "dddd, d MMMM yyyy",
  "dddd, MMMM d, yyyy",
] as const;

export type DateFormat = (typeof DATE_FORMATS)[number];

/** Light or dark: follow the device, or always one of them. */
export const THEMES = ["System", "Light", "Dark"] as const;
export type Theme = (typeof THEMES)[number];

/** The accent colours offered in Settings (lib/appearance.ts has their shades). */
export const ACCENTS = ["Maple", "Ocean", "Forest", "Teal", "Plum", "Amber", "Slate"] as const;
export type Accent = (typeof ACCENTS)[number];

/** An account's writing and feature preferences, shared by all of its devices. */
export type Preferences = Narrow<
  Sent<Schemas["UserPreferences"]>,
  {
    dateFormat: DateFormat;
    photoSize: PhotoSize;
    theme: Theme;
    accent: Accent;
    menuTextSize: MenuTextSize;
    trashDays: TrashDays;
    noteTextSize: NoteTextSize;
    weekStart: WeekStart;
  }
>;

export const PHOTO_SIZES = ["Large", "Medium", "Small"] as const;
export type PhotoSize = (typeof PHOTO_SIZES)[number];
export const MENU_TEXT_SIZES = ["Small", "Medium", "Large"] as const;
export type MenuTextSize = (typeof MENU_TEXT_SIZES)[number];
export const TRASH_DAY_CHOICES = [7, 14, 30, 90, 365, 0] as const;
export type TrashDays = (typeof TRASH_DAY_CHOICES)[number];
export const NOTE_TEXT_SIZES = ["Small", "Medium", "Large"] as const;
export type NoteTextSize = (typeof NOTE_TEXT_SIZES)[number];
export const WEEK_STARTS = ["Auto", "Sunday", "Monday", "Saturday"] as const;
export type WeekStart = (typeof WEEK_STARTS)[number];

/** A preview of a web page linked from a note. */
export type LinkPreview = Sent<Schemas["LinkPreviewResponse"]>;

/** Argon2id parameters for deriving an account's keys from its password (docs/e2ee-spec.md §1). */
export type KdfParamsWire = Sent<Schemas["KdfParameters"]>;

export type Prelogin = Narrow<Sent<Schemas["PreloginResponse"]>, { kdf: KdfParamsWire }>;

/** Proof of the account password: the derived authentication key (and, for an account being upgraded, the password). */
export type CredentialProof = Narrow<Schemas["CredentialProof"], { password?: string }>;

export type AuthStatus = Optional<
  Replace<Sent<Schemas["AuthStatusResponse"]>, { user: User | null }>,
  "linkPreviewsAvailable" | "branding" | "version" | "sessionPersistent" | "backupProblem"
>;

/** An attachment as components use it: an end-to-end file's name, type and size decrypted. */
export interface Attachment {
  id: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  isImage: boolean;
  /** Where the server serves the file; for an end-to-end file that is ciphertext (see useAttachmentSrc). */
  url: string;
  createdAtUtc: string;
  /** Encrypted in the browser: the page decrypts it, through the media service worker when available. */
  endToEnd?: boolean;
  /** A sticker from a sticker pack, shown small above the note's other files. */
  isSticker?: boolean;
}

/** An attachment as the API returns it: end-to-end files carry `encryptedMetadata` instead of a name and type. */
export type AttachmentWire = Optional<Sent<Schemas["AttachmentResponse"]>, "encryptedMetadata" | "isSticker">;

/**
 * Where a note belongs: the Home timeline, the Todo tab, the Quick notes tab, the Habits page or the Budgets page. What
 * each kind needs is registered in lib/noteKinds.ts.
 */
export type NoteKind = Schemas["NoteKind"];

/** How the writer felt, from awful to great; only timeline notes and quick notes have one. */
export const NOTE_MOODS = ["Awful", "Bad", "Okay", "Good", "Great"] as const;
export type NoteMood = (typeof NOTE_MOODS)[number];

/** Whether notes of this kind can have a mood: `mood` in the note-kind registry (lib/noteKinds.ts). */
export { moodAllowed } from "./noteKinds";

/** A mood as an export or a decrypted envelope writes it, in any case; null for none or anything else. */
export function parseMood(value: unknown): NoteMood | null {
  if (typeof value !== "string") return null;
  return NOTE_MOODS.find((mood) => mood.toLowerCase() === value.trim().toLowerCase()) ?? null;
}

/** A note as components use it: plain text, decrypted if it was end-to-end encrypted. */
export interface Note {
  id: string;
  kind: NoteKind;
  /** For a daily note, its day (`yyyy-MM-dd`). */
  dailyDate?: string | null;
  content: string;
  isPinned: boolean;
  isArchived: boolean;
  createdAtUtc: string;
  updatedAtUtc: string;
  tags: string[];
  attachments: Attachment[];
  /** The IDs of the labels on the note. */
  labelIds?: string[];
  /** When the note was moved to the trash; null or absent when it is not in the trash. */
  trashedAtUtc?: string | null;
  /** Written or edited offline and kept on this device until the server has it (lib/outbox.ts). */
  pending?: boolean;
  /** How the writer felt; null or absent for none. */
  mood?: NoteMood | null;
}

export interface NotePage {
  items: Note[];
  nextCursor: string | null;
}

/** A note as the API returns it: end-to-end encrypted notes carry `encryptedContent` instead of `content`. */
export type NoteWire = Optional<
  Replace<Narrow<Sent<Schemas["NoteResponse"]>, { labelIds: string[]; mood: NoteMood | null }>, { attachments: AttachmentWire[] }>,
  "dailyDate" | "labelIds" | "trashedAtUtc" | "mood" | "encryptedContent" | "encryptedMood"
> & {
  /** Written or edited offline and kept on this device until the server has it (lib/outbox.ts); never sent by the server. */
  pending?: boolean;
};

export type NotePageWire = Replace<Sent<Schemas["NotePageResponse"]>, { items: NoteWire[] }>;

/** Note text encrypted in the browser, with blind tag tokens and encrypted tag names (docs/e2ee-spec.md §2, §4). */
export type EncryptedNoteWire = Narrow<Schemas["EncryptedNote"], { tags: Schemas["EncryptedTag"][]; mood?: string }>;

/** feed: active unpinned notes; pinned; active: all active notes (search/tags); archived; trash. */
export type NoteState = Lowercase<Schemas["NoteState"]>;

export interface Tag {
  name: string;
  noteCount: number;
}

/** A tag as the API returns it: end-to-end tags have a token and an encrypted name instead of a name. */
export type TagWire = Optional<Sent<Schemas["TagResponse"]>, "token" | "encryptedName">;

/** The colours a label can have (lib/labels.ts has their shades). */
export const LABEL_COLORS = ["Grey", "Red", "Orange", "Amber", "Green", "Teal", "Blue", "Indigo", "Purple", "Pink"] as const;
export type LabelColor = (typeof LABEL_COLORS)[number];

/** A coloured label as components use it: an end-to-end label's name decrypted. */
export interface Label {
  id: string;
  name: string;
  color: LabelColor;
  /** Active notes (neither archived nor in the trash) with the label. */
  noteCount: number;
  /** An end-to-end label whose name could not be decrypted in this browser (`name` is then a placeholder). */
  unreadable?: boolean;
  /** Notes with the label are left out of Home and Quick notes, and shown on the label's page. */
  hideNotes?: boolean;
}

/** A label as the API returns it: end-to-end labels carry `encryptedName` instead of a name. */
export type LabelWire = Optional<Narrow<Sent<Schemas["LabelResponse"]>, { color: LabelColor }>, "encryptedName" | "hideNotes">;

/** What emptying the trash deleted. */
export type EmptyTrashResult = Sent<Schemas["EmptyTrashResponse"]>;

/** How much the signed-in account stores. */
export type StorageUsage = Sent<Schemas["StorageUsageResponse"]>;

/** The database's size before and after compacting it (with its write-ahead log). */
export type CompactResult = Sent<Schemas["CompactDatabaseResponse"]>;

/** What deleting all of an account's notes and files removed. */
export type DeletedContent = Sent<Schemas["DeletedContentResponse"]>;

/** Instance settings that administrators change. */
export type InstanceSettings = Optional<Sent<Schemas["InstanceSettingsResponse"]>, "requireSecondFactor">;

/** What the instance stores on its data volume, for administrators (totals only). */
export type InstanceStorage = Sent<Schemas["InstanceStorageResponse"]>;

export type ReminderRepeat = Schemas["ReminderRepeat"];

/** A note's reminder: the local time it was set for, in its time zone, and when it next goes off. */
export type Reminder = Sent<Schemas["ReminderResponse"]>;

/** A device that receives the account's notifications. */
/** A signed-in browser or device of the account (Settings → Security). */
export type SignedInSession = Sent<Schemas["SessionResponse"]>;

export type PushDevice = Sent<Schemas["PushSubscriptionResponse"]>;

export type AuditEvent = Schemas["AuditEvent"];
export type AuditFilter = Schemas["AuditFilter"];

/** One line of the audit log (administrators only). */
export type AuditEntry = Narrow<Sent<Schemas["AuditEntryResponse"]>, { method: "Password" | "Passkey" | null }>;

export type AuditPage = Narrow<Sent<Schemas["AuditPageResponse"]>, { items: AuditEntry[] }>;

/** The result of checking the audit log's hash chain (administrators only). */
export type AuditVerification = Sent<Schemas["AuditVerifyResponse"]>;

export type AdminUser = Optional<Sent<Schemas["AdminUserResponse"]>, "twoFactorEnabled" | "hasPasskey">;

/** Whether two-factor sign-in is on, and how many recovery codes are left. */
/** A passkey of the signed-in account. */
export type Passkey = Sent<Schemas["PasskeyResponse"]>;

/** A passkey that unlocks the notes, with the data key wrapped for it. */
export type PasskeyUnlockKey = Sent<Schemas["PasskeyUnlockKey"]>;

/** Options for adding a passkey; binary fields are base64. */
export type PasskeyCreationOptions = Sent<Schemas["PasskeyCreationOptions"]>;

/** Options for signing in with a passkey; binary fields are base64. */
export type PasskeyRequestOptions = Sent<Schemas["PasskeyRequestOptions"]>;

export type TwoFactorStatus = Sent<Schemas["TwoFactorStatusResponse"]>;

/** A new authenticator secret, not saved until a code from the app confirms it. */
export type TwoFactorSetup = Sent<Schemas["TwoFactorSetupResponse"]>;

export type EncryptionStatus = Sent<Schemas["EncryptionStatusResponse"]>;

/** The next items the browser converts after a change to or from end-to-end encryption. */
export type ConversionBatch = Optional<
  Replace<
    Sent<Schemas["ConversionBatchResponse"]>,
    {
      notes: Array<Optional<Narrow<Sent<Schemas["ConversionNote"]>, { mood: NoteMood | null }>, "mood" | "encryptedMood">>;
      attachments: Array<Optional<Sent<Schemas["ConversionAttachment"]>, "isSticker">>;
    }
  >,
  "labels"
>;

/** RFC 9457 problem details returned by the API for errors. */
export interface ProblemDetails {
  title?: string;
  detail?: string;
  status?: number;
  errors?: Record<string, string[]>;
  /** The password (or recovery key) was right, and a two-factor code is needed or was wrong. */
  twoFactorRequired?: boolean;
  /** A machine-readable reason, such as {@link SECOND_FACTOR_ENROLMENT_REQUIRED}. */
  code?: string;
}

/** A sign-in from a new device that the owner has not dismissed yet (shown as a banner). */
export type SignInNotice = Sent<Schemas["SignInNoticeResponse"]>;

// The scheduled backup to a folder (Features/Backup): the folder is MAPLE_BACKUP_DIR, usually a share Docker mounts.

/** Why a backup run or a folder check failed. */
export type BackupError = Schemas["BackupError"];

export type BackupTrigger = Schemas["BackupTrigger"];
export type BackupOutcome = Schemas["BackupOutcome"];
export type BackupStep = Schemas["BackupStep"];

/** Backups are failing: two failed runs in a row, or no good backup for 36 hours. */
export type BackupProblem = Sent<Schemas["BackupProblem"]>;

/** The daily schedule; saved means daily backups are on. */
export type BackupSettings = Sent<Schemas["BackupSettingsView"]>;

/** The backup folder as the server sees it now. */
export type BackupFolder = Sent<Schemas["BackupFolderView"]>;

export type BackupProgress = Sent<Schemas["BackupProgress"]>;

export type BackupRun = Sent<Schemas["BackupRunView"]>;

export type BackupStatus = Sent<Schemas["BackupStatusResponse"]>;

export type BackupCheck = Sent<Schemas["BackupCheckResponse"]>;

// -----------------------------------------------------------------------------------------------------------------
// Compile-time checks that the hand-written parts above stay compatible with the server (they fail `tsc`, not a test).

type Equal<A, B> = (<X>() => X extends A ? 1 : 2) extends <X>() => X extends B ? 1 : 2 ? true : false;
type Assert<T extends true> = T;
/** What the app sends has the shape the server reads, with no property the server would ignore. */
type Sends<Client, Server> = [Client] extends [Server] ? ([Exclude<keyof Client, keyof Server>] extends [never] ? true : false) : false;
/** Every property of an app-side type (decrypted, so not a wire type) is one the server has. */
type NamesOnly<Client, Server> = [Exclude<keyof Client, keyof Server>] extends [never] ? true : false;

/** Mood names are the server's, without "None": the server answers null for a note without a mood. */
export type MoodsMatchServer = Assert<Equal<NoteMood, Exclude<Schemas["NoteMood"], "None">>>;
export type SecondFactorRulesMatchServer = Assert<Equal<SecondFactorRule, Schemas["SecondFactorRule"]>>;

/** Request bodies the app builds from these types. */
export type RequestsMatchServer = Assert<
  [
    Sends<Preferences, Schemas["UserPreferences"]>,
    Sends<InstanceSettings, Schemas["UpdateInstanceSettingsRequest"]>,
    Sends<BackupSettings, Schemas["BackupSettingsRequest"]>,
    Sends<CredentialProof, Schemas["CredentialProof"]>,
    Sends<EncryptedNoteWire, Schemas["EncryptedNote"]>,
  ] extends true[]
    ? true
    : false
>;

/** The app's decrypted types add only their own client-side flags to the server's names. */
export type DecryptedTypesMatchServer = Assert<
  [
    NamesOnly<Omit<Note, "pending">, Schemas["NoteResponse"]>,
    NamesOnly<Omit<Attachment, "endToEnd">, Schemas["AttachmentResponse"]>,
    NamesOnly<Omit<Label, "unreadable">, Schemas["LabelResponse"]>,
    NamesOnly<Tag, Schemas["TagResponse"]>,
    // ProblemDetails also reads extension members (twoFactorRequired, code) that the description does not list.
    NamesOnly<Pick<ProblemDetails, "title" | "detail" | "status" | "errors">, Schemas["ValidationProblemDetails"]>,
  ] extends true[]
    ? true
    : false
>;
