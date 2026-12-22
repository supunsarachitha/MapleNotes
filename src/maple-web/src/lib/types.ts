// Types mirroring the server's API contracts (see /openapi/v1.json in development).

export type UserRole = "User" | "Admin";

/** How an account protects new notes and files (the database itself is always encrypted). */
export type EncryptionMode = "Off" | "AtRest" | "EndToEnd";

export interface User {
  id: string;
  username: string;
  displayName: string;
  role: UserRole;
  encryptionMode: EncryptionMode;
  /** The account has an end-to-end key, which this browser must unlock to read the account's encrypted content. */
  hasEndToEndKey: boolean;
  createdAtUtc: string;
  preferences: Preferences;
  /** For an account with an end-to-end key, the mode its owner chose, sealed by a browser (lib/modeRecord.ts). */
  endToEndModeRecord?: string | null;
  /** Signing in needs a code from an authenticator app as well as the password. */
  twoFactorEnabled?: boolean;
  /**
   * The server requires a second factor for this account and it has none: until it sets up two-factor sign-in or a
   * passkey, every other API call answers 403 with the code {@link SECOND_FACTOR_ENROLMENT_REQUIRED}.
   */
  secondFactorEnrolmentRequired?: boolean;
}

/** The problem `code` of the 403 a session gets while it must set up a second factor first. */
export const SECOND_FACTOR_ENROLMENT_REQUIRED = "second_factor_enrolment_required";

/**
 * The problem `code` of the 403 an export, an administrator's change or a second-factor change gets when this session
 * has not signed in or confirmed it is its owner in the last ten minutes (POST /api/v1/auth/confirm).
 */
export const CONFIRMATION_REQUIRED = "confirmation_required";

/** Until when this session counts as recently confirmed; null when it does not. */
export interface ConfirmationStatus {
  confirmedUntilUtc: string | null;
}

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
export interface Preferences {
  /** Show a title field when writing; a title is the note's first line, as a Markdown heading. */
  noteTitles: boolean;
  /** With titles on, start a new note's title with today's date. */
  dateInTitles: boolean;
  /** With titles on, give quick notes a title field too. */
  quickNoteTitles: boolean;
  /** How dates are written in titles and daily notes. */
  dateFormat: DateFormat;
  /** Show the Todo tab. */
  todoLists: boolean;
  /** Show the Quick notes tab. */
  quickNotes: boolean;
  /** Show today's daily note at the top of Home. */
  dailyNotes: boolean;
  /** The ID of the note whose text starts each new daily note, or "" for none. */
  dailyNoteTemplate: string;
  /** Show a month calendar in the side menu. */
  calendar: boolean;
  /** Show the Habits tab. */
  habitTracker: boolean;
  /** Show the Budgets page. */
  budgets: boolean;
  /** The ISO 4217 code of every budget's currency, e.g. "LKR"; "" until one is chosen (see `suggestCurrency`). */
  budgetCurrency: string;
  /** The allowance for surprises new budget projects start with, as a percentage (0 to 100) of what is still expected. */
  budgetSurprisePercent: number;
  /** Show the Archive page and the Archive action. */
  archive: boolean;
  /** Show the Tags page. */
  tags: boolean;
  /** Show Help in the side menu (the guide stays at /help either way). */
  helpMenu: boolean;
  /** Shrink photos in the browser before they upload. */
  shrinkPhotos: boolean;
  /** How far shrinking makes photos smaller (see lib/shrinkPhoto.ts). */
  photoSize: PhotoSize;
  /** Show previews of links in notes (the server fetches the pages). */
  linkPreviews: boolean;
  /** Double-tap (or double-click) a note to edit it. */
  doubleTapToEdit: boolean;
  /** Add the current time on its own line when a note opens for writing on Home. */
  stampTimeOnOpen: boolean;
  /** Open the note editor in full screen. */
  openFullScreen: boolean;
  /** Suggest existing tags while a #tag is being typed. */
  tagSuggestions: boolean;
  /** Coloured labels on notes. */
  labels: boolean;
  /** Deleting moves notes to the trash, where they stay for `trashDays`. */
  trash: boolean;
  theme: Theme;
  accent: Accent;
  /** The side menu's text size. */
  menuTextSize: MenuTextSize;
  /** Days deleted notes stay in the trash before they are deleted for good; 0 keeps them until it is emptied. */
  trashDays: TrashDays;
  /** The size of note text in lists and cards (and of the writing box, which stays at least 16px). */
  noteTextSize: NoteTextSize;
  /** The first day of the week in calendars; Auto follows the browser's language settings. */
  weekStart: WeekStart;
  /** IANA time zone for dates, times, daily notes and habits on every device; "" uses each device's own. */
  timeZone: string;
  /** The side menu's items in the chosen order, separated by commas; empty for the default order (see lib/menu.ts). */
  menuOrder: string;
  /** Offer five smilies where a note or quick note is written; turning it off hides them but keeps the moods. */
  moodTracker: boolean;
  /** Offer a sticker button where a note or quick note is written, with the sticker packs added in this browser. */
  stickers: boolean;
  /** The labels new notes from Home's + button start with: label IDs separated by commas; empty for none. */
  defaultLabels: string;
}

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
export interface LinkPreview {
  url: string;
  title: string;
  description: string | null;
  siteName: string;
}

