# Maple Notes architecture

This document describes how Maple Notes is built and why. It is written for contributors and for operators who
want to understand exactly what the encryption does and does not protect. The history of changes is in
[CHANGELOG.md](../CHANGELOG.md). The end-to-end encryption formats are specified in [e2ee-spec.md](e2ee-spec.md), and
what they protect against in [threat-model.md](threat-model.md). Third-party licensing is in
[licensing.md](licensing.md).

## Overview

One process serves everything: an ASP.NET Core 10 server hosts the REST API and the compiled React single-page
app. All state lives in one directory (`/app/data` in the container). The only secret needed to read it,
`MAPLE_MASTER_KEY`, is supplied at runtime and never stored there.

```mermaid
flowchart LR
    browser["Browser<br/>React SPA + service worker<br/>(end-to-end crypto)"] -- "HTTPS (via your proxy)<br/>cookie + antiforgery header" --> server
    subgraph container["Container (non-root, read-only root filesystem)"]
        server["ASP.NET Core 10<br/>API + static SPA"]
        worker1["Encryption migration worker"]
        worker2["Attachment cleanup worker"]
        worker3["Trash cleanup worker"]
        worker4["Audit log cleanup worker"]
        worker5["Reminder sender"]
    end
    subgraph data["/app/data (volume)"]
        db[("maple.db<br/>SQLCipher v4 format")]
        files["attachments/<br/>per-user encrypted files"]
        keys["keys/<br/>encrypted Data Protection key ring"]
        backups["backups/<br/>encrypted database copies"]
    end
    server --> db & files & keys
    worker1 --> db & files
    worker2 --> db & files
    worker3 --> db & files
    worker4 --> db
    worker5 --> db
    worker5 -- "Web Push" --> push(["Browser push services"])
    master(["MAPLE_MASTER_KEY<br/>environment or Docker secret"]) -.-> server
```

### Source layout