/** Argon2id parameters for deriving an account's keys from its password (docs/e2ee-spec.md §1). */
export interface KdfParamsWire {
  /** 16 bytes, base64. */
  salt: string;
  memoryKiB: number;
  iterations: number;
  parallelism: number;
}

export interface Prelogin {
  kdf: KdfParamsWire;
  /** The account predates key-derived sign-in: send the password once alongside the key so the server can upgrade it. */
  upgrade: boolean;
}

/** Proof of the account password: the derived authentication key (and, for an account being upgraded, the password). */
export interface CredentialProof {
  authKey: string;
  password?: string;
}

export interface AuthStatus {
  setupRequired: boolean;
  registrationOpen: boolean;
  user: User | null;
  /** Whether this server allows link previews at all. */
  linkPreviewsAvailable?: boolean;
  /** The app's name and icon, as administrators set them. */
  branding?: { appName: string; iconUrl: string | null };
  /** The server's version; only sent to signed-in users. */
  version?: string | null;
  /** Whether this session was started with "keep me signed in"; only then are notes kept for offline reading. */
  sessionPersistent?: boolean;
  /** For administrators: set while the backup to the backup folder is failing, so every page shows a banner. */
  backupProblem?: BackupProblem | null;
}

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
export interface AttachmentWire extends Omit<Attachment, "fileName" | "contentType" | "endToEnd"> {
  fileName: string | null;
  contentType: string | null;
  encryptedMetadata?: string | null;
}

/** Where a note belongs: the Home timeline, the Todo tab, the Quick notes tab or the Habits page. */
export type NoteKind = "Note" | "Todo" | "Quick" | "Habit" | "Budget";

/** How the writer felt, from awful to great; only timeline notes and quick notes have one. */
export const NOTE_MOODS = ["Awful", "Bad", "Okay", "Good", "Great"] as const;
export type NoteMood = (typeof NOTE_MOODS)[number];

/** Whether notes of this kind can have a mood (the server keeps none for todo lists and habits). */
export const moodAllowed = (kind: NoteKind) => kind === "Note" || kind === "Quick";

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
export interface NoteWire extends Omit<Note, "content" | "attachments"> {
  content: string | null;
  encryptedContent?: string | null;
  /** An end-to-end note's mood, encrypted and padded (docs/e2ee-spec.md §2a). */
  encryptedMood?: string | null;
  attachments: AttachmentWire[];
}

export interface NotePageWire {
  items: NoteWire[];
  nextCursor: string | null;
}

/** Note text encrypted in the browser, with blind tag tokens and encrypted tag names (docs/e2ee-spec.md §2, §4). */
export interface EncryptedNoteWire {
  content: string;
  tags: Array<{ token: string; name: string }>;
  /** The mood, encrypted and padded, "none" included; left out to keep the note's mood. */
  mood?: string;
}

/** feed: active unpinned notes; pinned; active: all active notes (search/tags); archived; trash. */
export type NoteState = "feed" | "pinned" | "active" | "archived" | "trash";

export interface Tag {
  name: string;
  noteCount: number;
}

/** A tag as the API returns it: end-to-end tags have a token and an encrypted name instead of a name. */
export interface TagWire {
  name: string | null;
  noteCount: number;
  token?: string | null;
  encryptedName?: string | null;
}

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
export interface LabelWire {
  id: string;
  name: string | null;
  encryptedName?: string | null;
  color: LabelColor;
  noteCount: number;
  hideNotes?: boolean;
}

/** What emptying the trash deleted. */
export interface EmptyTrashResult {
  notes: number;
  files: number;
}

/** How much the signed-in account stores. */
export interface StorageUsage {
  notesBytes: number;
  noteCount: number;
  filesBytes: number;
  fileCount: number;
  totalBytes: number;
  /** The most the account may store, notes and files together, as set by an administrator; null for no limit. */
  quotaBytes: number | null;
}

/** The database's size before and after compacting it (with its write-ahead log). */
export interface CompactResult {
  bytesBefore: number;
  bytesAfter: number;
}

/** What deleting all of an account's notes and files removed. */
export interface DeletedContent {
  notes: number;
  files: number;
}

/** Instance settings that administrators change. */
export interface InstanceSettings {
  allowRegistration: boolean;
  /** The most each account may store, notes and files together, in megabytes; null for no limit. */
  storageQuotaMb: number | null;
  /** The app's name, or null for Maple Notes. */
  appName: string | null;
  /** How many days a session lasts after it was last used (1 to 400). */
  sessionDays: number;
  /** Who must sign in with two-factor sign-in or a passkey. Leaving it out of a save keeps the current rule. */
  requireSecondFactor?: SecondFactorRule;
}

/** What the instance stores on its data volume, for administrators (totals only). */
export interface InstanceStorage {
  databaseBytes: number;
  filesBytes: number;
  backupsBytes: number;
  freeBytes: number | null;
  totalBytes: number;
}

export type ReminderRepeat = "None" | "Daily" | "Weekly" | "Monthly";

/** A note's reminder: the local time it was set for, in its time zone, and when it next goes off. */
export interface Reminder {
  noteId: string;
  /** Local date and time, `yyyy-MM-ddTHH:mm`, in `timeZone`. */
  at: string;
  timeZone: string;
  repeat: ReminderRepeat;
  nextAtUtc: string;
  lastSentAtUtc: string | null;
}

/** A device that receives the account's notifications. */
/** A signed-in browser or device of the account (Settings → Security). */
export interface SignedInSession {
  id: string;
  /** A short description such as "Firefox on Windows". */
  device: string;
  ipAddress: string | null;
  createdAtUtc: string;
  lastSeenAtUtc: string;
  /** When it ends at the latest, however often it is used. */
  expiresAtUtc: string;
  /** Whether this is the browser making the request. */
  current: boolean;
  /** Whether it signed in from a browser and network the account had not used in the last 90 days. */
  newDevice: boolean;
}

export interface PushDevice {
  id: string;
  name: string;
  /** Its push endpoint, so a browser can tell which device is itself. */
  endpoint: string;
  createdAtUtc: string;
  lastSentAtUtc: string | null;
}