| Path | Contents |
|---|---|
| `src/MapleNotes.Server/Program.cs` | Entry point: command-line modes, middleware pipeline, service registration. |
| `src/MapleNotes.Server/Domain/` | Entities: `User` (with `UserPreferences`), `Session`, `KnownDevice`, `Passkey`, `Note` (with `NoteKind` and `NoteMood`; the note-kind registry `NoteKinds` says what each kind needs, see [Adding a note kind](#adding-a-note-kind)), `Attachment`, `Tag`, `Label`, `NoteReminder`, `PushSubscription`, `AuditEntry`, `InstanceSetting`. |
| `src/MapleNotes.Server/Features/` | One folder per feature: `Auth`, `Passkeys`, `Admin`, `Audit` (the hash-chained audit log), `Notes` (including daily notes, restoring and the trash), `Labels`, `Attachments`, `Encryption`, `EndToEnd` (key material, recovery, browser conversion), `Export`, `Preferences`, `Storage` (usage and limits), `Reminders`, `Push` (Web Push subscriptions and sending), `LinkPreviews` and `Branding`. Each has its controller, request/response records and service. |
| `src/MapleNotes.Server/Features/Notes/` | `NoteService` is one partial class split by area: `NoteService.cs` (constructor, limits), `.Reading.cs` (lists, search, single notes, versions, daily notes, calendar), `.Writing.cs` (create, restore, edit, pin/archive/move/label/trash), `.Trash.cs` (permanent deletion and trash retention), `.Tags.cs` (the tag list and a note's tags) and `.Content.cs` (API mapping, decryption and encryption, validation, moods, attachments). |
| `src/MapleNotes.Server/Infrastructure/` | Cross-cutting code: `Configuration`, `Crypto`, `Persistence` (EF Core, migrations, backups), `Storage` (attachment files), `Hosting`, `Web` (auth, antiforgery, security headers, rate limits). |
| `src/maple-web/` | React + TypeScript + Vite + Tailwind CSS single-page app. |
| `src/maple-web/src/crypto/` | Browser cryptography: Argon2id in a Web Worker, HKDF, envelopes, the attachment format, recovery keys, key storage, and the shared test vectors. |
| `src/maple-web/src/lib/` | Wire types (`types.ts`, built from `api.generated.ts`, which is generated from `docs/openapi.json`; see below), API client (`api.ts`, the entry point that every importer and test uses, joining one module per area in `lib/api/`: `request.ts` for the antiforgery token and `request()`, `saving.ts` for saves (kept in the outbox at once and sent in the background, or sent straight to the server with a deadline for sessions without "Keep me signed in"), `notes.ts`, `auth.ts`, `account.ts`, `reminders.ts`, `admin.ts` and `attachments.ts`), sign-in (`auth.ts`), end-to-end session (`e2ee.ts`), encryption at the API boundary (`noteCrypto.ts`), browser conversion (`conversion.ts`), habits (`habits.ts`: a habit's text, streaks and chart periods), the `yyyy-MM-dd` day keys that habits and budgets share (`dayKeys.ts`), budgets (`budgets.ts`: a project's text, the forecast and money formatting), the save queue that todo lists, habits and checkboxes ticked in notes share (`noteEditor.ts`), the note-kind registry (`noteKinds.ts`: each kind's name, export folder, page, menu item, feature switch and rules; see [Adding a note kind](#adding-a-note-kind)) and the kinds the user has turned on (`kinds.ts`), the side menu's items and order (`menu.ts`), the Settings search index and matcher (`settingsSearch.ts`: each setting's section, name, other words and the id of its element on the page, which a test checks against every section), label colours (`labels.ts`), tag suggestions (`tagSuggest.ts`, `caret.ts`), and loading only what is near the screen (`viewport.ts`). |
| `src/maple-web/src/sw/` | The service worker (`/sw.js`, built separately by `vite.sw.config.ts`): keeps the app and what starting and unlocking need (offline reading of notes comes from the device copy in `lib/noteCopy.ts`), decrypts end-to-end media and streams browser exports. |
| `src/maple-web/src/export/` | The browser export, a port of the server's, with the shared export vectors. |
| `src/maple-web/src/import/` | Restoring: a ZIP reader, the parser for every export format and for single files, and the runner that restores notes through the API. |
| `src/maple-web/src/components/` | Shared components. The budget project's bottom sheets have one file each (`CostSheet.tsx`, `ViewCostSheet.tsx`, `MethodSheet.tsx`, `SharesSheet.tsx`, `ProjectSheet.tsx`, with shared fields in `BudgetSheetParts.tsx`; `BudgetSheets.tsx` re-exports them). The note editor is `Composer.tsx`, with its attached-files list (`ComposerFileList.tsx`), default-label chips (`DraftLabelChips.tsx`) and sticker/mood/attach buttons (`ComposerToolbarButtons.tsx`) in their own files. |
| `src/maple-web/src/pages/` | Home (with today's daily note), Todo, Quick notes, Habits (with the progress chart and a month calendar), Budgets (the list and a project's page, with its forms as bottom sheets), Archive, Tags, Trash, Settings, Help, and the sign-in, unlock and recovery screens. Settings, Budgets, Habits and Help are loaded on first use (`components/LazyPage.tsx`); the service worker saves their files with the rest of the app, so they open offline too. |
| `tests/MapleNotes.Server.Tests/` | Unit and integration tests (xUnit v3, `WebApplicationFactory`). |
| `docs/openapi.json` | The server's OpenAPI description, written by Debug builds; the web app's wire types are generated from it. |
| `src/maple-web/scripts/api-types/` | The generator of `src/lib/api.generated.ts` (`npm run api:types`), with its own packages. |
| `scripts/` | Licence check and third-party notice generator (`check-licenses.py`, `notices/`), the instance verifier (`verify-instance.py`, tested by `test_verify_instance.py`) and the Dockerfile base-image digest refresher (`refresh-base-images.py`). |
| `site/` | The project website, published to GitHub Pages by `.github/workflows/pages.yml` with the app's icon and the screenshots in `docs/screenshots/`. |

### Request pipeline

`ForwardedHeaders` (trusted proxies only) → security headers → exception handler (RFC 9457 problem details) →
HSTS (HTTPS only) → static files → routing → authentication → rate limiter → authorization → controllers. The rate limiter runs after
authentication, so per-user policies see the signed-in user.
Every controller action requires a signed-in user unless marked `[AllowAnonymous]`, and every state-changing request
must carry a valid antiforgery token. Both are enforced globally, so a new endpoint is secure by default. A third
global filter (`SecondFactorEnrolmentFilter`) closes every signed-in endpoint not marked `[AllowDuringEnrolment]` to a
session that must still set up a second factor (see below), so a new endpoint is closed to such sessions too.

### API description and wire types

The server's OpenAPI description, `docs/openapi.json`, is written by every Debug build from the controllers, their
request and response records and their XML comments (`Microsoft.Extensions.ApiDescription.Server`; how to regenerate:
[development.md](development.md#api-description-and-web-app-types)). The build tool loads the program inside its own
process; `BuildTimeOpenApi` notices that, gives it a throwaway key and data folder and removes the hosted services, so
nothing starts. `OpenApiDescription` makes the file say what the API really sends: enums as their names (as the
controllers' `JsonStringEnumConverter` writes them), numbers only as numbers, no body for 202 and 204 responses, files
as binary, and no build-machine details. The generator sorts the shared schemas with the machine's culture, so the
project re-sorts them by ordinal name after each generation (`SortOpenApiSchemas` in the project file) and the file is
the same with or without ICU. These transformers change only the description, never a request or response.
No instance serves the description unless Development or `MAPLE_API_DOCS` switches the API reference on; a test checks
that Production maps no `/openapi` or `/scalar` route.

The web app generates `src/lib/api.generated.ts` from it with `openapi-typescript`, and `src/lib/types.ts` builds the
wire types from that:

- `Sent<T>`: a response as the server writes it. The description marks as required only the properties without a
  default (a request may leave those out), but a response always carries every property.
- `Narrow<T, {...}>`: the app narrows a property to a fixed list the server checks in code (the preference choices, a
  label's colour, an audit entry's method), or to what the server really sends (a note's `labelIds` is always a list
  and its mood never `None`). Each override must exist on the server's type and be assignable to it.
- `Replace<T, {...}>`: a nested object the app reads through its own type (for example `AuthStatus.user` as `User`),
  checked on its own.
- `Optional<T, keys>`: properties the server always sends that the app reads with a default (and test fixtures may
  leave out); they must still exist on the server's type.

Types the app builds for itself (the decrypted `Note`, `Attachment`, `Label` and `Tag`, and `ProblemDetails` with its
extension members) stay hand-written, and checks at the end of `types.ts` keep them to the server's property names,
keep the mood and second-factor lists equal to the server's, and check that the request bodies built from these types
have the shape the server reads. `lib/api/serverShapes.check.ts` does the same for the request bodies and small
answers typed inline in the API client (sign-in, registration, password change, recovery, conversion, note changes).
A server change that renames, removes or retypes something the app uses therefore
fails `tsc`. CI regenerates both files and fails on any difference, so they cannot go stale.

## Data

### Model

| Entity | Notes |
|---|---|
| `User` | Username (unique, case-insensitive), PBKDF2 hash of the key derived from the password with its Argon2id salt and parameters, role, encryption mode (`Off`, `AtRest`, `EndToEnd`), server-held wrapped data key (absent once an end-to-end account needs none), end-to-end key material (the browser's data key wrapped by the password and by the recovery key, and a hash of the recovery authentication key), security stamp, lockout state, and `Preferences` (titles, date format, which features are on, theme, accent colour and the side menu's order; one JSON column, plain in every mode). |
| `Note` | Owner, content bytes, `Scheme` (`None`, `Server`, `EndToEnd`), `Kind` (`Note` for the timeline, `Todo`, `Quick`, `Habit`, `Budget`), `DailyDate` (a daily note's day; unique per owner, given up when the note goes to the trash), pinned, `ArchivedAtUtc` (archive = soft delete), `TrashedAtUtc` (in the trash; deleted for good 30 days later by the trash cleanup worker), timestamps, `Revision` (concurrency token), `Mood` (0 for none, 1 to 5 for Awful to Great; notes and quick notes only) or, for end-to-end notes, `EncryptedMood`. A title is not a column: it is the text's first line written as a `# heading`, a todo list is a Markdown task list, and a habit is a `# name` followed by one `- yyyy-MM-dd` line per day done, and a budget project is a `# name`, a `budget: amount · start → end · surprises: N%` line and `## Spent` / `## Expected` lists of `- date · category · amount · what for` lines (details and a `receipt: <attachment id>` indented under a line; an expected cost paid in parts gets an indented `id: <6 base36 characters>` and each payment towards it a `towards: <id>`, and the forecast counts only what is left of it), so all of them are encrypted and exported like any text. Habits and budget projects never change kind. A budget note's attachments are exactly the receipts its lines name. |
| `Attachment` | Owner, optional note, sanitized file name, content type, size, storage key, `Scheme`, `Revision`, `IsSticker` (a picture from a sticker pack). End-to-end files store a placeholder name and type, and their real ones (and the sticker flag) encrypted in `EncryptedMetadata`. |
| `Tag` / `NoteTags` | Per-user tags parsed from `#tags` in note text. Tags of end-to-end notes have no name: a blind token (HMAC) and the name encrypted by the browser. |
| `Label` / `NoteLabels` | Per-user coloured labels put on notes by hand (or, from the `defaultLabels` preference, on new notes written with Home's + button, which the writer can take off first): a name (or, for end-to-end accounts, the name encrypted by the browser for the label's ID) and one of ten colours. At most 100 per account and 20 per note. |
| `InstanceSetting` | Runtime settings changed by administrators (open registration), and the server's VAPID key pair for push notifications. |
| `NoteReminder` | A note's reminder: local start time, time zone, repeat, next time (UTC), last sent. One per note; removed with the note. |
| `PushSubscription` | A device that receives notifications: push endpoint, browser key and auth secret, a name. At most 20 per account. |
| `AuditEntry` | The audit log: time, event (`SignIn`, `SignInFailed`, `SettingsChanged`, `AccountChanged`, `AccountDeleted`, and people's own changes: `PasswordChanged`, `TwoFactorEnabled`, `TwoFactorDisabled`, `RecoveryCodesReplaced`, `PasskeyAdded`, `PasskeyRemoved`, `RecoveryKeyReplaced`, `EncryptionChanged`, `SignedOutEverywhere`), the username given or acting (copied, not a foreign key, so it outlives the account), the account acted on, the sign-in method, a one-line description, the client address, and `Hash`: HMAC-SHA256 under the audit key of the previous entry's hash and this entry's fields (`AuditChain`). Written by `AuditLog` from the sign-in, account and admin controllers under one process-wide lock, so each entry links to the one before; listed newest first, 50 a page, at `GET /api/v1/admin/audit` (filter `Security` for people's own changes); checked at `GET /api/v1/admin/audit/verify`, which names the first entry whose link does not match. With `MAPLE_AUDIT_STDOUT=true` each entry is also printed as a JSON line. |
| `AuditChainAnchor` | One row: where the chain starts. `LegacyThroughId` is the newest entry written before 1.22 (not covered), `PrunedThroughId` and `Hash` are the last entry pruning deleted and its hash, which the oldest kept entry must link to, and `Mac` is an HMAC over these fields, so the anchor cannot be moved to hide deleted entries. |

All IDs are UUID version 7, so they sort by creation time. Every query that touches notes, tags or attachments filters
by the signed-in owner; requests for another user's items return 404, never 403, so their existence is not revealed.

### Adding a note kind

A note's kind (`Domain/NoteKind.cs`, stored as its name) decides where the app shows it. Everything else a kind needs
is declared in one registry per side, and the code that used to switch on kinds reads from it:

- **Server:** `Domain/NoteKinds.cs`. Each `NoteKindInfo` gives the kind's plural name (for messages), export folder,
  side-menu item, feature switch (a `UserPreferences` property name), and its rules: a fixed shape (never changes
  kind), counted in tag, label and calendar counts when none are named, can be a daily note, can have a mood, can have
  a reminder, hidden by labels that hide their notes. `NoteService` (listing, counts, daily notes, kind changes),
  `NoteMoods.Allowed`, `ReminderService` and `NoteExporter` read it, and the kind error messages are built from it.
  `NoteKindRegistryTests` fails when an enum value has no entry, and checks that each menu item is one of
  `UserPreferences.MenuItems` and each feature switch is a boolean preference.
- **Web:** `src/maple-web/src/lib/noteKinds.ts`. `NOTE_KINDS` gives each kind's name (the trash and card badges),
  whether cards show it as a badge, export folder, side-menu item, address, feature switch, whether it is listed
  among notes and counted by default, whether it takes moods, stickers and reminders, whether labels hide it, when the
  editor shows a title, and its Help section. It is checked with `satisfies Record<NoteKind, NoteKindInfo>`, and
  `NoteKind` is generated from the server's enum, so a kind added on the server fails `tsc` until it is registered.
  The side menu, Home's shortcut chips, the trash, the export, the restore parser, the offline copy's counts and
  filters, Settings search, moods and stickers all read it. `lib/noteKinds.test.ts` checks the entries against the
  menu, the preferences and Help.

To add a kind, change these places (the compiler or a test points at each one you miss):

1. `Domain/NoteKind.cs`: the new value (never renumber or rename one: the database stores the names).
2. `Domain/NoteKinds.cs`: its `NoteKindInfo`. If it has a page that can be turned off, add the boolean to
   `UserPreferences` and the menu item to `UserPreferences.MenuItems` (preferences are one JSON column, so no
   migration).
3. `dotnet build` and `npm run api:types`, then commit `docs/openapi.json` and `src/lib/api.generated.ts` (CI checks
   both).
4. `lib/noteKinds.ts`: its `NOTE_KINDS` entry; `lib/preferences.ts`: the new switch's default.
5. The tables `tsc` then asks for, each keyed by kind: `KIND_MENU` in `lib/menu.ts` (menu label and icon),
   `TRASH_SUMMARY` in `pages/TrashPage.tsx` (null shows the note's text) and `HOME_SHORTCUTS` in
   `components/HomeHeader.tsx` (null for no chip).
6. The kind's own page and its route in `App.tsx`, and its Help section in `help/guide.ts` (the id the registry
   names).

Left as code on purpose, because it is not a per-kind table: `Note` as the default kind (request defaults, the restore
parser's fallback, exports leaving out the `Kind:` line for timeline notes); the card menu's **Move to Home** and
**Move to quick notes**, which only move between those two kinds; the routes in `App.tsx` (the pages load lazily, so
the registry cannot hold them); and each kind's own page, queries and Settings section.

### Feed pagination

The feed uses keyset (cursor) pagination on `(CreatedAtUtc, Id)` descending, backed by an index on
`(UserId, CreatedAtUtc, Id)`, and one on `(UserId, Kind, CreatedAtUtc, Id)` for the timeline and the Todo, Quick
notes and Habits tabs, which each list one kind. A cursor is the position of the last item shown, so notes posted
while the user scrolls never shift later pages. Pinned notes are a separate list shown above the feed. The trash is
listed most recently deleted first, with the same kind of cursor on `(TrashedAtUtc, Id)`.

A third index, `(UserId, Kind, IsPinned, ArchivedAtUtc, TrashedAtUtc, CreatedAtUtc, Id)`, serves the feed and pinned
lists and the tag and label counts from the index alone. The list queries compare `IsPinned` with a parameter rather
than as a bare flag, because SQLite can only seek an index on an equality. Tag and label counts are one grouped query
over the links. With 3,000 notes (1,200 of them with files), measured in-process before and after 1.8: the first
feed page 2 ms both times, the pinned list 29 ms → 1.5 ms, the tag counts 5 s → 5 ms. Reading a note's row
means decrypting its database pages, which is what made per-tag subqueries over every note so slow.

In the browser, the lists load 20 notes at a time as the end of the list comes within 600 px. Each card is laid out
only when near the screen (`content-visibility: auto`). Pictures load lazily, and players, end-to-end decryption in
the page and link previews start only when their note is within 800 px (`useNearViewport`).

Searches, tag views, tag counts and the archive cover every kind the user has turned on, except habits and budget
projects: only the Habits page lists habits, loading them all, oldest first, and it draws the progress chart in the
browser from their text. The Budgets page likewise loads every project and works out each forecast in the browser,
so the server never needs to read the amounts (which end-to-end accounts encrypt like any other text). The side-menu calendar counts active notes per day with `GET /api/v1/notes/calendar`, which converts creation
times to the given time zone on the server (a month at a time, at most 62 days); a day's notes are the feed
filtered by `createdFrom`/`createdBefore`, the instants that day starts and ends.

Days and times use the account's `timeZone` preference, or the device's own when it is empty (Automatic). The server
only stores and validates it (an IANA name); the browser does the work. `lib/dates.ts` keeps the chosen zone for the
whole app (set by `AppShell` before anything renders): calendar days stay local-midnight `Date`s, `calendarDay` turns
an instant into the day it falls on in the zone, `startOfDay` turns a day into the instant it starts there (checked
twice, for days next to a daylight-saving change), and `lib/format.ts` formats times with `timeZone` set. The calendar,
writing stats and exports pass the zone to the server. Changing it refetches notes, since days are named in it.

Search runs over decrypted text, so it cannot use the database. It scans the user's notes in batches of 200 and
decrypts them in memory, scanning at most 5,000 notes per request. If it reaches that limit it returns what it has
found plus a cursor to continue from, so response time stays bounded on large accounts. The server cannot search
end-to-end notes; for those accounts the web app pages through the feed and searches the decrypted text itself.

### Files on disk

```text
/app/data/
├── maple.db, maple.db-wal          database (SQLCipher v4 format, WAL mode)
├── attachments/2d/1c/<id>-<suffix>.bin
├── keys/key-<guid>.xml             Data Protection keys, each encrypted (see below)
├── backups/maple-<time>-<reason>.db encrypted database copies (the newest 5 are kept)
└── backups/run/<id>.tmp            the nightly backup's database copy, only while a run goes (outside the maple-*.db pattern)
```

Attachment files are sharded by the random tail of their ID. Every write of a file's content gets a fresh random
suffix, which is what makes crash-safe re-encryption possible (see below). Storage keys are validated against a strict
pattern before use, so a tampered database row cannot point outside the attachments directory.

## Cryptography

### Key hierarchy

```mermaid
flowchart TD
    mk(["MAPLE_MASTER_KEY<br/>256-bit, never stored"]) -- HKDF-SHA256 --> dbk["Database key<br/>(SQLCipher raw key)"]
    mk -- HKDF-SHA256 --> kek["Key-encryption key"]
    mk -- HKDF-SHA256 --> dpk["Data Protection wrapping key"]
    mk -- HKDF-SHA256 --> pk["Prelogin key<br/>(pseudo-salts for unknown usernames)"]
    mk -- HKDF-SHA256 --> tfk["Two-factor key<br/>(seals authenticator secrets, keys recovery-code HMACs)"]
    mk -- HKDF-SHA256 --> ak["Audit key<br/>(keys the audit log's hash chain)"]
    mk -- HKDF-SHA256 --> iak["Instance attachment key<br/>(files of accounts with encryption off)"]
    mk -- HKDF-SHA256 --> fp["Fingerprint<br/>(8 hex chars, safe to log)"]
    kek -- "AES-256-GCM wrap<br/>bound to the user ID" --> dek["Per-user data key<br/>(stored wrapped in Users)"]
    dek -- "AES-256-GCM envelope" --> notes["Note text"]
    dek -- "HKDF per file → chunked AES-256-GCM" --> att["Attachment files"]
    iak -- "HKDF per file → chunked AES-256-GCM" --> att
    dpk -- "AES-256-GCM" --> ring["Data Protection keys<br/>(sign session cookies)"]
```

Each derived key uses its own HKDF label (`maple-notes/v1/...`), so learning one key reveals nothing about the others
or the master key.

Attachment files are always encrypted on disk, whatever the account's mode, because they live outside the encrypted
database. With encryption off they use the instance attachment key (`ContentScheme.Instance`, label
`maple-notes/v1/instance-attachment`, key version 0 in the file header) in the same chunked format, so range requests
work the same. Each file still gets its own key and is bound to its owner's and its own ID. Files stored as plaintext
before 1.22 keep `ContentScheme.None` until the encryption migration worker, which already converts content when an
account changes mode, rewrites them; it finds them in every mode, writes the encrypted copy under a new storage key and
switches the row before deleting the old file, so it can be interrupted at any point.

Accounts with end-to-end encryption have a second hierarchy that lives in the browser. Its root is independent of the
master key, and the server only ever sees it wrapped ([e2ee-spec.md](e2ee-spec.md) §1, §3, §6):

```mermaid
flowchart TD
    pw(["Password"]) -- "Argon2id (64 MiB) in the browser" --> ms["Master secret"]
    ms -- HKDF --> ak["authKey<br/>(sent at sign-in; server keeps a PBKDF2 hash)"]
    ms -- HKDF --> wk["wrapKey<br/>(never leaves the browser)"]
    rk(["Recovery key<br/>32 random bytes, shown once"]) -- HKDF --> rwk["recoveryWrapKey"]
    rk -- HKDF --> rak["recoveryAuthKey<br/>(server keeps a PBKDF2 hash)"]
    wk -- "AES-256-GCM wrap" --> dk["End-to-end data key<br/>32 random bytes from the browser<br/>(server stores two wrapped copies)"]
    rwk -- "AES-256-GCM wrap" --> dk
    dk -- HKDF --> nk["Note key"] --> n2["Note text"]
    dk -- HKDF --> mdk["Metadata key"] --> md["Tag names, file names and types"]
    dk -- HKDF --> tik["Tag index key<br/>(HMAC-SHA256)"] --> tt["Tag tokens"]
    dk -- "HKDF per file" --> fk["File keys"] --> f2["Attachment files"]
```

The sign-in key hierarchy (password → `authKey`) applies to every account; the wrapping and data keys exist only once
an account has turned on end-to-end encryption.

### Database

The whole SQLite file is encrypted by [SQLite3 Multiple Ciphers](https://utelle.github.io/SQLite3MultipleCiphers/),
configured for the SQLCipher v4 format (AES-256-CBC pages with HMAC-SHA512). A raw 256-bit key is used instead of
a passphrase: the key is already high-entropy, and skipping SQLCipher's PBKDF2 makes opening a connection about 100×
cheaper. The official `sqlcipher` tool opens the file with `PRAGMA key = "x'<hex key>'";`, which gives an
independent recovery path. `secure_delete` is on, so deleted content is overwritten rather than left in free pages.

### Note envelope (AES-256-GCM)

```text
[0]      format version (1)
[1]      key version
[2..13]  96-bit random nonce
[14..29] 128-bit authentication tag
[30..]   ciphertext
```

The header bytes are authenticated together with the associated data `maple-notes/v1/note/{userId}/{noteId}`. A
ciphertext copied onto another note or into another account therefore fails to decrypt instead of showing the wrong
content. Wrapped data keys and Data Protection keys use the same envelope with their own associated data.

### Attachment stream format (chunked AES-256-GCM, STREAM construction)

```text
header (42 bytes): "MNAE" | version (1) | key version | chunk size (uint32, 65,536) | 32-byte random salt
chunk i:           ciphertext (≤ 64 KiB) | 16-byte tag
nonce of chunk i:  7 zero bytes | i (uint32, big-endian) | final-chunk flag
```

Each file has its own key, `HKDF(user data key, salt, "maple-notes/v1/attachment")`, so nonces can never repeat
across files. Each chunk also authenticates the header and the owner and attachment IDs. This design provides:
- constant memory for any file size;
- detection of modified, reordered, truncated or extended files;
- random access. `DecryptingAttachmentStream` is seekable and decrypts only the chunks a request touches, which is
  what lets downloads honour HTTP Range requests, needed for video seeking on iOS Safari.

### Data Protection key ring

ASP.NET Core Data Protection keys sign the session cookie and antiforgery tokens. On Linux they are normally stored
unencrypted. Maple Notes wraps each key with the Data Protection wrapping key before writing it, so a copy of the data
volume cannot be used to forge a session.

### What the encryption protects

| Threat | Off / encrypted at rest | End-to-end |
|---|---|---|
| Stolen disk, copied volume or leaked backup (without the master key) | **Protected** for the database, the key ring and attachment files: in Off mode files are encrypted with the instance attachment key, in encrypted-at-rest mode with the account's data key. | **Protected**, twice over. |
| Someone who knows the master key, or reads the server's memory or data while it runs | **Not protected.** The server holds the keys. | **Protected.** The server never has the key; it sees ciphertext, sizes, timestamps, and which notes share a tag. |
| Someone who takes over the server and changes the web app it serves | **Not protected.** | **Not protected** once the user signs in or unlocks with the modified app, which could capture the password. See [threat-model.md](threat-model.md). |
| Tampering with stored ciphertext | **Detected.** Authenticated encryption everywhere. | **Detected**, in the browser. |
| An administrator reading users' notes through the app | **No API exists** for it. | Impossible without the user's password or recovery key. |
| Leftover copies after account deletion | **Unreadable.** Deleting the account destroys its wrapped data key; database backups made before the deletion still contain it until they are rotated out. | Backups keep the wrapped keys, which open only with the password or recovery key of that time. |

Each account chooses its mode in Settings; the database is always encrypted. [threat-model.md](threat-model.md)
covers each adversary, what end-to-end encryption still reveals, and its limits.

## Encryption modes and migration

Every account has a mode: `Off`, `AtRest` (encrypted by the server with a key it holds) or `EndToEnd` (encrypted by
the browser with a key the server never sees; see [e2ee-spec.md](e2ee-spec.md)). Every note and attachment records its
own scheme (`None`, `Server` or `EndToEnd`), so content stays readable while an account changes mode.

Switching encryption at rest on or off (proof of the password required) only changes `User.EncryptionMode`; new
content follows the new mode at once. The background `EncryptionMigrationService` brings existing content in line. It
runs at startup, when signalled by a change, and every five minutes. It converts every note and attachment whose
scheme (`None` or `Server`) does not match the account's mode. Because the target is re-read before every batch and
every item records its own state, the process is resumable, idempotent and self-correcting: flipping the setting back
mid-way simply converges the other way. The server never touches end-to-end content or the content of end-to-end
accounts: it cannot read the former, and in end-to-end mode it accepts new content only as ciphertext (plain text gets
HTTP 409).

Content is converted to and from end-to-end encryption by the browser, which holds the key: it fetches batches from
`/api/v1/account/conversion`, converts each note or file and sends it back, one atomic request per item, while the app
is open (`src/maple-web/src/lib/conversion.ts`). A note converts only if it was not edited meanwhile, keeping its
timestamps; files are replaced through a new storage key. The server then deletes keys nothing needs any more: its own
data key once an end-to-end account has no server-encrypted item left, or the end-to-end key material once an account
that left end-to-end mode has no end-to-end item left
([e2ee-spec.md §3](e2ee-spec.md#3-the-e2ee-data-key-and-its-subkeys)).

For an end-to-end account the web app encrypts and decrypts at its API boundary (`src/maple-web/src/lib/noteCrypto.ts`),
so the rest of the interface works with plain notes: new notes get an ID chosen in the browser, tags become blind
tokens with encrypted names, tag filters send tokens, search runs in the browser over decrypted pages of notes, and
files are encrypted with their names before upload.

Crash safety:
- **Notes** convert in batches of 100, each saved in one transaction. A crash rolls the whole batch back.
- **Attachments** are written as a new file under a new storage key. Only then is the database row switched to the
  new key and state (a single update), and only after that is the old file deleted. At every instant the row points at
  a complete file. A leftover copy from a crash is an orphan, removed by the hourly `AttachmentCleanup`.
- **Concurrent edits** are caught by the `Revision` concurrency token, which `MapleDbContext` increments on every
  update. If a user saves a note while it is being converted, the conversion fails and is retried on the next pass.
  The user's edit is never overwritten. The API reports such races as HTTP 409.
- **Damaged items** (unreadable ciphertext or a missing file) are logged and skipped, so they cannot stall the rest.

These cases are covered by tests that simulate a crash after a converted file is written, a crash in the middle of a
note transaction, and a concurrent edit.

## Authentication and sessions

- Key-derived sign-in ([e2ee-spec.md §1](e2ee-spec.md#1-password-derived-keys-every-account)): the password never
  reaches the server. The browser asks `POST /api/v1/auth/prelogin` for the account's Argon2id parameters (64 MiB,
  3 passes, a random 16-byte salt per account), derives a master secret in a Web Worker, and splits it with HKDF into
  an authentication key, which it sends, and a wrapping key, which stays in the browser for end-to-end encryption.
  Registration, password changes and every password confirmation work the same way. Password rules (at least 10
  characters) are therefore checked by the web app.
- The server stores the authentication key only as a hash: ASP.NET Core Identity's hasher, PBKDF2-HMAC-SHA512 with
  210,000 iterations (the OWASP recommendation). Hashes with older parameters are upgraded at the next sign-in.
  Accounts created by 1.0.0 keep their password hash, marked `LegacyPassword`, until their next sign-in sends the
  password once with the new key.
- Prelogin and sign-in answer identically for unknown users and wrong passwords, including timing: unknown usernames
  get the default parameters with a stable pseudo-salt derived from the prelogin key, and are checked against a dummy
  hash. Five failures lock the account for 15 minutes; unknown names are counted the same way in memory
  (`UnknownUsernameLockout`, at most 10,000 names), so the lockout does not reveal which names exist. Password
  confirmations (changing the password, two-factor sign-in, passkeys, the encryption mode or the recovery key, deleting
  the account or its content) share the account's counter through `AccountService.ConfirmPasswordAsync`, and a locked
  account refuses them with the same 429. Prelogin and the authentication endpoints are rate-limited per client IP
  (`MAPLE_AUTH_RATE_LIMIT`, a separate budget for each) and, all clients together, by a global concurrency limiter
  (`RateLimitPolicies.CreateGlobalLimiter`: one request per processor, at least four, with 100 waiting), so many
  addresses cannot keep every core busy with PBKDF2.
- Passkeys (`Features/Passkeys`): WebAuthn without attestation, checked with .NET's cryptography (no WebAuthn
  library). `WebAuthn.cs` checks the client data (type, one-time challenge, origin, not cross-origin), the RP ID hash
  (the request's host name), the user-present and user-verified flags, the ES256 or RS256 signature, and the counter.
  Challenges live in memory for five minutes and are removed when answered (`PasskeyChallenges`), so a restart only
  makes an open prompt fail. Sign-in uses discoverable credentials (no username first), so the request options name no
  account. The `Passkeys` table holds the credential ID, public key (SubjectPublicKeyInfo), counter, name, backup state
  and, for end-to-end accounts, the data key wrapped for the passkey (e2ee-spec.md §6a); rows go with the account.
- Session cookie: `HttpOnly`, `SameSite=Strict`, `Secure` over HTTPS, sliding expiry with "keep me signed in",
  otherwise a browser-session cookie. The expiry is 30 days unless administrators chose another length, up to 400 days
  (`SessionDays` in `InstanceSettings`); it is set when the session signs in, and renewal keeps it, so a new length
  applies from each device's next sign-in. It is validated against the database on **every** request, so a
  password change, "sign out everywhere", disabling or deleting an account takes effect immediately.
- Server-side sessions (`Sessions` table, `SessionService`): every sign-in adds a row (ID, account, sign-in time, last
  use, absolute expiry, the account's security stamp, a short device description such as "Firefox on Windows", and the
  client address after trusted proxies), and the cookie carries its ID beside the account claims. A request is accepted
  only while the row exists, carries the account's current stamp, has been used within the idle length above, and is
  before its absolute expiry: 90 days after sign-in (`MAPLE_SESSION_MAX_DAYS`), however often it is renewed. "Sign
  out" deletes the row, so a copy of the cookie stops working too, and with it the session's secret ([e2ee-spec.md
  §7](e2ee-spec.md#7-keeping-the-key-in-the-browser)) is never handed out again. `GET /api/v1/auth/sessions` lists the
  account's live sessions (the requesting one marked `current`), and `DELETE /api/v1/auth/sessions/{id}` ends one;
  Settings → Privacy & security shows that list, and signs the current browser out through the normal sign-out so its
  unsent changes and saved key are forgotten too. The
  last-use time is written at most every five minutes. Rows that have ended are deleted at the account's next sign-in
  or device list. A cookie from before 1.22 gets a row on its first request, so the upgrade signs nobody out.
- New-device notices (`KnownDevices` table, `SignInDevices`): each sign-in records its device description and network
  (the client address cut to an IPv4 /24 or IPv6 /48, so an address that changes inside one home or mobile network
  is not new). A pair not seen on the account in the last 90 days, on an account that already had a device, marks the
  session `newDevice`, sends a push message without note content to the account's subscriptions (a failing push
  service never fails the sign-in), and leaves a pending notice that `GET /api/v1/auth/sign-in-notices` returns to
  every other session until `POST .../{id}/dismiss` or "sign out everywhere". Sessions made for pre-1.22 cookies and
  the account's first sign-in are recorded without a notice. Rows not used for 90 days are deleted at the next sign-in.
- Step-up confirmation (`RecentConfirmation`, `ConfirmationService`): actions that take all the notes away or weaken
  the account or the server are marked `[RequiresRecentConfirmation]` (the server export, the administrator's instance
  settings and user changes and deletion, adding or removing a passkey, turning off two-factor sign-in and replacing the
  recovery codes). They answer 403 with the problem `code` `confirmation_required` unless the session's
  `ConfirmedAtUtc` is less than ten minutes old. A sign-in sets it; later, `POST /api/v1/auth/confirm` sets it with
  exactly one of a password proof, an authenticator or recovery code (only with two-factor sign-in on), or a passkey's
  answer to a challenge from `POST /api/v1/auth/confirm/passkey-options`, issued to this account for confirming and
  checked with user verification. Wrong passwords and codes count toward the sign-in lockout. `GET /api/v1/auth/confirm`
  says until when the session counts as confirmed. In the web app, `lib/api.ts` turns that 403 into the **Confirm it is
  you** prompt (`lib/confirmation.ts`, `components/ConfirmIdentityDialog.tsx`; requests refused together share one
  prompt) and repeats the request once after it; dialogs that already hold a password proof send it to
  `POST /api/v1/auth/confirm` first, and exports check `GET /api/v1/auth/confirm` before they start, since a download
  link cannot show a prompt. The confirmation belongs to one session, and rows made for cookies
  from before 1.22 start without one. The filter is the attribute itself, so it runs after the controller's role check:
  a member calling an administrator endpoint is refused as before, not asked to confirm. Requests that already carry a
  password proof (passkeys, two-factor changes) still need it as well.
- CSRF: `SameSite=Strict`, plus an antiforgery token in the `X-XSRF-TOKEN` header on every state-changing
  request. The export download is a GET that changes nothing, and a cross-site request never carries the
  SameSite=Strict cookie.
- Required second factor (`SecondFactorPolicy`, the `RequireSecondFactor` instance setting: `Off`, `Administrators`
  or `Everyone`, default `Off`): an account the rule covers that has neither two-factor sign-in nor a passkey still
  signs in, but until it sets one up every endpoint except `GET /auth/me`, `GET /auth/session-key`, sign-out, sign-out
  everywhere and the two-factor and passkey setup endpoints answers 403 with the problem `code`
  `second_factor_enrolment_required`; `UserResponse.secondFactorEnrolmentRequired` tells the web app to show the
  enrolment prompt (`pages/EnrolmentPage.tsx`, chosen in `App.tsx` before the unlock screen, since the end-to-end key
  cannot be fetched from such a session). The API client fires a window event on that 403, so a session restricted
  while the app is open fetches the account again and switches to the prompt. The check runs on each request rather than being stamped on the session, so turning the rule on
  restricts sessions that already exist, and enrolling lifts it without signing in again. The administrator saving a
  rule that covers them must already have a second factor (409 otherwise), and an administrator cannot turn off
  two-factor sign-in for a covered account that has no passkey (409). Changes to the rule are in the audit log.
- The first account becomes the administrator. The last active administrator cannot delete their own account,
  because the next visitor could otherwise claim the instance by creating the first account.

## Uploads and downloads

Uploads are parsed with `MultipartReader` and streamed straight to storage, encrypting on the way when required.
MVC's form binding is disabled for that action so the body is never buffered. A counting stream enforces
`MAPLE_MAX_UPLOAD_MB` while reading. File names are sanitized.

With **Shrink photos before uploading** on, the web app shrinks still images before they upload
(`src/maple-web/src/lib/shrinkPhoto.ts`): it decodes them upright with `createImageBitmap`, draws them with high-quality
smoothing at most the chosen photo size's longest side, and re-encodes them as JPEG at that size's quality: Large is 2560
pixels at 85%, Medium 1920 at 80% and Small 1280 at 75% (the `photoSize` preference). Presets rather than a free ratio,
as photo and messaging apps offer, because size and quality only work well in matching pairs. It keeps the original when the browser cannot
decode it, when it has transparent pixels, or when the result is not at least a tenth smaller. The server sees only
an ordinary upload, and for end-to-end accounts the shrunk file is what gets encrypted.

Downloads display only passive media inline: common image, audio and video types, and plain text. Everything else,
including SVG and HTML, is sent as a download with a generic content type. Each download also carries `nosniff` and
`Content-Security-Policy: default-src 'none'; img-src 'self'; media-src 'self'; style-src 'unsafe-inline'; sandbox`, so an
uploaded file can never run script in the app's origin. The `img-src` and `media-src` entries let inline pictures, audio
and video load from this origin.

End-to-end files are encrypted in the browser before upload and served back as ciphertext. The web app's media
service worker (`src/maple-web/src/sw`) decrypts them for the page at `/e2ee/attachments/{id}`, fetching only the
chunks a request needs, so video seeks without a full download; it applies the same inline rules and headers. Without
the worker, the page decrypts whole files into `blob:` URLs ([e2ee-spec.md §5](e2ee-spec.md#5-attachments)).

### Stickers

Sticker packs are ZIP files of pictures that the user adds in Settings → Features (`src/maple-web/src/lib/stickers.ts`,
a port of Falcon Notes' `StickerPackService`). The browser reads each pack, keeps only PNG, JPEG, GIF and WebP pictures
recognised by their first bytes (at most 2 MB each and 300 per pack, from a ZIP of at most 200 MB), and stores them in
its IndexedDB (`maple-notes-stickers`), in one transaction so a pack is there whole or not at all. Packs never reach
the server and are not in exports: they are not the user's writing. Putting a sticker on a note uploads a copy of the
picture as an ordinary attachment marked as a sticker (the form field `sticker=true`, or `"sticker":1` in the
encrypted metadata, [e2ee-spec.md §5](e2ee-spec.md#5-attachments)), so the note keeps it when the pack is removed and
on every device. The server accepts the flag only for images.

## Reminders and push notifications

A note or quick note can have one reminder (`NoteReminders`): the local date and time the user chose, its IANA time
zone (the app's chosen zone), how it repeats (once, daily, weekly, monthly) and the next time in UTC. Repeats are
computed in local time from the first one (`ReminderSchedule`), so 09:00 stays 09:00 across daylight-saving changes,
a time skipped by the change moves an hour later, and a monthly reminder on the 31st falls on the last day of shorter
months. `ReminderSenderService` checks every 30 seconds, sends what is due to every device of the account, and moves
each reminder on; one-off reminders are removed once sent. Reminders on archived or trashed notes, or more than 12 hours
late (the server was off), are not sent.

Notifications use Web Push without a library. `WebPushCrypto` encrypts messages (RFC 8291, `aes128gcm`) and signs the
VAPID header (RFC 8292, ES256) with .NET's cryptography; the server's VAPID key pair is made once and kept in
`InstanceSettings`. Each browser that turns notifications on registers its subscription (`PushSubscriptions`: endpoint,
P-256 key, auth secret, a device name); a push service answering 404 or 410 removes it. Endpoints must be `https` on a
public named host and are reached through the link-preview `NetworkGuard`. In the browser, `lib/push.ts` subscribes
through the service worker, which shows each message and opens `/reminders?note=<id>` when it is tapped
(`sw/notify.ts`). The message is the note's first line, or a fixed text for end-to-end notes.

## Leaving with unsaved text

The app has its own small router (`lib/router.tsx`). A composer with unsaved text registers a leave guard
(`useLeaveGuard`: dirty, save, discard). `navigate()` and in-app links then wait for the answer in `LeaveDialog`
(Save, Discard, Keep editing). A Back press has already changed the address when `popstate` fires, so the router's own
listener, registered before any other, pushes the page back at once (the app never re-renders) and replays
`history.back()` after Save or Discard. `beforeunload` shows the browser's prompt for closing or reloading the tab. In
the installed app, Back on Home already stays on Home (`useStayOnHome`), so nothing is asked there.

## Printing a note

`components/PrintNote.tsx` renders the note into a layer that is a direct child of `body` and hidden on screen. While
it is shown, `body.printing-note` is set and the `@media print` rules in `index.css` hide every other child of `body`
and force black on white, whatever the theme. The print dialog opens once the note's pictures have loaded (end-to-end
pictures through the same decryption as on screen, so nothing leaves the browser) or after 10 seconds. The page
title is the note's title meanwhile, which browsers suggest as the PDF's file name; `afterprint` puts everything back.
Nothing is sent to the server.

## Export

`GET /api/v1/export` streams a ZIP archive. Notes are read in batches of 200 in chronological order and decrypted in
memory, and attachments are decrypted chunk by chunk. File names derive from the note's local creation time and first
line (`2026-09-28_1430_buy-maple-syrup.md`). They are safe on Windows, macOS and Linux, and made unique
case-insensitively. Folders follow the chosen layout; todo lists, quick notes, habits and budget projects go under `todo/`,
`quick-notes/`, `habits/` and `budgets/`. Attachments go to `attachments/` and are linked from notes by relative path. Every
format records each note's ID (the manifest does for plain text), kind, daily date, labels, mood and stickers, the last
two in the lines Falcon Notes writes, so backups move between the two apps. Labels are written by
name, in ordinal order, since label IDs belong to one account: as a JSON array in Markdown front matter (`labels:`),
plain text (`Labels:`, only when there are any) and JSON. `manifest.json` (version 3) describes the export, lists every
note, lists any damaged files, and lists the labels the exported notes carry with their colours. An account with
end-to-end label names is exported by the browser, like one with end-to-end notes or files.

.NET's `ZipArchive` still performs some synchronous writes internally, which ASP.NET Core forbids on the response. The
archive is therefore produced on a background task into a bounded in-memory pipe (about 1 MB) that the request copies
to the client asynchronously. Memory use stays flat for any export size, and decrypted data never touches the disk.

The server cannot read end-to-end content, so it refuses to export an account that has any (HTTP 409); the web app
builds the same archive in the browser instead (`src/maple-web/src/export`, using fflate). It is a line-by-line port
of the server's naming and formatting, including .NET's JSON escaping, casing and whitespace rules, and it is checked
against the server: a C# test writes the server's archives for a tricky dataset (time zones across a New Year and a
daylight-saving change, slug collisions, Unicode, awkward file names) into `export-vectors.json`, and the web tests
reproduce all 12 format and layout combinations entry by entry. The archive is streamed to disk through the media
service worker (`/e2ee/export/{id}`, opened in a hidden iframe, since browsers do not pass `<a download>` requests to
service workers); without the worker it is assembled in memory.

## Restore

Restoring is done by the browser for every account, so end-to-end accounts work the same way
(`src/maple-web/src/import`). It reads Maple Notes exports in any format and layout, and single Markdown, text and JSON
files; a ZIP without a manifest is read as a folder of such files. A small ZIP reader reads the archive's central
directory, then one entry at a time from the chosen file, so a large export is never held in memory whole.

The browser first asks `POST /api/v1/notes/import/existing` which of the export's note IDs the account already has, and
skips those. For the rest it uploads each note's files like any upload, then sends the note to
`POST /api/v1/notes/import` with its original ID, dates, pinned and archived state, kind, daily date and labels, as
plain text or, for end-to-end accounts, encrypted in the browser for that ID. Before that, the browser matches the label
names the notes carry to the account's labels (ignoring case and surrounding spaces) and creates the missing ones in
the colour the manifest records, encrypting their names for end-to-end accounts; a label it cannot create, for example
past the account's 100, is reported and the notes arrive without it. The server never reuses another account's ID and
never says whether one exists: a plain note gets a new ID, and an end-to-end note answers 409 and is encrypted again
for a new one. A daily date already taken in the account is dropped, so the note arrives as an ordinary one.

The web tests restore every archive in the shared export vectors and compare each note with the original, and a
browser test restores an export into fresh instances (one of them end-to-end) and exports them again, getting the same
archive.

## Link previews

`GET /api/v1/link-preview?url=` returns a page's title, description and site name. It is available only when the
server allows it (`MAPLE_LINK_PREVIEWS`) and the account turned it on. The server fetches the page itself, so the
browser never contacts other sites and the Content-Security-Policy stays closed. The fetch is guarded against
server-side request forgery (`Features/LinkPreviews/NetworkGuard.cs`):
- Only http(s) links on ports 80 and 443, without user names, are allowed. Names such as `localhost`, `*.local` and
  `*.internal`, and private address literals, are refused before anything is sent.
- The HTTP client's `ConnectCallback` resolves the name and connects to a public address only: not loopback,
  private, link-local (including cloud metadata), carrier-grade NAT, reserved, multicast, IPv6 local or documentation
  ranges, nor IPv4 addresses embedded in IPv6. The check runs on the address actually used, so DNS rebinding cannot
  get around it.
- Redirects are followed by hand, at most three, each checked again.
- A fetch reads at most 512 KB of HTML within 5 seconds, sends no cookies and uses no proxy.
- Results, including "no preview", are cached in memory, and each user may ask for 60 previews a minute.

The HTML is read with a few regular expressions (Open Graph tags, then `<title>` and the description), never
executed, and the text is shown as plain text.

## Branding

Administrators can rename the app and replace its icon; both are instance settings and come with the sign-in status
(`branding`), so the sign-in page shows them. The name is plain text, at most 40 characters on one line, and the web
app only ever renders it as text. The icon is fitted into 256 × 256 pixels in the browser, and the server accepts it
only as a PNG, JPEG or WebP image of at most 256 KB, recognised by its first bytes (so never SVG or anything that
could run). It lives in the database, is served at `GET /api/v1/branding/icon` with the attachments' sandboxing
Content-Security-Policy, and is linked with a version taken from its hash, so browsers can cache it for good. The
server's version comes with the status only for signed-in users.

The web app manifest (`GET /manifest.webmanifest`, which lets browsers install the app) is built from the same
settings: the app's name, and the custom icon when it is at least 144 pixels on its shorter side (the server reads the
size from the image's header). Otherwise it lists the app's own icons: PNGs at 192 and 512 pixels and a maskable one
for Android, rendered from `favicon.svg` and kept in `public/icons`. On iPhone, the home-screen icon and title come from
`apple-touch-icon` and `apple-mobile-web-app-title` in the page, which the web app points at the custom icon and name.
Installing needs no service worker; the service worker that every account registers is for offline reading (below).

## Offline reading

Every account's browser registers the service worker (`/sw.js`, `src/maple-web/src/sw/offline.ts`), which keeps two
things in the browser's Cache Storage for when the server cannot be reached:

- **The app.** When a new worker installs it saves the page and every file of the build (scripts, styles, icons, the
  web app manifest). `vite.sw.config.ts` lists them into the worker at build time; their names carry content hashes,
  so each release that changes them is a new worker, which saves the new files and deletes the old ones. Saving is all
  or nothing: if any file cannot be fetched (each is tried twice; the page must be HTML and not redirected), the
  install fails and deletes its partial copy, so the browser keeps the installed worker and its complete copy and
  tries the update again on a later visit. Any page of the app opens from the saved page when the server does not
  answer.
- **What starting the app needs.** The sign-in status, the encryption status (`GET /api/v1/account/encryption`), and
  for end-to-end accounts the password settings and the wrapped key, exactly as the server sent them. The notes are not
  kept here: the page keeps every note in IndexedDB (below, [Keeping every note on the device](#keeping-every-note-on-the-device)),
  and offline reads come only from that copy. Workers before #245 also kept the note lists, notes, tags and labels last
  read; a new worker deletes those when it activates (`dropSavedNoteReads`), keeping the entries above, so a device
  that updates keeps opening and unlocking offline. Files, the session's secret, link previews and administration were
  never kept.

These reads still go to the server first; the saved copy answers when the request fails, marked with
`X-Maple-Offline: 1`, and the app then shows a notice that it is offline. The worker never answers writes; how the app
keeps them is below.

A network that neither answers nor fails (an always-on VPN or private DNS with no way out, Wi-Fi without internet)
would otherwise keep every request waiting, and the installed app on its launch screen. So a request that has a saved
copy (a page, the app's other unfingerprinted files, the status, the encryption settings, the password settings) waits at most
`NETWORK_WAIT_MS` (3.5 s); then the worker cancels it, freeing its connection, and answers from the copy. After such a
timeout the server counts as unreachable for `UNREACHABLE_MS` (15 s): requests with a saved copy are answered from it
at once rather than each waiting in turn, which keeps a cold start to one wait; the next request after that tries the
server again. A request with no saved copy keeps waiting for the network as before. The session's secret
(`GET /api/v1/auth/session-key`) is never kept but fails after the same wait (and the page gives up after 5 s on its
own), so an end-to-end account reaches the unlock screen. The page itself shows "cannot reach its server" with Try
again when its start (the status, the key check) takes longer than 8 s, instead of a spinner.

A proxy can answer for a server it cannot reach: 502, 503, 504, Cloudflare's 520-530 (530 when the tunnel is down), or
a redirect away from the app (Cloudflare Access's sign-in page; navigations see any redirect as opaque, and the server
never redirects a page). When a saved copy exists those answers count as unreachable and the copy answers; without
one they are passed on. They are never saved, and a real 401 still deletes the saved reads (the page does that itself
for a 401 on a note, tag or label read, `forgetWorkerReads` in `lib/offline.ts`, since those reads no longer pass
through the worker; reads made while signed out, such as the sign-in page's, do not). Because an expired Access
session then looks like being offline, the offline notice offers **Sign in again** whenever the device itself is
online: it opens the current page with `?maple-online=1`, a navigation the worker leaves to the network, so the proxy's
sign-in page shows; the page removes the flag from its address once it opens.

The worker decides what to keep from the sign-in status it passes on. It keeps copies only when the status shows a
signed-in account whose session was started with "keep me signed in" (`sessionPersistent`), and records that account,
its username and its encryption mode. A status without them, another account, another mode, a 401 on a read, or a
sign-out request (`POST /api/v1/auth/logout`, `/sign-out-everywhere`, `DELETE /api/v1/account`, deleted before the
request is even sent) deletes every copy; a read that was on its way when that happened is not saved. A session that
ends with the browser therefore leaves nothing behind, and a change of mode never leaves plain copies of notes that are
now end-to-end encrypted. Requests made before the worker first controlled the page went past it, so the page fetches
the status and its lists again when that happens.

End-to-end accounts open offline on the unlock screen, because the session's secret that opens the saved key
([e2ee-spec.md §7](e2ee-spec.md#7-keeping-the-key-in-the-browser)) is never kept. The password unlocks them there with
the account's Argon2id parameters (from `POST /api/v1/auth/prelogin`, kept for the recorded username only) and the
wrapped key (`GET /api/v1/account/e2ee`), which the app fetches once per visit so that they are saved. Offline, a POST
cannot get an antiforgery token, so the app sends it without one and the worker answers it from the saved copy.

## Keeping every note on the device

The service worker keeps no notes (since #245). A device whose session was started with "keep me signed in" keeps a
copy of **every** active note (every kind: notes, todo lists, quick notes, habits, budgets; never the archive, the
trash or any file), so that after a sudden loss of connection every note is there, not only those opened lately. The
page keeps it (`src/maple-web/src/lib/noteCopy.ts`) in its own IndexedDB database, `maple-notes-copy`: each note
exactly as `NoteResponse` came from the server, with its version, plus the label list and a status (owner, when it was
last complete, count and approximate size). End-to-end notes therefore stay ciphertext on the device; they are opened
only in memory, after unlocking, when a read needs them (an in-memory map keyed by note ID and version spares a second
decryption, and is dropped with the copy).

**Keeping it up to date.** `GET /api/v1/notes/versions` lists the ID and version of every active note, newest first,
in one query. The version joins the note's `Revision` (bumped by every change to the note row: text, mood, pin,
archive, trash, kind, daily day) with a short hash of its label and file IDs, which change without touching the row.
The page compares it with its copy, deletes the notes no longer listed and fetches the ones that are new or changed
with `POST /api/v1/notes/batch` (up to 100 IDs; the account's notes in any state, newest first). A refresh where
nothing changed is therefore one small request plus the label list. Refreshes run while the app shows the account's
notes (`lib/noteCopySync.ts`): when it starts, when the browser comes back online, when the app is shown again, two
seconds after any change the app itself saved (a burst of edits costs one refresh), and every five minutes while it is
shown. Automatic refreshes are throttled to one a minute and only one runs at a time; **Update now** in Settings forces
one. The versions list is never kept by the service worker, and the copy's requests give up after 30 s; a failed
refresh keeps the copy as it was and tries again next time. For an end-to-end account the copy never stores a note
that comes as plain text: while the account's notes are being converted to end-to-end encryption, the ones not
converted yet are left out and the copy is not complete (so it answers nothing) until the conversion, whose writes each
ask for a refresh, has reached them all.

**Answering reads.** `lib/offlineReads.ts` wraps the reads the copy can answer: note lists (every state but archived
and trash, with kinds, tags including nested ones, labels, days, cursors and searches), a note by ID, the daily note of
a day, the calendar, and the tag and label counts. The server is asked first, as always. Once a device holds a
complete copy, such a read waits at most 4 s (a search 10 s, since the server scans notes for it) and then the copy
answers, as it does when the request fails or a proxy answers for the server (502-504, 520-530). After a failure, and
for 15 s after the worker answered any request from its saved copies (a new page learns that from its first requests,
such as the sign-in status), reads go straight to the copy until the browser reports it is online again, so an offline start does not wait
on each list. `lib/copyQuery.ts` answers
the way the server does: newest first and then by ID, the same filters (labels set to hide notes stay out of Home and
Quick notes while labels are on) and cursors in the server's own format (`base64url("{ticks}.{id:N}")`), so a list
that began online continues offline and the other way round. The answers then go through the same merge with the
outbox as the server's, so changes not sent yet show in them. The page shows the offline notice while the copy
answers. Reads it cannot answer (the archive, the trash, an archived note) need the server: since #245 the worker no
longer keeps recently read lists, so they fail offline, and so does every read on a device whose copy is switched off
or not complete yet.

**Showing the copy first.** The page does not wait for those reads either: with a complete copy, each query that the
copy can answer (`lib/copyFirst.ts`, used by `lib/queries.ts`, `lib/daily.ts`, the calendar and Home's writing stats)
starts the read above and, at the same time, asks the copy alone (`api.fromCopy`, the same readers and the same outbox
merge, through `answerFromCopy` in `lib/offlineReads.ts`). When the copy answers first and the query has nothing to show
yet, its answer goes into the query cache, marked as old, while the read goes on; the server's answer then replaces it
like any refresh (stale while revalidate). So a start shows the notes as soon as IndexedDB has read them, not after the
first round trip. The copy's early answer does not count as offline: it shows no offline notice; only the read
itself, when it fails or runs out of time, does that as before. The early answer is never applied after the server's,
nor over anything already shown (a refresh keeps the shown answer until the server's comes, without reading the copy),
with one exception: for `KEPT_FRESH_MS` (2 s) after a change was kept on this device (`noteKeptChange`), a refresh also
shows the copy's answer at once (never over a list showing more than its first page), so a new note or an edit shows in
the lists even while the server takes its time. An infinite list puts in only the copy's first page and asks for its next page only
once the server's first page is in (`NoteList` waits while the list is still fetching, and never cancels that fetch), so
the next page always continues from the cursor of the page that is shown. Devices without a complete copy, and reads the
copy cannot answer, get no early answer and wait for the server as before.

**Who keeps it.** The same rules as offline reading: only for a session started with "keep me signed in", for one
account in one encryption mode, and only while this device's switch (Settings → Notes & files → Offline, stored in
`localStorage` as `maple-keep-all-notes`, on unless turned off) is on. Turning the switch off, a status without that
session or with another account or mode, a 401 on a read, signing out, signing out everywhere, deleting the account
(before the request is sent, like the worker's copies) and deleting all content delete the database; the service
worker deletes it as well whenever it deletes its saved reads. A refresh that was under way writes nothing more: each
write checks, inside its transaction, that the copy still belongs to the account it started for.

**Storage.** The first download asks the browser to keep the site's data under storage pressure
(`navigator.storage.persist()`; Safari otherwise clears a site's storage after weeks without use). Settings says when
the browser declined. A write refused for lack of room (`QuotaExceededError`) keeps what was saved and shows a message
in Settings; the copy answers reads only once it has been complete, so a device that never had room for it reads only
from the server. Its size is shown from the length of the stored JSON, an approximation of what the browser
uses.

## Saving: every change kept on the device first

Since #245 saving is local-first on a device that keeps notes (a session started with "keep me signed in"): every save
is written to the page's IndexedDB outbox (`maple-notes-outbox`, `src/maple-web/src/lib/outbox.ts`) at once and the save
succeeds; the screen never waits for the network. This covers Home and daily notes, todo lists (new lists, ticked,
added and reordered items), quick notes, habits and habit marks, budgets, edits (all through `createNote`/`updateNote`
in `lib/api.ts`, `saveOrKeep` in `lib/api/saving.ts`), and pinning, unpinning, archiving, unarchiving, moving to the
trash and restoring (`patchNote` with the note as shown, see "Switches" below). The note shows **Not saved yet** until
the server has it. Every read, from the server or from the copy of every note, merges the outbox in
(`withPendingChanges`, and `pendingNote` for a note by ID, so a note written here opens before the server has it); the
copy of every note itself stays a mirror of what the server holds and refreshes after each confirmed send.

- **Sending.** `saveOrKeep` asks the sender to run at once (`syncNow`), so online a change normally reaches the server
  within a second. One round runs at a time; a save made during a round makes that round go once more at its end, unless
  the server could not be reached. Rounds also start when the app opens, when the browser reports it is online, when the
  app is shown or focused again, and every 30 s while anything waits (`lib/outboxSync.ts`).
- **Text is checked first.** A note longer than the server's limit (100,000 characters) is refused before it is kept,
  so the person still has it in front of them.
- **Changes only the server can make** (kinds, labels, deleting for good, a reminder) still go to the server; for a note
  with a change waiting here they first wait, at most `SETTLE_WAIT_MS` (5 s), for the outbox to send it (`settle`), so
  the server has the note.
- **After a save** the editors refresh the lists (`useInvalidateNotes`, `lib/queries.ts`) and wait at most
  `KEPT_REFRESH_WAIT_MS` (300 ms) right after a kept change (else `REFRESH_WAIT_MS`, 2 s); the lists show the change
  from the copy at once (above). Reads under the lists' query key that the device has no copy of (the reminders) wait
  at most `COPY_WAIT_MS`, fail at once while the server is known to be unreachable and are not retried then.
- **A session that keeps nothing on the device** saves to the server as before, failing with "Cannot reach the server"
  after `WRITE_GIVE_UP_MS` (30 s) at most; it has no outbox and no copy.

A send that timed out may still have reached the server, so neither kind of change can be applied twice: the entry
records that text as `unsure` (kept like the text, encrypted for end-to-end accounts). Each note has at most one
waiting change:

- **A new note** gets its ID in the browser (a UUID version 7) and keeps it (`POST /api/v1/notes` also takes an
  optional `id` and answers a note the account already has with that note, 200 instead of 201; a session that keeps
  nothing here uses it). The outbox sends it through `POST /api/v1/notes/import`, which keeps the
  ID and the time it was written and does nothing for a note the account already has, so a send whose answer was lost
  does not add it twice. When the server already has it with the `unsure` text and the note was edited here since, the
  newer text follows as an edit of the server's version. A daily note keeps its day unless another device started that
  day's note meanwhile, and then becomes an ordinary note.
- **New text for an existing note** is sent with `PUT /api/v1/notes/{id}`. Text whose edits were all made while the
  server was not known to be unreachable (no offline notice, no failure within `UNREACHABLE_MS`; `madeOnline` on the
  entry) is sent without a version, so the last save wins, as saving online always did (owner decision). Text with any
  edit made offline records the note's `updatedAtUtc` as the page last saw it (or, when this device's own earlier send
  was confirmed after the page last read the note, the version that send got back) and is sent with that value as
  `expectedUpdatedAtUtc`. The server refuses it with 409 when the note has been edited since. The app then fetches the note: if it already has this text (our own earlier send whose answer was
  lost), nothing more is done; if it has the `unsure` text (our own earlier send, edited again here since), the new text
  is sent again as an edit of that version; otherwise the text is saved as a separate new note, so neither version is
  lost, and the app says so. A note deleted meanwhile (404) gets the same treatment.

Further edits of a waiting note replace its text, and while a note has a change waiting every save of it goes to the
outbox, so changes reach the server in the order they were made. A change sent while a newer edit arrived stays as an
edit of the version the server just returned.

**Switches** (pinning, archiving, the trash) are kept in the same entry as the note's waiting text, as `switches`
(the value chosen here for each), `switchBase` (what each was before it was first changed here) and `trashedAtUtc`. A
note with no waiting text gets an entry of type `switch`, whose text is kept only to show the note and never sent. They
are sent after the entry's text, with `PATCH /api/v1/notes/{id}`, which sets absolute values and does not change the
note's `updatedAtUtc`, so sending it twice does no harm and a waiting text edit still matches its
`expectedUpdatedAtUtc`. The conflict rule is: **the most recent change wins**, with no copy made; a switch set back to
its `switchBase` is dropped and nothing is sent for it. Like text, a note has one entry, so a later switch of a note joins its entry and goes out
at that entry's place in the queue; PATCH sets each note's switches as a whole, so the end state is the same. A 404 drops the switch silently, other refusals drop it with
the server's message, and unreachable statuses, server errors, 401 and 403 leave it for the next round. The lists
show the change at once: the mutation (`usePatchNote`) moves the note out of the loaded lists it no longer belongs
in, including the archive and the trash, which are not read offline, and `withPendingChanges` places it in the lists
it now belongs in, looking it up in the copy of every note. Restoring from the archive or the trash offline therefore
works only while that list is still loaded.

The app sends waiting changes while it is open and the account's notes can be read (the shell is shown), as listed
above. Each request of a send waits at most `SEND_WAIT_MS` (20 s); one that gets no answer marks the server unreachable
for reads too. A failure to reach the server, a server error, a full account (said once, in a message) or a session
that must sign in again stops the round and leaves the changes for the next one; any other refusal drops that change
and shows the server's message. The note lists show waiting changes on the notes they belong to, and new notes at
the top of the first page of the lists they belong in, marked "Not saved yet".

The outbox follows offline reading's rules. Changes are kept only when the session was started with "keep me signed
in", and only for the signed-in account: another account signing in on the device deletes them. Signing out (after
asking, while changes wait), signing out everywhere, deleting the account and deleting all its content delete them.
For an account whose browser holds the end-to-end key the text is kept encrypted for the note, with the note
envelope ([e2ee-spec.md §2](e2ee-spec.md#2-envelope-aes-256-gcm)), and decrypted only to be encrypted again for the request,
according to the account's mode at that moment.

## Storage usage

`GET /api/v1/account/storage` sums the signed-in account's stored note bytes (ciphertext for encrypted notes) and file
sizes, with counts, in two database queries. `GET /api/v1/admin/storage`, for administrators, measures the data volume
itself: the database and its write-ahead log, the attachment and backup directories, and the free space the container
sees on the volume. It deliberately reports totals only; no endpoint gives one account's usage to anyone else.

Administrators can set a storage limit for every account (`StorageQuotaMb` in `InstanceSettings`, absent for none).
It counts exactly what `GET /api/v1/account/storage` counts, and `Features/Storage/StorageQuota.cs` enforces it on
everything that adds data: an upload streams under `min(MAPLE_MAX_UPLOAD_MB, room left)`, and creating, restoring or
lengthening a note claims its extra bytes, less any files the same edit removes. A change that does not fit gets HTTP
507. Each account's checks and the saves they guard run one at a time (a lock per account), so two uploads at once
cannot both take the last of the room. Conversions between encryption modes never check the limit: they make files a
little larger, and an account must always be able to change its protection. Lowering the limit deletes nothing; the
account just cannot grow until it is back under it.

`DELETE /api/v1/account/content`, with proof of the password, deletes all of an account's notes, tags and files in one
transaction, then the files on disk, and keeps the user row: sign-in details, encryption keys and preferences stay, and
sessions carry on. `POST /api/v1/admin/storage/compact` runs SQLite's `VACUUM`, which rebuilds the database without
the pages deleted content freed (they are already overwritten, since `secure_delete` is on) and keeps its encryption,
then truncates the write-ahead log, so the space goes back to the volume. One compaction runs at a time.

## Scheduled backup to a folder

`Features/Backup` copies the whole instance to a folder: `MAPLE_BACKUP_DIR` (`MapleOptions.BackupDirectory`,
absolute and outside the data directory). In Docker that folder is a volume, normally an SMB share mounted with the
`local` driver and `type: cifs`; the app has no SMB code and never sees the share's password. The folder is never
created: the container's root file system is read-only, so a missing path (or `EROFS`) means nothing is mounted and is
reported as **Backup folder not connected** (`BackupError.NotConnected`). `FolderBackupTarget` turns file-system
errors into plain-words codes (`AccessDenied`, `NoSpace`), and the status endpoint waits at most 5 seconds for the
folder, since a share whose server is gone can block file calls.

A run (`BackupRunner`) takes the `BackupRunGate` (attachment deletions are deferred and compaction waits), writes a
snapshot of the database with SQLite's online backup API to `backups/run/<id>.tmp`, then streams one PAX tar to the
folder as `….tar.partial`: `maple.db`, the attachment files, `keys/key-*.xml` and `MANIFEST.json` (format, app
version, key fingerprint, size and SHA-256 of every entry). The whole archive's SHA-256 is computed while writing,
written beside it as `….tar.sha256`, and after the rename the archive is read back and compared. Retention
(`GfsRetention`) keeps 7 daily, 4 weekly and 12 monthly copies, judging days in the schedule's zone, and deletes only
archives whose name carries this instance's tag and that the run history lists as written by it; an archive that went
missing is reported in the audit log. A failed delete is a warning on an otherwise good run.

State lives in `InstanceSettings` as JSON (no table): the schedule (`Backup`: time, IANA zone, read-back check, when it
was turned on), the instance tag, the last 30 runs, the archives written and the alert state. `BackupService.Problem`
says backups are failing after two failed runs in a row or 36 hours without a good copy (counted from turning it on);
the status reply carries it to administrators as `backupProblem` (the banner), and `BackupAlerts` pushes to every
administrator's devices at most once a day while it lasts and once when it clears. The API is
`/api/v1/admin/backup` (GET status; PUT schedule and DELETE, both needing a recent confirmation; POST `check`,
rate-limited to 10 a minute; POST `run` and `stop`).

## Background services

| Service | When | What |
|---|---|---|
| `StartupInitializer` | Before anything else starts | Validates settings and the master key, creates the data layout, backs up and migrates the database. Problems stop startup with a one-line message. |
| `EncryptionMigrationService` | Startup, on a mode change, every 5 minutes | Converts content between `None` and `Server` to match each account's mode. The browser converts to and from end-to-end encryption. |
| `AuditLogCleanupService` | Startup, then hourly | Deletes audit entries older than 180 days (only the run at the start of the log, so the chain has no holes) and moves the chain's anchor to the last one deleted. |
| `AttachmentCleanupService` | Startup, then hourly | Removes uploads never attached to a note (after 24 h), orphan files (after 1 h) and interrupted writes. |
| `TrashCleanupService` | Startup, then hourly | Deletes notes and files that have been in the trash for longer than their owner's `trashDays` preference (30 by default; 0 keeps them). Preferences are a JSON column, so it reads the retention of each account that has something in the trash, then deletes per account in batches. |
| `BackupSchedulerService` | 2 minutes after startup, then every minute | Starts the nightly backup to `MAPLE_BACKUP_DIR` at its stored local time (once a day, one catch-up after downtime) and sends the failure and recovery notifications (see [Scheduled backup to a folder](#scheduled-backup-to-a-folder)). |
| `ReminderSenderService` | Startup, then every 30 seconds | Sends reminders that are due as Web Push notifications to every device of the account and moves each on: a repeating one to its next local time, a one-off one is removed. Reminders on archived or trashed notes, or more than 12 hours late, are not sent. |

## HTTP hardening

- Every response sets `Content-Security-Policy` (scripts and workers from the app's own origin only, no inline
  script, no `eval`, no framing; `'wasm-unsafe-eval'` lets the Argon2id worker compile WebAssembly),
  `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy: no-referrer`, `Permissions-Policy` and
  `Cross-Origin-Opener/Resource-Policy`.
- API responses carry `Cache-Control: no-store` unless they set their own, so decrypted notes are not kept in the
  browser's disk cache. Offline reading keeps some of them deliberately, in the service worker's cache, under the
  rules above. Decrypted attachments are `no-store` too. End-to-end attachments, which download as
  ciphertext, are the exception: they are cached as immutable under URLs that change with the stored bytes
  (`?v={Revision}`).
- HSTS is sent on HTTPS requests outside Development.
- Request bodies are limited to 2 MB except uploads.
- `X-Forwarded-*` headers are honoured only from `MAPLE_TRUSTED_PROXIES`.
- `/healthz` verifies that the database can actually be decrypted, not just opened.

## Build manifest

`npm run build` ends with `scripts/build-manifest.mjs`, which writes `dist/build-manifest.json`: the version and the
SHA-256 hash of every file the build wrote (including `index.html` and `sw.js`, not the manifest itself), sorted and
without dates, so a commit always yields the same manifest. The server serves it like any other file of the app,
revalidated on every request. The service worker builds its list of files before the manifest exists, so it never
caches it.

CI builds the web app twice and fails if the manifests differ. On release tags, the `web-manifest` job copies
`/app/wwwroot` out of the published image, hashes the files again and checks them against the copy inside, signs the
manifest with `cosign sign-blob` (keyless, the same identity as the image) and attaches it and its bundle to the
GitHub release, creating the release when it does not exist.

`scripts/verify-instance.py` (standard library only, tested in CI by `scripts/test_verify_instance.py` against the real
build) fetches every file in a release manifest from an instance and compares the hashes, and reports files the
instance's own manifest lists that the release does not. In the app, `lib/verifyApp.ts` (Settings → About) does the
same against the instance's manifest, fetching the files as the page did, so the long-cached assets come from the
browser's cache or the service worker, and adds the same-origin scripts and styles the page loaded that the manifest
does not list.

## Testing

- **Server:** over 450 xUnit test methods (about 650 test cases).
  - Crypto primitives, including tampering, truncation, reordering, wrong keys and every chunk boundary.
  - The storage layer and startup, including the upgrade of a 1.0 database.
  - API behaviour through `WebApplicationFactory`: authentication (key-derived sign-in, legacy upgrade, unknown
    users), isolation between users, notes, attachments, encryption migration with crash simulation, and export across
    every format and layout; preferences, kinds (including habits), daily notes (including two devices at once),
    restoring, storage limits (including two uploads at once), deleting all of an account's content, compacting
    the database (which must stay encrypted), the trash (lists, restoring, emptying, deleting after each account's retention, daily
    notes, exports) and labels (limits, filters, counts, privacy between accounts).
  - End-to-end encryption, with a C# implementation of the browser's side: key setup, unlock, recovery, notes, tags,
    label names and files as ciphertext, conversion in both directions (interrupted, concurrent edits, key cleanup),
    and a scan of the raw database for the plain text.
  - The real server binary run as a process, for command-line behaviour.
- **Shared vectors:** `test-vectors.json` (every end-to-end derivation and format) and `export-vectors.json` (the
  server's export archives) are written by the C# tests and checked by the web tests, so both implementations agree
  byte for byte.
- **Web:** nearly 600 Vitest and Testing Library tests: the crypto against the vectors, key storage, the API boundary,
  conversion, the service worker's range decryption and offline reading (what is kept, for whom, and when it is
  deleted), keeping every note on the device (downloading, refreshing only what changed, answering lists, the
  calendar and searches as the server would, deletion), writing offline (what is kept, how it shows, sending, conflicts, encryption on the device), the browser export against the server's archives, restoring
  those archives, Markdown safety and checkboxes ticked in notes, the composer with titles and tag suggestions, the
  caret at the end when editing, todo lists (also edited as Markdown, and reordered by drag or keyboard), quick and
  daily notes, double-tap to edit, printing a note, the note text size,
  habits and their chart, labels, the trash with Undo, the menu's order, loading media only near the screen, shrinking
  photos, preferences, storage limits, and the sectioned settings and recovery screens.
- **Releases:** additionally tested in a real browser (Playwright, Chromium) against the built container at desktop
  and 375 px widths, including end-to-end setup, unlock, recovery, video seeking, mode changes, export, the 1.2
  to 1.4 features, and export → restore round trips.

## Operations

- **Backups:** the nightly backup to `MAPLE_BACKUP_DIR` (above, and [Backups](backups.md)), or by hand:
  `docker exec maple-notes dotnet /app/MapleNotes.Server.dll backup` writes a consistent, encrypted copy of the
  database while the server runs; copy `backups/`, `attachments/` and `keys/` from the volume. Store the master key
  separately from these files.
- **Upgrades:** schema migrations run automatically at startup, after an automatic encrypted backup.
- **Published images:** the `container` job in `.github/workflows/ci.yml` builds for amd64 and arm64 on every pull
  request, and on pushes to `main` and tags also publishes to `ghcr.io/supunsarachitha/maplenotes` with an SBOM and a
  `mode=max` provenance attestation. A separate `sign` job, the only one allowed to request a GitHub OIDC token and
  never run for pull requests, signs the pushed index digest with cosign (keyless, recorded in Sigstore's
  transparency log). The `Dockerfile` pins each base image as `tag@sha256:digest`; `scripts/refresh-base-images.py`
  moves the digests to the tags' current images and `--check` reports stale ones, which the monthly maintenance
  routine runs.
- **Key rotation:** not implemented. The formats are versioned (key version bytes in every envelope and file header)
  so rotation can be added without migrating the format. Changing the password re-wraps an end-to-end data key but
  does not replace it.