export type AuditEvent =
  | "SignIn"
  | "SignInFailed"
  | "SettingsChanged"
  | "AccountChanged"
  | "AccountDeleted"
  | "PasswordChanged"
  | "TwoFactorEnabled"
  | "TwoFactorDisabled"
  | "RecoveryCodesReplaced"
  | "PasskeyAdded"
  | "PasskeyRemoved"
  | "RecoveryKeyReplaced"
  | "EncryptionChanged"
  | "SignedOutEverywhere"
  | "BackupSettingsChanged"
  | "BackupFailed"
  | "BackupPruned";
export type AuditFilter = "All" | "SignIns" | "FailedSignIns" | "Admin" | "Security";

/** One line of the audit log (administrators only). */
export interface AuditEntry {
  id: number;
  atUtc: string;
  event: AuditEvent;
  /** Who signed in, tried to, or acted; empty for a passkey nobody owns. */
  username: string;
  /** The account an administrator changed or deleted. */
  targetUsername: string | null;
  method: "Password" | "Passkey" | null;
  detail: string;
  ipAddress: string | null;
}

export interface AuditPage {
  items: AuditEntry[];
  nextCursor: number | null;
}

/** The result of checking the audit log's hash chain (administrators only). */
export interface AuditVerification {
  /** Whether every covered entry is unchanged and none is missing in between. */
  intact: boolean;
  checkedEntries: number;
  /** Entries written before the chain started (before version 1.22), which it cannot vouch for. */
  uncoveredEntries: number;
  /** The first entry that was changed, or that follows a deleted one. */
  firstBrokenId: number | null;
  problem: string | null;
  startedAtUtc: string | null;
  prunedThroughId: number;
}

export interface AdminUser {
  id: string;
  username: string;
  displayName: string;
  role: UserRole;
  isDisabled: boolean;
  noteCount: number;
  createdAtUtc: string;
  /** The account signs in with an authenticator code as well as the password. */
  twoFactorEnabled?: boolean;
  /** The account has at least one passkey. */
  hasPasskey?: boolean;
}

/** Whether two-factor sign-in is on, and how many recovery codes are left. */
/** A passkey of the signed-in account. */
export interface Passkey {
  id: string;
  name: string;
  /** Synced to other devices by a password manager or the platform. */
  backedUp: boolean;
  createdAtUtc: string;
  lastUsedAtUtc: string | null;
  /** The credential ID (base64), so the browser can ask for this passkey. */
  credentialId: string;
  /** Whether it also unlocks the end-to-end notes (docs/e2ee-spec.md §6a). */
  unlocksNotes: boolean;
}

/** A passkey that unlocks the notes, with the data key wrapped for it. */
export interface PasskeyUnlockKey {
  id: string;
  credentialId: string;
  wrappedKey: string;
}

/** Options for adding a passkey; binary fields are base64. */
export interface PasskeyCreationOptions {
  challengeId: string;
  challenge: string;
  rp: { id: string; name: string };
  user: { id: string; name: string; displayName: string };
  algorithms: number[];
  excludeCredentials: Array<{ id: string; transports: string[] | null }>;
  timeoutMs: number;
}

/** Options for signing in with a passkey; binary fields are base64. */
export interface PasskeyRequestOptions {
  challengeId: string;
  challenge: string;
  rpId: string;
  timeoutMs: number;
}

export interface TwoFactorStatus {
  enabled: boolean;
  recoveryCodesLeft: number;
}

/** A new authenticator secret, not saved until a code from the app confirms it. */
export interface TwoFactorSetup {
  /** The secret in Base32, for typing into an app. */
  secret: string;
  /** The otpauth:// link, shown as a QR code. */
  uri: string;
}

export interface EncryptionStatus {
  mode: EncryptionMode;
  /** True while existing notes and files are still being converted in the background. */
  inProgress: boolean;
  totalItems: number;
  remainingItems: number;
}

/** The next items the browser converts after a change to or from end-to-end encryption. */
export interface ConversionBatch {
  /** End-to-end: encrypt these items; any other mode: decrypt them. */
  mode: EncryptionMode;
  remaining: number;
  notes: Array<{
    id: string;
    content: string | null;
    encryptedContent: string | null;
    updatedAtUtc: string;
    /** Entering end-to-end mode: the mood to encrypt. */
    mood?: NoteMood | null;
    /** Leaving it: the encrypted mood to decrypt, if the note has one. */
    encryptedMood?: string | null;
  }>;
  attachments: Array<{
    id: string;
    fileName: string | null;
    contentType: string | null;
    sizeBytes: number;
    encryptedMetadata: string | null;
    /** Entering end-to-end mode: whether the file is a sticker. */
    isSticker?: boolean;
  }>;
  /** Labels whose names to encrypt or decrypt; they are saved again with PUT /api/v1/labels/{id}. */
  labels?: Array<{ id: string; name: string | null; encryptedName: string | null }>;
}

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
export interface SignInNotice {
  id: string;
  /** A short description such as "Safari on iOS". */
  device: string;
  atUtc: string;
}

// The scheduled backup to a folder (Features/Backup): the folder is MAPLE_BACKUP_DIR, usually a share Docker mounts.

/** Why a backup run or a folder check failed. */
export type BackupError =
  "NotConfigured" | "NotConnected" | "AccessDenied" | "NoSpace" | "VerifyFailed" | "Stopped" | "TimedOut" | "Failed";

export type BackupTrigger = "Scheduled" | "CatchUp" | "Manual";
export type BackupOutcome = "Succeeded" | "Failed" | "Stopped";
export type BackupStep = "Snapshot" | "Files" | "KeyRing" | "Verify" | "Retention";

/** Backups are failing: two failed runs in a row, or no good backup for 36 hours. */
export interface BackupProblem {
  consecutiveFailures: number;
  lastSuccessAtUtc: string | null;
  error: BackupError | null;
  message: string | null;
}

/** The daily schedule; saved means daily backups are on. */
export interface BackupSettings {
  /** `HH:mm`, in `timeZone`. */
  timeOfDay: string;
  timeZone: string;
  verifyAfterUpload: boolean;
}

/** The backup folder as the server sees it now. */
export interface BackupFolder {
  path: string;
  connected: boolean;
  error: BackupError | null;
  message: string | null;
  freeBytes: number | null;
}

export interface BackupProgress {
  runId: string;
  trigger: BackupTrigger;
  startedAtUtc: string;
  step: BackupStep;
  bytesDone: number;
  bytesTotal: number;
  filesDone: number;
  filesTotal: number;
  databaseBytes: number;
  stopRequested: boolean;
}

export interface BackupRun {
  id: string;
  startedAtUtc: string;
  finishedAtUtc: string;
  trigger: BackupTrigger;
  outcome: BackupOutcome;
  bytes: number;
  files: number;
  name: string | null;
  verified: boolean;
  error: BackupError | null;
  message: string | null;
  warning: string | null;
  deleted: number;
  /** Why its archive is still kept ("Daily", "Weekly", "Monthly", "Newest"), or null when gone or failed. */
  keep: string | null;
}

export interface BackupStatus {
  /** Null when MAPLE_BACKUP_DIR is not set: the feature is not set up. */
  folder: BackupFolder | null;
  /** Null while daily backups are off. */
  settings: BackupSettings | null;
  running: BackupProgress | null;
  nextRunAtUtc: string | null;
  lastSuccess: BackupRun | null;
  runs: BackupRun[];
  copies: number;
  copiesBytes: number;
  problem: BackupProblem | null;
  serverBytes: number;
  keepDaily: number;
  keepWeekly: number;
  keepMonthly: number;
}

export interface BackupCheck {
  ok: boolean;
  error: BackupError | null;
  message: string;
  location: string | null;
  freeBytes: number | null;
  warning: string | null;
}
