# Changelog

All notable changes to Maple Notes are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [1.35.1] - 2027-01-02

### Changed

- Docs and website: instant saving described on the website and README, the service worker's role in the architecture
  source layout brought up to date, and `THIRD-PARTY-NOTICES.md` regenerated for the shipped package versions.
- Routine maintenance: web app dependencies moved to their latest patch and minor releases (Vite 8.4.6, TypeScript 7.1.2,
  @vitejs/plugin-react 6.4, fflate 0.8.4, and others), and the Docker base images refreshed to their current digests.

## [1.35.0] - 2026-12-26

### Changed

- Saving is instant on a device where you stay signed in: every change (new notes, edits, ticked items, habit marks,
  budgets, pinning, archiving, the trash) is kept on the device at once and sent to the server in the background, in
  the order made, showing "Not saved yet" until the server has it (usually under a second online). The screen no longer
  waits up to 5 seconds for the server on a slow or hanging network. Edits made online still work as before (the last
  save wins); edits made offline still become a separate note when the note changed elsewhere. Sessions without "Keep
  me signed in" save straight to the server, as before.
- The service worker no longer keeps its own copy of recently read note lists; offline reading comes only from the
  copy of every note kept on the device. Updating deletes the old copies. Without that copy (switched off in Settings,
  or still downloading), and for the archive and the trash, notes now need a connection.

- Internal: large source files split into smaller modules; no change in behaviour.
- Internal: the web app's API types are generated from the server's OpenAPI description, which every Debug build
  writes to `docs/openapi.json`; CI fails when either is out of date. No change in behaviour, and instances still do
  not serve the description unless `MAPLE_API_DOCS` is on.
- Internal: each kind of note (notes, todo lists, quick notes, habits, budgets) is described in one registry on the
  server (`Domain/NoteKinds.cs`) and one in the web app (`lib/noteKinds.ts`), which the menu, trash, export, restore,
  counts, moods and reminders read; docs/architecture.md says where to add a new kind. No change in behaviour.

## [1.34.1] - 2026-12-26

### Changed

- The container now runs on Microsoft's `aspnet:10.0-resolute-chiseled-extra` image (Ubuntu 26.04, OpenSSL 3.5)
  instead of the Ubuntu 24.04 one (OpenSSL 3.0). It is the same kind of image: chiseled, non-root, with ICU and
  time-zone data. HTTPS connections the server opens itself (push delivery, link previews) can now use the hybrid
  post-quantum key exchange X25519MLKEM768 when the other side offers it. Nothing to do when upgrading.
- **Docs:** the threat model's section on a future quantum computer now says that a recorded sign-in of an end-to-end
  account holds the sign-in key (and lets the password be guessed offline), that ML-DSA passkeys exist, that a push
  message also needs the subscription's `auth` secret to open, and which Caddy and nginx versions use a post-quantum
  key exchange by default. Post-quantum passkeys are on the roadmap as an item of their own.

## [1.34.0] - 2026-12-21

### Added

- **Instant start:** a device that keeps every note (**Keep me signed in** with the Offline switch on) shows its copy
  at once (note lists, searches, a note, the daily note, the calendar, tags and labels) and quietly replaces it with
  the server's answer when that arrives, instead of showing a spinner until the server answers. Changes not saved yet
  still show, and the offline notice appears only when the server really cannot be reached. Other devices behave as
  before.

- **Pin, archive, move to the trash and restore offline.** On a device that keeps notes offline, these changes no
  longer need a connection: the lists change at once (a pinned note moves to the top, an archived or trashed note
  leaves Home, marked **Not saved yet**) and the change is saved once the server can be reached, in the order made.
  The most recent change wins, so no copy is made; a note with both new text and such a change waiting gets both.
  Labels, files, reading the archive or trash, and deleting for good still need a connection.

## [1.33.0] - 2026-12-21

### Added

- **Add the time when a note opens** (Settings → Writing, under Editing; off by default, saved with your account): on
  Home, a new note from the + button starts with the current time (such as 7:00 PM) and the cursor on the next line,
  and a note opened for editing gets a blank line and the time at its end. The time follows your device's language and
  the time zone chosen in Settings. If nothing is written, the time is left out, so just opening a note does not change
  it. Quick notes and Today's note are not stamped.

## [1.32.2] - 2026-12-05

### Changed

- Routine maintenance: web app dependencies moved to their latest patch and minor releases (Vite 8.4, Vitest 5.1.2,
  jsdom 31.0.1, TanStack Query 5.108, Radix dialog and dropdown menu, lucide-react 1.87, and others), xunit.v3 4.0.4 for
  the server tests, and the Docker base images refreshed to their current digests.

## [1.32.1] - 2026-12-04

### Fixed

- **Back up now** no longer says "Could not start the backup." when the backup has started: the app treated the
  server's empty "started" answer as an error, while the backup ran and its files reached the folder.

## [1.32.0] - 2026-12-03

### Added

- **Nightly backup of the whole server to a folder:** Settings → Administration → **Backup to a folder**. Docker
  mounts a folder into the container, usually a shared folder on a NAS (an SMB share as a `cifs` volume; commented
  lines are ready in the Portainer stack and `docker-compose.yml`), and `MAPLE_BACKUP_DIR` names it. Every night at
  the time you choose (03:00 in your time zone at first) Maple Notes writes one archive with the database, the files,
  the key ring and a SHA-256 list, reads it back to check it, and keeps 7 daily, 4 weekly and 12 monthly copies,
  deleting only files it wrote. The card shows whether the folder is connected and its free space, the last good copy
  and the next run, with **Check folder**, **Back up now** and **Stop**. After two failures in a row or 36 hours
  without a good copy, administrators see a banner and get a notification (at most daily, and once when it works
  again). The master key is never in a copy; restoring is by hand, as docs/backups.md describes. The share's address
  and password stay in the Docker or Portainer settings.

### Changed

- **Documentation:** the threat model now explains how Maple Notes stands against a future quantum computer: stored
  data, backups and end-to-end keys use only symmetric encryption, while HTTPS, passkeys, push notifications and release
  signatures use public-key cryptography. The roadmap has an item to move those parts as support arrives.

## [1.31.3] - 2026-12-03

### Changed

- **Community files:** a code of conduct, a contributing guide (bug reports and ideas as issues; outside pull requests
  are not accepted for now), a security policy with private reporting through GitHub, and issue forms for bugs and
  ideas.
- **Documentation:** the README is now short, with the details in docs/ pages: features, installing, reverse proxy
  and HTTPS, configuration, security, backups, upgrading and development. The app, the website, the release notes and
  the scripts now point to those pages instead of the README, and the website's links and content were brought up to
  date.

### Fixed

- **Sign-in page:** the quiet passkey request in the username suggestions no longer retries in a tight loop when it
  fails at once. It is skipped on IP-address hosts (where passkeys cannot work), retries only after a pause that grows
  each time, gives up after three failures, and stops as soon as the server answers "too many requests". The password
  form works as before.

## [1.31.2] - 2026-12-03

### Fixed

- **No more red bar at the bottom of phones:** the app gave the browser its accent colour as the theme colour, so
  Android painted its navigation bar (back, home, recents) in Maple red, also in the dark theme. The system bars now
  take the page background (light or dark, following the theme), as the website already did. An installed app picks
  up the new colour from its manifest the next time the browser refreshes it.

## [1.31.1] - 2026-12-03

### Fixed

- **Saving offline no longer spins for ever:** on a network that neither answers nor fails (airplane mode with a VPN or
  private DNS left on, Wi-Fi without internet), saving a new note, todo list, quick note or daily note, an edit, a
  ticked item or a habit mark kept loading. Saves now wait at most about 5 seconds and then keep the change on the
  device, marked Not saved yet; while the app already knows the server cannot be reached (the offline notice shows),
  they are kept at once. The editor no longer waits for ever on refreshing the lists afterwards (the reminders had no
  time limit), and todo lists show Not saved yet too. Cloudflare's 520-530 error pages now count as unreachable for
  saves too, as they do for reading. A save whose answer was lost is sent once only: the app sends new notes with their own ID, and
  `POST /api/v1/notes` now takes an optional `id` (UUID version 7) for every account and answers a note the account
  already has with that note (200) instead of creating it again (#208).

## [1.31.0] - 2026-12-02

### Added

- **Every note on the device for offline use:** on a device signed in with "Keep me signed in", the app downloads all
  active notes, todo lists, quick notes, habits and budgets in the background (text only; not the archive, the trash or
  files) and keeps them up to date, so offline every list, tag, label, day and note opens, not only those read
  recently, and searches look through all of them. End-to-end accounts keep the notes encrypted on the device and open
  them only in memory after unlocking. Settings → Notes & files → Offline shows when the copy was last updated, how many
  notes it holds and roughly how much space it takes, with **Update now**, and turns it off for the device (which
  deletes the copy). Signing out, another account, a change of encryption or an ended session delete it too. New API
  endpoints `GET /api/v1/notes/versions` and `POST /api/v1/notes/batch` keep each refresh to one small request when
  nothing changed (#205).

## [1.30.0] - 2026-12-02

### Added

- **Zoom in the image viewer:** pinch a picture, or double-tap the part you want to see (up to 4x), and drag to look
  around. Double-tap again to go back to normal size; swiping to the next picture works at normal size, and each
  picture opens unzoomed (#197).
- **Search settings:** a search box at the top of the Settings list finds a single setting by its name or a related
  word (dark, 2FA, passkey, export, currency, week start…), as well as whole sections. Choosing a result opens the
  section, scrolls to the setting and highlights it for a moment. Only the sections your account sees are searched
  (#199).

### Fixed

- **The app opens offline on a network that hangs.** On a phone with a VPN or private DNS app left on in airplane mode,
  or Wi-Fi without internet, the installed app stayed on its launch screen (end-to-end accounts on the logo and a
  spinner), because the offline copy was used only when a request failed. Requests now wait at most 3.5 s before the
  saved copy answers, later ones in the same start do not wait again, end-to-end accounts reach the unlock screen (and
  the password unlocks there, also behind a proxy's error page), and a start that still gets no answer says the server
  cannot be reached, with Try again, after 8 s. A proxy's error page (502-504, Cloudflare 520-530) or a redirect to its
  sign-in page (Cloudflare Access) also opens the saved copy; the offline note then offers **Sign in again** to renew an
  expired Access session (#201).

## [1.29.0] - 2026-11-23

### Changed

- **Quick notes** has the same round + button as Home (bottom right, or N) instead of the one-line box at the top. It
  opens the editor full screen, and closing it keeps the draft, shown by a dot on the button (#194).

## [1.28.1] - 2026-11-22

### Fixed

- Note cards show your line breaks: each line you type with Enter stays on its own line instead of joining the next
  one (#191).

## [1.28.0] - 2026-11-21

### Added

- More tools in the editor's toolbar: strikethrough, numbered list, three heading sizes (in place of one Heading
  button), a divider line, a starter table, and Undo/Redo buttons. On phones the toolbar wraps onto two lines (#186).

## [1.27.0] - 2026-11-21

### Changed

- The top bar shows today's date instead of the **Online**/**Offline** badge, which could say Online while the server
  could not be reached. The date moved there from the top of Home and Habits. The note under the bar still says when
  you are reading saved copies (#183).

## [1.26.2] - 2026-11-21

### Fixed

- Notes written offline within the same millisecond are now always sent in the order they were written (#178).

## [1.26.1] - 2026-11-21

### Fixed

- On phones, the full-screen editor no longer hides its bottom row (word count, Cancel, **Post**/Save) behind the
  on-screen keyboard: the editor now shrinks to the part of the screen above the keyboard, and the text box gets
  smaller to make room (#175).

## [1.26.0] - 2026-11-21

### Added

- Default labels for new notes: in Settings → Labels, under **Add labels to new notes**, tap the labels that every note
  written with Home's + button should start with. The editor shows them as chips under the text; tap one to take it
  off that note before posting. The choice is saved with your account, so it applies on every device, and a note
  written offline keeps its labels until it is sent.

## [1.25.0] - 2026-11-21

### Changed

- Home's writing stats (day streak, this week, 30 days) are thin one-line tiles now: icon, number and label side by
  side, 32 px tall instead of 50 to 62 px. Below 360 px wide the icons are left out so the labels still fit.
- Home has no New note box any more. A round + button at the bottom right (in thumb reach on phones) opens the editor
  full screen; N does the same. Closing it with × or Esc keeps the draft, and a dot on the button shows one is waiting.

## [1.24.3] - 2026-11-21

### Fixed

- Adding a passkey could fail with only "One or more validation errors occurred.". The app now shows the server's own
  reason (for example "This passkey has already been added." or "The passkey request has expired. Try again."), and
  the same goes for every other form that shows server errors
  ([#166](https://github.com/supunsarachitha/MapleNotes/issues/166)).
- Signing in with a passkey that cannot unlock end-to-end notes left you on the unlock screen with no explanation. The
  unlock screen now says why: the passkey manager does not support PRF (Bitwarden's extension, for example), the
  passkey is not set up to unlock, or its stored key did not open ([#166](https://github.com/supunsarachitha/MapleNotes/issues/166)).
- Adding a passkey whose device or password manager has no PRF support now says that it signs you in only and cannot
  unlock end-to-end notes ([#166](https://github.com/supunsarachitha/MapleNotes/issues/166)).
- A refused passkey sign-in is recorded in the audit log with the exact reason (not registered here, request expired,
  signature not valid, use counter did not go up) instead of one catch-all line
  ([#166](https://github.com/supunsarachitha/MapleNotes/issues/166)).

## [1.24.2] - 2026-11-21

### Fixed

- The installed app could open to nothing but its splash screen without a connection after an update. When a request
  failed while the new version was saving its offline copy (the connection dropped or was switched off during the
  update, or a proxy refused one of the requests), the file was left out, and the incomplete copy still replaced the
  complete one. Saving is now all or nothing, with each file tried twice: if anything is missing, the update waits for
  a later visit and the app keeps opening offline from the version already saved
  ([#163](https://github.com/supunsarachitha/MapleNotes/issues/163)).

## [1.24.1] - 2026-11-20

### Security

- An authenticator code or a recovery code could sign in (or confirm a step-up) several times when the same code was
  sent by parallel requests at the same moment. The code is now used up by one conditional write in the database, and
  the requests that lose the race are refused like a wrong code, so each code works once
  ([#158](https://github.com/supunsarachitha/MapleNotes/issues/158)).
- Registering a push endpoint that another account already used moved that account's device to the caller. It now
  moves only when the request has the same browser keys (one browser used by two accounts in turn); otherwise the other
  account keeps its device and the request gets 409
  ([#158](https://github.com/supunsarachitha/MapleNotes/issues/158)).

### Changed

- Long note lists re-render faster: a note's Markdown is parsed again only when its text changes, not every time the
  list updates (next page, refetch, a save elsewhere). Saving a note also no longer scans every note once per tag to
  find unused tags ([#160](https://github.com/supunsarachitha/MapleNotes/issues/160)).
- The app loads less code before the first screen (about 800 KB instead of 1,040 KB, 255 KB instead of 316 KB
  compressed): Settings, Budgets, Habits and Help load the first time they open, with a spinner meanwhile. The offline
  copy of the app still saves them, so they open without a connection as before
  ([#160](https://github.com/supunsarachitha/MapleNotes/issues/160)).

### Fixed

- On a 320-pixel-wide phone the Habits page could scroll sideways: the chart's table for screen readers was wider than
  the screen although it is hidden ([#160](https://github.com/supunsarachitha/MapleNotes/issues/160)).

## [1.24.0] - 2026-11-17

### Added

- Budgets: each category can have its share of the budget. The Categories tab has an **Edit shares** sheet with one row
  per category (add, rename, remove), **Split evenly**, and a live check of the total against the budget ("Not
  assigned yet", "too much", "All assigned"); saving is never blocked. Renaming a category renames it on every spent
  and expected cost; removing one only drops its share. Step 2 of a new project has **Use these as categories** (on by
  default), which turns the listed costs into categories with their amounts as shares, merging costs with the same
  name. Projects without shares work as before
  ([#153](https://github.com/supunsarachitha/MapleNotes/issues/153)).
- Budgets: an expected cost can be paid in parts. **Pay part** (next to **Paid**, and in the cost's sheet) opens the
  payment sheet with an empty amount and saves a spent line linked to the cost. The cost shows "Rs 300 of Rs 1,000
  paid · Rs 700 left" with a small bar (or how much over it went, in red), and its sheet lists the payments. The
  forecast, the runs-out date, category forecasts, past-due costs, the chart and the allowance for surprises count only
  what is left of each cost. **Paid** on a partly paid cost fills in what is left and closes it; **Done** closes it
  without paying the rest. Payments show "towards" their cost under Spent; deleting one puts it back into what is
  left, and deleting the cost keeps its payments as ordinary spent lines. The link is stored as indented `id:` and
  `towards:` lines in the project's note, so older projects work as before
  ([#155](https://github.com/supunsarachitha/MapleNotes/issues/155)).

## [1.23.0] - 2026-11-17

### Added

- Budgets: an optional Budgets tab (turned on with its eye in Settings → Side menu) for projects with a budget. Each
  project lists what was spent and what is still expected, with details and a receipt or quote photo per cost, and
  leads with the forecast final cost: from the plan (with a per-project allowance for surprises) while costs are
  expected, or from the spending pace otherwise. It shows a chart, says when the money runs out and what to trim, and
  every form is a bottom sheet that shows its effect on the forecast before saving. Settings → Budgets holds the
  account's one currency and the allowance new projects start with. Projects are notes of the new kind `Budget`, so
  they are encrypted, exported (under `budgets/`), restored and trashed like other notes; three new preferences
  (`budgets`, `budgetCurrency`, `budgetSurprisePercent`) need no migration
  ([#150](https://github.com/supunsarachitha/MapleNotes/issues/150)).

## [1.22.0] - 2026-11-13

### Security

- The Nginx Proxy Manager stack (`deploy/portainer-stack-npm.yml`) no longer publishes port 8088 or trusts forwarded
  headers from all of `172.16.0.0/12`, so a client that reached the port directly could pick its own address for the
  rate limits. Maple Notes now joins NPM's Docker network and trusts only that network's subnet. Redeploying it needs
  two new stack variables, `NPM_NETWORK` and `MAPLE_TRUSTED_PROXIES`, and the Proxy Host must forward to
  `maple-notes`, port 8080 ([#126](https://github.com/supunsarachitha/MapleNotes/issues/126)).
- The HTTPS-by-IP stack (`deploy/portainer-stack-https.yml`) no longer uses Caddy's on-demand TLS, which made a
  certificate for any name pointed at the server. Caddy now serves the one address set in the new `MAPLE_HOSTNAME`
  stack variable ([#126](https://github.com/supunsarachitha/MapleNotes/issues/126)).
- Published images are signed with cosign (keyless, through GitHub's OIDC token and Sigstore's transparency log) and
  carry an SBOM and a full build provenance attestation; the README shows how to check them with `cosign verify`. The
  `Dockerfile` pins its base images by digest, and `scripts/refresh-base-images.py` refreshes those digests
  ([#127](https://github.com/supunsarachitha/MapleNotes/issues/127)).
- Unknown usernames now lock after five failed sign-ins like real accounts, so the lockout no longer reveals which
  usernames exist. Wrong passwords given to confirm an action (changing the password or the encryption mode, deleting
  the account or its content, two-factor sign-in, passkeys, the recovery key) now count toward the sign-in lockout, and
  a locked account refuses them with 429. Sign-in, prelogin, registration and recovery also share a global
  concurrency cap across all clients, so many addresses together cannot keep the server's processors busy
  ([#128](https://github.com/supunsarachitha/MapleNotes/issues/128)).
- Attachment files of accounts with encryption off are now encrypted on disk too, with an instance key derived from
  the master key, so a copy of the disk or a backup without the master key reveals no file in any mode. Files stored
  as plaintext by earlier versions are encrypted by the background migration after the upgrade; it resumes where it
  stopped if the server restarts. Downloads and range requests work as before [#130](https://github.com/supunsarachitha/MapleNotes/issues/130).
- Exporting notes on the server, administrator actions (instance settings, role changes, disabling or deleting
  accounts, turning off another account's two-factor sign-in), adding or removing a passkey, turning off two-factor
  sign-in and replacing recovery codes now need a confirmation from the last ten minutes of the same session: the
  sign-in, or the password, a passkey or an authenticator code given again through the new `POST /api/v1/auth/confirm`.
  Without one these requests answer 403 with `code: "confirmation_required"`; a new `ConfirmedAtUtc` column in the
  `Sessions` table records it. Sessions signed in before the upgrade confirm once before such an action
  ([#132](https://github.com/supunsarachitha/MapleNotes/issues/132)).
- The web app asks **Confirm it is you** when the server wants that confirmation: the password, an authenticator code
  (with two-factor sign-in on) or a passkey, after which the refused action goes ahead on its own. The dialogs that
  already ask for the password (adding or removing a passkey, turning off two-factor sign-in, new recovery codes)
  confirm with the same password, so it is asked once. Exports check first, including the export end-to-end accounts
  build in the browser ([#132](https://github.com/supunsarachitha/MapleNotes/issues/132)).

### Added

- Every build of the web app writes `build-manifest.json`, the SHA-256 hash of each of its files, and every instance
  serves it at `/build-manifest.json`. Release builds attach it to the GitHub release, taken from the published image
  and signed by CI with cosign (keyless, like the image), together with its signature bundle. The new
  `scripts/verify-instance.py` downloads every listed file from an instance and compares it with the release's
  manifest, outside the browser, so it can tell whether an instance serves the genuine app. Settings → About shows the
  version and has **Verify this app**, which compares the files the browser loaded with the manifest; it says plainly
  that a server that was taken over could fake that check too. CI now builds the web app twice and fails if the
  hashes differ [#131](https://github.com/supunsarachitha/MapleNotes/issues/131).
- Sessions are now kept on the server (a new `Sessions` table). "Sign out" ends the session there too, so a copy of
  the cookie stops working, and the key saved for the session can no longer be opened. Every session ends 90 days
  after its sign-in, however often it is used (`MAPLE_SESSION_MAX_DAYS`); the session length administrators choose
  stays the idle limit. `GET /api/v1/auth/sessions` lists the account's signed-in devices and
  `DELETE /api/v1/auth/sessions/{id}` signs one out. Sessions from before the upgrade keep working: each gets a server
  record on its first request, and its 90 days count from then
  ([#124](https://github.com/supunsarachitha/MapleNotes/issues/124)).
- Settings → Privacy & security lists the browsers and devices signed in to the account, with this one marked, when
  each signed in and was last used, and a **Sign out** button on each, so a lost device can be signed out on its own
  without ending every session ([#124](https://github.com/supunsarachitha/MapleNotes/issues/124)).
- A sign-in from a browser and network (an IPv4 /24 or IPv6 /48) the account has not signed in from in the last 90
  days is pointed out: a push notification without note content goes to the account's devices with notifications on,
  the app shows "New sign-in on <device>, <time>. Not you? Sign out everywhere." on its other devices until someone
  chooses **It was me** or signs out everywhere, and the device list marks the session **New device**. The first
  sign-in of an account, and sessions from before the upgrade, raise no notice. A new `KnownDevices` table keeps the
  device description and network for 90 days; `GET /api/v1/auth/sign-in-notices` and
  `POST /api/v1/auth/sign-in-notices/{id}/dismiss` serve the banner, and sessions gain `newDevice`
  ([#133](https://github.com/supunsarachitha/MapleNotes/issues/133)).
- Administrators can require two-factor sign-in or a passkey for administrators or for everyone (a new
  `requireSecondFactor` instance setting: `Off`, `Administrators` or `Everyone`; `Off` by default, so upgrading locks
  nobody out). An account the rule covers that has neither can still sign in, but can only set one up or sign out
  until it has: other API calls answer 403 with the problem `code` `second_factor_enrolment_required`, and
  `secondFactorEnrolmentRequired` in the account response says so. An administrator cannot switch the rule on without
  a second factor of their own, nor turn off two-factor sign-in for a covered account that has no passkey. Changes to
  the rule are in the audit log. Leaving `requireSecondFactor` out of `PUT /api/v1/admin/settings` keeps the current
  rule. The admin account list also says which accounts have a passkey (`hasPasskey`)
  ([#125](https://github.com/supunsarachitha/MapleNotes/issues/125)).
- Settings → Administration has the choice **Require two-factor sign-in or a passkey for** (Nobody, Administrators,
  Everyone). Choices that would cover an administrator without a second factor of their own are greyed out with the
  reason, and an account whose only second factor the rule protects says why **Turn off two-factor** is missing. An
  account the rule covers that has neither sees a set-up screen instead of the app, with two-factor sign-in, passkeys
  and **Sign out**; the app opens once one is saved, and a session restricted while the app is open switches to that
  screen on its next request. After first-run setup, Settings → Administration suggests requiring a second factor for
  administrators ([#125](https://github.com/supunsarachitha/MapleNotes/issues/125)).
- The audit log now records people's own security changes: password changed (or reset with the recovery key),
  two-factor sign-in on or off, recovery codes replaced, passkey added or removed, recovery key replaced, encryption
  mode changed, and "sign out everywhere" (new `event` values; no secrets, codes or keys are stored). The new
  `Security` filter of `GET /api/v1/admin/audit` lists them, and `Admin` now lists administrators' actions only
  ([#129](https://github.com/supunsarachitha/MapleNotes/issues/129)).
- Audit entries are hash-chained: each stores an HMAC, under a key derived from the master key, of the previous
  entry's hash and its own content, and pruning keeps a sealed anchor so the chain still verifies.
  `GET /api/v1/admin/audit/verify` reports whether the chain is intact and the first entry that was changed or follows
  a deleted one. A migration adds the `Hash` column and an `AuditChainAnchor` table; entries from before the upgrade
  are counted as not covered and age out after 180 days. `MAPLE_AUDIT_STDOUT=true` also writes each entry to standard
  output as a JSON line, for syslog or a SIEM ([#129](https://github.com/supunsarachitha/MapleNotes/issues/129)).
- **Check the log** above the audit log (Settings → Administration) runs that check and says either that the log is
  intact, with how many entries were checked and how many predate the chain, or which entry was the first to be changed
  or follows a deleted one ([#129](https://github.com/supunsarachitha/MapleNotes/issues/129)).

## [1.21.1] - 2026-11-07

Dependency update.

### Changed

- hash-wasm 4.12.0 → 4.13.0 (Argon2 in the browser).

## [1.21.0] - 2026-11-07

Todo lists keep their ticked items at the bottom.

### Changed

- **Todo lists keep ticked items at the bottom.** Ticking an item moves it to the bottom of the list, unticking it puts
  it back at the end of the open items, and new items are added above the ticked ones. Focus follows the item, and
  screen readers hear where it went. Items can still be dragged anywhere.

## [1.20.0] - 2026-11-07

Reminders on notes, sent as notifications even when the app is closed, and a question before unsaved text is lost.

### Added

- **Reminders on notes**, sent as notifications even when the app is closed.
  - **Remind me…** in a note's or quick note's menu: later today, tomorrow at 09:00, next Monday, or a date and time,
    once or every day, week or month, in the account's time zone (repeats keep their local time across daylight-saving
    changes). A bell on the note shows the next time; tap it to change or remove the reminder.
  - **Reminders** in the side menu lists what is coming up, by day; a notification opens it at its note.
  - **Settings → Notifications** turns notifications on or off for this device, sends a test, and lists and removes
    the account's other devices. On iPhone and iPad they work once the app is on the Home Screen (iOS 16.4+).
  - The server sends them itself with Web Push (RFC 8291 encryption and RFC 8292 VAPID with .NET's cryptography, no
    new package). The text is the note's first line; end-to-end notes get a fixed text, since the server cannot read
    them. New optional setting `MAPLE_PUSH_CONTACT`, a contact for the push services.
  - API: `PUT`/`DELETE /api/v1/notes/{id}/reminder`, `GET /api/v1/reminders`, `GET /api/v1/push/key`, and
    `GET`/`POST /api/v1/account/push-subscriptions`, `DELETE .../{id}`, `POST .../{id}/test`. The side menu order may
    include `reminders`.
  - Database: new `NoteReminders` and `PushSubscriptions` tables, created when the server starts.
- **Asks before leaving unsaved text.** Going back (browser or phone Back, the back gesture) or to another page while a
  new note, quick note, daily note or an edit has unsaved text asks **Save**, **Discard** or **Keep editing**; Back is
  undone while it asks. Closing or reloading the tab shows the browser's own "Leave site?" prompt. Nothing is asked when
  there is nothing new.

## [1.19.0] - 2026-11-07

One time zone for all your devices, and an audit log for administrators.

### Added

- **Time zone** (Settings → Appearance): Automatic, as before (each device's own), or one time zone for every
  device. It decides which day a note belongs to in the calendar and on Home, the times shown on notes, when today's
  daily note starts, which day a habit is ticked for, and the default for exports. API: preferences gain `timeZone`
  (an IANA name such as `Asia/Colombo`, or empty for Automatic).
- **Audit log** (Settings → Administration, administrators only): sign-ins with a password or a passkey, refused
  sign-ins with the reason (wrong password, wrong two-factor code, locked or disabled account, unknown passkey), and
  administrators' changes to the server's settings and to accounts (enabled, disabled, role, two-factor turned off,
  deleted), with time and address, newest first, filterable. Entries are kept for 180 days.
  - API: `GET /api/v1/admin/audit?filter=All|SignIns|FailedSignIns|Admin&before=&limit=`.
  - Database: a new `AuditEntries` table, created when the server starts.

## [1.18.2] - 2026-11-07

Passkeys, a note text size, reordering todo items, printing a note, and a choice of how long the trash keeps notes,
together with dependency updates. This release was made by the monthly maintenance routine from `main` while these
features were waiting for a release of their own, so they arrived in a patch version.

### Added

- **Passkeys**: sign in with a passkey instead of the password. The server checks passkeys with .NET's
  own cryptography, without a new library. Passkeys ask for a fingerprint, face or PIN, so an account with an
  authenticator app is not asked for its code when it signs in with one.
  - **Settings → Privacy & security → Passkeys:** add a passkey (with your password), see which are synced and when
    each was last used, rename and remove them.
  - **Sign in with a passkey** on the sign-in page; browsers that support it also offer your passkeys in the username
    field's suggestions.
  - **End-to-end notes:** where the device supports it (the passkey PRF extension, on recent Chrome, Edge, Safari and
    Android), a passkey also unlocks your notes, so signing in with it needs no password at all. Settings marks such
    passkeys **Unlocks notes**, and offers **Unlock notes…** for the others; the unlock screen gains **Unlock with a
    passkey**. Anyone who can use the passkey can then read the notes. See docs/e2ee-spec.md §6a.
  - API: `GET /api/v1/account/passkeys` lists the account's passkeys; `POST .../options` and `POST` add one (with a
    password proof); `PATCH`/`DELETE .../{id}` rename and remove one (removing needs a password proof).
    `POST /api/v1/auth/passkey/options` and `POST /api/v1/auth/passkey/login` sign in (the answer has `user`,
    `passkeyId` and `wrappedKey`). `PUT .../{id}/e2ee` stores the data key wrapped for a passkey (with a password
    proof); `GET .../e2ee` lists those keys for the unlock screen. Passkeys gain `credentialId` and `unlocksNotes`.
  - Database: a new `Passkeys` table, created when the server starts.
- **Note text size** (Settings → Appearance): small, medium or large text for notes, todo items and habits, saved to
  the account so it applies on every device. Headings in notes grow and shrink with it. The box you write in stays at
  least 16 px so phones do not zoom in. API: preferences gain `noteTextSize` (`Small`, `Medium` or `Large`).
- **Reorder todo items:** drag an item by the handle on its left, or move the handle with the arrow keys (Home and End
  go to the top or the bottom); screen readers hear the new position. The order is saved in the list's Markdown.
- **Print a note:** **Print…** in a note's or quick note's **⋯** menu prints only that note, black on white even in the
  dark theme, with its title, date, pictures and the names of its other files. The print dialog's **Save as PDF** keeps
  it as a PDF, named after the note's title.
- **How long the trash keeps notes** (Settings → Notes & files → Keep deleted notes): 7, 14, 30 (as before), 90 days,
  a year, or until you empty it, for each account. A shorter time applies to what is already in the trash at the next
  hourly cleanup. API: preferences gain `trashDays` (0, 7, 14, 30, 90 or 365; 0 keeps notes until the trash is emptied).

### Changed

- Dependency updates: .NET packages 10.0.12 → 10.0.14 (and the `dotnet-ef` tool), Scalar.AspNetCore 2.17.14 → 2.19.0,
  and patch and minor updates to the web app's libraries (React 19.3.1, Vite 8.3.6, Vitest 5.1.0, Radix UI,
  TanStack Query, Tailwind CSS 4.3.5, lucide-react 1.70.0 and others). No change in behaviour.

## [1.18.1] - 2026-11-06

### Changed

- The empty box on **Quick notes** is now a single line too, like the New note box on Home. Tap it to open the title,
  formatting toolbar and **Post**; it shrinks back when you leave it empty.

## [1.18.0] - 2026-11-05

### Added

- Setting **Open the editor in full screen** (Settings → Writing → Editing, off by default, saved to the account so it
  applies on every device): editing a note, or clicking into the new-note box, opens the full screen view. API:
  preferences gain `openFullScreen`.

### Changed

- The empty **New note** box on Home is now a single line (with attach and full screen buttons) instead of the full
  editor. Tap it to open the title, formatting toolbar and **Post**; it shrinks back when you leave it empty.
- **Shrink photos before uploading** saves photos as WebP instead of JPEG where the browser can, which is usually a
  quarter to a third smaller at the same quality. Pictures with see-through parts (such as PNG screenshots) are now
  shrunk too, as WebP keeps them. The browser is asked whether it can save WebP; browsers that cannot (today Safari, and
  every browser on an iPhone or iPad) keep saving JPEG as before. Animated PNG, WebP and AVIF pictures are uploaded as
  they are instead of becoming still pictures. Photos already uploaded stay as they are.
- In the installed app (PWA), the Back button on the Home page keeps you on Home instead of leaving the app. Back from other pages works as before; browser tabs are not affected.
- CI: releases are tagged automatically. When a push to `main` carries a new `<Version>` in `Directory.Build.props`,
  the `Release tag` workflow creates the `vX.Y.Z` tag and starts CI on it, which publishes the versioned container
  image.
- CI: the Dependabot version-update file added in 1.17.1 is removed again. Version updates stay off (security
  pull requests are unaffected); the monthly maintenance routine keeps the pinned actions up to date instead.

## [1.17.1] - 2026-10-29

Security hardening. Nothing changes in how Maple Notes behaves for people using it.

### Security

- **API reference page has its own Content-Security-Policy.** The optional interactive API reference (`/scalar`,
  shown in Development or with `MAPLE_API_DOCS=true`) used to be served with no policy at all. It now gets a policy
  that allows its one inline script but loads code only from this origin, sends requests only to this origin and cannot
  be framed. The exemption applies only while the reference is switched on, and the OpenAPI document
  (`/openapi/v1.json`) is no longer exempt from the application policy. The web app itself always had its strict policy.
- undici 8.11.2 → 8.12.3, which fixes several advisories, including
  [GHSA-4qv8-2p9j-2685](https://github.com/advisories/GHSA-4qv8-2p9j-2685) and
  [GHSA-f72v-6w45-q472](https://github.com/advisories/GHSA-f72v-6w45-q472). It is used only by the test tools and was
  never part of the app or the container image.

### Changed

- CI: every GitHub Action is pinned to a full commit SHA, so a moved tag cannot change what builds and publishes the
  container image. Dependabot now keeps the actions up to date.

## [1.17.0] - 2026-10-26

### Added

- **Moods.** Notes and quick notes can carry a mood: Awful, Bad, Okay, Good or Great, shown as a smiley on the note card
  after the time. The mood picker is in the composer, and the **Mood tracker** switch in Settings → Features turns it on.
  In end-to-end mode the mood is encrypted with the note, so the server only sees ciphertext. Moods travel in exports and
  backups. Todo lists and habits cannot have a mood.
- **Stickers.** Add sticker packs in Settings → Features: ZIP files of PNG, JPEG, GIF and WebP pictures that the browser
  keeps in this device's IndexedDB. Put a sticker on a note from the sticker picker in the composer; it uploads as a
  picture attachment marked as a sticker, so it stays on the note across devices. Stickers show as a row above the
  gallery, not in it, and come through in exports and restores. They are compatible with Falcon Notes backups.

### Changed

- Server, web app and end-to-end encryption formats now handle moods and stickers. See [docs/e2ee-spec.md §2a and §5](docs/e2ee-spec.md).
- Dependency updates.

## [1.16.1] - 2026-10-11

Dependency updates. Nothing changes in how Maple Notes behaves.

### Security

- source-map-js 1.2.1 → 1.2.2, which fixes a denial of service when a crafted source map is parsed
  ([GHSA-68fv-2mgg-jv7q](https://github.com/advisories/GHSA-68fv-2mgg-jv7q)). It is used only by the build tools and
  was never part of the app or the container image.

### Changed

- Server: Scalar.AspNetCore 2.17.10 → 2.17.14. Building needs the .NET SDK 10.0.401 or newer (`global.json`).
- Web app: @radix-ui/react-dialog 1.1.23 → 1.2.0, @radix-ui/react-dropdown-menu 2.1.24 → 2.1.25,
  @tanstack/react-query 5.104.0 → 5.104.1, lucide-react 1.48.0 → 1.53.0 and mdast-util-find-and-replace 3.0.2 → 3.0.3.
- Build and test tools: vite 8.3.1 → 8.3.4, @vitejs/plugin-react 6.1.1 → 6.1.2, vitest 5.0.2 → 5.0.3, jsdom 29.1.1 →
  30.1.2, @types/node 22.20.4 → 26.6.4 and xunit.v3 4.0.1 → 4.0.2.

## [1.16.0] - 2026-10-10

Labels can keep their notes out of Home and Quick notes.

### Added

- **Hide a label's notes:** in Settings → Labels, the eye next to a label keeps notes and quick notes with that label out
  of Home and the Quick notes tab; they show on the label's page (where a line says they are hidden) and in searches,
  and todo lists keep their tab. Taking the label off a note, or turning the eye off, brings the note back, and nothing
  is hidden while labels are turned off. The side menu marks such labels. Labels gained `hideNotes` in the API.
- The README and the website point to [Falcon Notes](https://supunsarachitha.github.io/FalconNotes/), the offline
  Android app, and explain how notes move between the two.

## [1.15.0] - 2026-10-03

Write notes offline, sign in with a second factor, and start daily notes from a template.

### Added

- **Two-factor sign-in:** optional, per account, in Settings → Privacy & security. Scan a QR code with an
  authenticator app, confirm with a code and the password, and save ten single-use recovery codes. Signing in then asks
  for a code after the right password, and so does a password reset with the end-to-end recovery key. Wrong codes count
  toward the sign-in lockout, each code works once, and turning it on signs out the account's other sessions. The
  secret is stored encrypted with a key derived from the master key, and recovery codes only as HMACs. New recovery
  codes and turning it off need the password and a code. Administrators can turn it off for an account that lost both
  its phone and its recovery codes. The API gained `/api/v1/account/two-factor`, `twoFactorCode` on sign-in and on the
  recovery reset, `twoFactorEnabled` on the account and in the admin account list, and `turnOffTwoFactor` on
  `PATCH /api/v1/admin/users/{id}`.
- **Daily-note template:** with daily notes on, any note can be chosen from its ⋯ menu as the template, and each new
  day's note starts with its text (without its title). Only the note's ID is stored in the preferences
  (`dailyNoteTemplate`), so the template is protected like any other note, also in end-to-end mode. Settings →
  Features shows which note it is and can stop using it.
- **Writing offline:** on a device that keeps notes for offline reading (a session started with "keep me signed in"),
  new notes, todo lists, quick notes and habits, and edits to notes (including ticking items and habit days), are kept on
  the device when the server cannot be reached, and saved once it can. The lists show them straight away, marked "Not
  saved yet", and the notice at the top says how many are waiting. An edit is saved only if the note was not edited
  elsewhere meanwhile; otherwise the text written offline is saved as a separate note, and the app says so. End-to-end
  accounts keep the text encrypted on the device. Signing out asks first while changes are waiting, then deletes them.
  Files still need a connection.
- **Connection badge:** an Online or Offline badge at the top right of the page, in the title bar on phones. It shows
  Offline whenever the server cannot be reached, even while the device has a connection.
- **Session length:** administrators choose how long "keep me signed in" lasts after a device last used the app, from
  30 days (the default) up to 400 days, the longest browsers keep a cookie, in Settings → Administration. A device
  can then stay offline that long and still be signed in when it is back. It applies from each device's next sign-in.
  The admin settings gained `sessionDays`.
- `PUT /api/v1/notes/{id}` takes an optional `expectedUpdatedAtUtc` and refuses, with 409, to replace a note edited
  after that version.

## [1.12.0] - 2026-10-03

Read your notes offline.

### Added

- **Offline reading:** the app opens without a connection and shows the notes read recently on that device: the
  timeline and other lists, daily notes, tags and labels. A note at the top says when the notes shown are saved copies
  and that changes cannot be saved. Copies are kept only for sessions started with "keep me signed in", only for the
  account signed in, and are deleted on sign-out, when the session ends, or when the account changes encryption mode.
  End-to-end accounts keep their notes encrypted on the device and unlock offline with the password. Searches and files
  still need a connection, and writing offline is not supported yet.
- `GET /api/v1/auth/status` says whether the session outlives the browser (`sessionPersistent`).

### Changed

- The service worker is registered for every account, not only end-to-end accounts with files. It keeps the app's
  files for offline use and replaces them with each release.

## [1.11.0] - 2026-10-03

Install Maple Notes as an app, and the fixes from the October 2026 security audit.

### Added

- **Install as an app:** browsers can now add Maple Notes to a phone's home screen or install it on a computer, where it
  opens in its own window. The web app manifest (`/manifest.webmanifest`) follows the app's name and its custom icon, or
  uses the app's own icons, including one Android can mask to its icon shape. The guide explains how to install it on
  each device.

### Security

Fixes from the October 2026 security audit ([docs/security-audit-2026-10.md](docs/security-audit-2026-10.md)):

- **The server can no longer turn end-to-end encryption off by itself.** Browsers decrypted an account and sent it
  back in plain text whenever the server reported a mode without end-to-end encryption. Now the owner's choice is
  sealed with the end-to-end key whenever the mode changes ([e2ee-spec.md §3a](docs/e2ee-spec.md#3a-the-mode-record)),
  and browsers decrypt only when that record confirms the server's mode; otherwise they keep encrypting and say so in
  Settings. A browser that last saw an account end-to-end asks before going on if the server says the key is gone.
  End-to-end accounts need nothing; an account that was leaving end-to-end encryption when it was upgraded stops until
  its owner chooses the new mode again in Settings. For API clients: `POST /api/v1/account/e2ee` and, for accounts with
  an end-to-end key, `PUT /api/v1/account/encryption` take a sealed `modeRecord`, and the account gained
  `endToEndModeRecord`.
- The browser sends a password itself (to upgrade a 1.0 account) only at sign-in, and never for an account it has
  already signed in to with a derived key; a server could otherwise ask for it and open the end-to-end key.
- A crafted page could keep the link-preview parser busy for minutes per request; only the page's head is parsed now,
  in linear time.
- Wrong passwords sent at the same moment are all counted, so the five-attempt lockout holds.
- Converting notes to or from end-to-end encryption can no longer store more than the notes themselves, past the
  storage limit.
- The service worker refuses encrypted files with chunks missing instead of serving them shortened.
- The link-preview limit is per account as documented, IPv6 clients are limited per /64, and previews are cached per
  account, without the URL fragment, in a bounded cache.
- Decrypted attachments are no longer kept in the browser's disk cache.
- Smaller fixes: unknown admin roles are refused; the trash purge keeps notes restored meanwhile; `//host` links open as
  other sites; Markdown images show only the account's own attachments; restores refuse ZIP entries with impossible
  sizes; upload names lose text-reordering characters; the database's write-ahead log is truncated after checkpoints.

## [1.10.1] - 2026-10-03

### Fixed

- With end-to-end encryption, downloading an image from the image viewer, or a file from its chip, failed in browsers
  that use the app's media service worker (most of them). The links asked the browser to download directly, which
  skips the service worker, so the request reached the server, which cannot decrypt the file and answered "not
  found". They now go through the service worker, which decrypts the file and names it.

## [1.10.0] - 2026-10-02

### Added

- **Photo size** (Settings → Features, with Shrink photos before uploading on): choose how far photos shrink. **Large**
  (2560 pixels on the longest side, JPEG quality 85%) is the size photos were shrunk to before, and stays the default;
  **Medium** (1920 pixels, 80%) and **Small** (1280 pixels, 75%) save much more space. In a test with a 12-megapixel
  photo, Large kept about 14% of the original, Medium 5% and Small 2%. Preferences gained `photoSize`.

### Changed

- Shrinking photos now uses the browser's high-quality smoothing, so downscaled photos stay sharper.

## [1.9.0] - 2026-10-02

Labels in exports and restores, and Help can leave the side menu.

### Added

- **Labels in exports:** every export format lists each note's labels by name (`labels:` in Markdown front matter and
  JSON, `Labels:` in plain text), and `manifest.json` lists the colours of the labels the exported notes carry
  (manifest version 3). End-to-end accounts get the same archive from the browser, which decrypts label names; a label
  whose name does not decrypt is left out and reported in the manifest.
- **Labels in restores:** restoring an export brings each note's labels back. A label is matched by name (ignoring
  case) to one the account has, or created in the colour it had; one that cannot be created, for example past the
  limit of 100, is reported and the notes arrive without it. `POST /api/v1/notes/import` takes `labelIds`.
- **Help in the menu** (Settings → Features, on by default): turn it off to hide Help from the side menu. The guide
  stays at `/help`.

### Changed

- An account with end-to-end label names is always exported by the browser, even without end-to-end notes or files.

## [1.8.1] - 2026-10-01

### Fixed

- Opening **Labels…** from a note's ⋯ menu no longer puts the cursor in the find-or-create field, so a phone's
  keyboard stays down until you tap the field.

## [1.8.0] - 2026-10-01

A trash, coloured labels, tag suggestions, a side menu in your own order, Settings in sections, and long timelines
that open quickly.

### Added

- **Trash** (Settings → Features, on by default): deleting a note, todo list or habit moves it to the trash, and Undo
  in the message brings it straight back. The trash is not in the side menu; it opens from Settings → Backup & data,
  where each item can be restored to where it was or deleted forever, and the whole trash emptied. Items are deleted
  for good after 30 days by a background job. Until then they count towards storage, and they are left out of the
  timeline, searches, tags, labels, the calendar and exports. A daily note moved to the trash gives up its day. With
  the trash off, deleting asks first and is permanent, as before.
- **Labels** (Settings → Labels, off by default): coloured labels, in ten colours, that you put on notes and todo
  lists by hand from their ⋯ menu, creating new ones as you go. A note shows its labels as chips; choosing one, or a
  label in the side menu, lists its notes. Settings → Labels creates, renames, recolours and deletes them. Up to 100
  labels, 40 characters each, and 20 on a note. With end-to-end encryption, label names are encrypted in the browser
  for each label's ID (docs/e2ee-spec.md §4a); colours, and which notes carry a label, are not. Changing to or from
  end-to-end encryption converts label names with the rest. Exports do not include labels yet.
- **Tag suggestions** (Settings → Writing, off by default): typing `#` in a note offers the tags you already use that
  match, most used first, next to the cursor. Arrows and Enter or Tab choose one, Esc closes the list, and a tap works
  too.
- **Menu order** (Settings → Side menu): drag the side menu's items by their handle, or move them with their arrows,
  into the order you use them, on every device. Back to the usual order is one button.

### Changed

- **Settings in sections:** Account, Appearance, Side menu, Writing, Features, Labels, Backup & data, Privacy &
  security and, for administrators, Administration. Wide screens show the list beside the open section; phones show
  the list, and each section on its own page. Each section has its own address (`/settings/features`, for example),
  so Back and links from Help work. The collapsed Advanced section is gone: encryption, the recovery key, sessions and
  the password are under Privacy & security, starting over under Backup & data, and deleting the account under
  Account. Features are grouped into Pages, Home and menu, and Notes and files.
- **Editing starts at the end:** editing a note, a todo item, a list's name or items as Markdown, a habit's name, a
  label's name or the display name puts the cursor after the text, ready to carry on.
- **Long timelines open quickly:** players, the decryption of end-to-end files in the page and link previews wait
  until their note comes near the screen, and cards far off screen are not laid out. On the server, a new index lets
  the feed, the pinned notes and the tag and label counts be read from the index alone. Tag counts are now one query
  instead of one per tag. With 3,000 notes, the tag list went from about 5 seconds to 5 ms and the pinned notes from
  29 ms to 1.5 ms.
- API: notes have `labelIds` and `trashedAtUtc`. Lists take `state=trash` and `label`. `PATCH /api/v1/notes/{id}`
  takes `isTrashed` and `labelIds`. `DELETE /api/v1/notes/trash` empties the trash; `DELETE /api/v1/notes/{id}` still
  deletes for good. New: `GET`/`POST /api/v1/labels` and `PUT`/`DELETE /api/v1/labels/{id}`. Preferences gain
  `tagSuggestions`, `labels`, `trash` and `menuOrder` (comma-separated). Conversion batches gain `labels`. Deleting
  all of an account's content also deletes its labels.

## [1.7.0] - 2026-09-30

Titles for quick notes, checkboxes you can tick right in a note, double-tap to edit, and editing a whole todo list as
Markdown.

### Added

- **Titles on quick notes** (Settings → Writing, off by default): with note titles on, quick notes get a title field
  too, both when you jot one down and when you edit it.
- **Double-tap to edit** (Settings → Features, off by default): double-tap a note on a touch screen, or double-click
  it, to edit it. Links, checkboxes, pictures, players and the note's menu work as before, and archived notes are
  left alone.
- **Edit as Markdown** (a todo list's ⋯ menu): all of a list's items in one text box, one `- [ ]` or `- [x]` line
  each, to change, reorder, add or remove many at once. Lines without a box become items to do. Ctrl/⌘+Enter saves
  and Esc cancels.

### Fixed

- **Checkboxes in notes** (task lists such as `- [ ] stamps`) could not be ticked. They now tick and untick with a
  tap in quick notes, timeline notes and daily notes alike; the tick shows at once and the note is saved in the
  background. Archived notes keep theirs as they are.

### Changed

- API: preferences gain `quickNoteTitles` and `doubleTapToEdit`.

## [1.6.0] - 2026-09-30

Your own name and icon for the app, and more ways for each person to set it up for themselves.

### Added

- **App name and icon** (Settings → Administration → Name and icon): administrators rename the app and give it their
  own icon. Both show in the menu, the browser tab, the Help page and the sign-in page. The icon is fitted into
  256 × 256 pixels in the browser and must be a PNG, JPEG or WebP image of at most 256 KB, which the server checks by
  its content; it is served sandboxed, like attachments. "Use the maple leaf" goes back to the original.
- **Display name** (Settings → Account → Change): each person changes the name shown in the menu and to
  administrators; an empty name goes back to the username.
- **Menu text size** (Settings → Appearance): small, medium or large items in the side menu.
- **Week starts on** (Settings → Appearance): automatic, Sunday, Monday or Saturday, for the calendars and the weekly
  habit chart.
- **Archive and Tags page** switches (Settings → Features, on by default). Turning Archive off hides the page and the
  Archive action on notes and lists; archived notes are kept. Turning the Tags page off hides it; tags in notes still
  work.
- **Version number** at the foot of Settings and Help, for signed-in users only.

### Changed

- API: the sign-in status has `branding` (the app's name and icon address), and `version` for signed-in users.
  `GET`/`PUT /api/v1/admin/settings` have `appName`. New endpoints: `GET /api/v1/branding/icon`,
  `PUT`/`DELETE /api/v1/admin/branding/icon` and `PUT /api/v1/account/display-name`. Preferences gain `archive`,
  `tags`, `menuTextSize` and `weekStart`.

## [1.5.0] - 2026-09-30

A month calendar for the habit tracker.

### Added

- **Habit calendar:** a month calendar under the progress chart on the Habits page. For one habit it marks the days
  done; for all habits it marks the days all or some were done. Days before a habit started, and after today, do not
  count. Arrows go back a month at a time, and the month's total is shown underneath.

## [1.4.0] - 2026-09-30

The first stable release. It adds a storage limit per account, deleting all of one's notes and files at once,
shrinking photos before they upload, and compacting the database.

### Added

- **Storage limit** (Settings → Administration, off by default): administrators set how much each account can store,
  notes and files together, from 1 MB to 16 TB. It applies to every account, administrators included.
  - Uploads, new notes, edits that make a note longer and restores are refused once they would pass the limit, with
    HTTP 507 and a message saying to make room. Deleting, archiving, and changing encryption modes always work, even
    over the limit. Lowering the limit below what an account stores deletes nothing.
  - Settings → Account shows usage against the limit, and warns when it is almost or completely full.
  - A restore stops at the first note that does not fit; running it again after making room skips what is already
    back.
  - Administrators still see the server's totals only, never how much an account stores.
- **Delete all notes and files** (Settings → Advanced): an account deletes every note, todo list, quick note, daily
  note, habit, tag and file at once, after confirming its password, and keeps its username, password, encryption
  keys, settings and sessions.
- **Shrink photos before uploading** (Settings → Features, off by default): the browser resizes photos to at most
  2560 pixels on their longest side and re-saves them as JPEG before they upload, keeping the original only when
  that would not save at least a tenth or would lose transparency. It works with end-to-end encryption, since it
  happens before the file is encrypted, and it leaves out the location and camera details photos carry.
- **Compact database** (Settings → Administration): rebuilds the database without the space deleted notes left
  behind (SQLite `VACUUM`, still encrypted) and gives it back to the disk, showing the size before and after.

### Changed

- API: `GET`/`PUT /api/v1/admin/settings` have `storageQuotaMb` (null for no limit). `PUT` replaces the settings, so
  leaving it out removes the limit. `GET /api/v1/account/storage` has `quotaBytes`.
- API: `DELETE /api/v1/account/content` (with a password proof) deletes the account's content;
  `POST /api/v1/admin/storage/compact` compacts the database; preferences gain `shrinkPhotos`.

### Removed

- The acknowledgement of memos, from the README and the licensing policy.

## [1.3.1] - 2026-09-30

The first 1.3 release with container images: the build of the `1.3.0` tag stopped at a documentation test, so no
`1.3.0` image was published.

### Fixed

- The README's Nginx Proxy Manager section, lost while merging 1.3.0, is back, so the documentation tests pass again.

### Changed

- The demo backups include habits: three with about ten weeks of history and streaks, and an archived one.
- The README explains how to try Maple Notes with the demo backups, and how to upgrade a Portainer or `docker run`
  install.
- CI uses the Node.js 24 versions of its actions and runs on Ubuntu 24.04.
- The finished development plans are no longer in `docs/`, and this changelog now matches the published tags.

### Removed

- Unused code in the server, the tests and the web app.

## [1.3.0] - 2026-09-29

A habit tracker, deployment behind Nginx Proxy Manager, and demo backups to try every feature with.

### Added

- **Habit tracker** (Settings → Features, off by default): a Habits tab for ticking off daily habits.
  - Each habit shows the last seven days, with today outlined and arrows to earlier weeks.
  - Habits can be renamed, archived (keeping their history), restored and deleted.
  - A progress chart under the list shows the share of days done per week (last 12) or month (last 12), for all
    habits or one, with the current and best streak.
  - A habit is a note of a new kind, `Habit`: its name as a `# title`, then one `- yyyy-MM-dd` line per day done. So
    habits are encrypted in every mode (in the browser for end-to-end accounts), converted between modes, exported and
    restored like any note.
  - Built from scratch: no code, text or images come from other habit trackers, and no dependency was added.
- **Nginx Proxy Manager:** a Portainer stack (`deploy/portainer-stack-npm.yml`) that trusts NPM's forwarded headers,
  with the Proxy Host settings in its comments, and the Proxy Host's custom configuration
  (`deploy/nginx-proxy-manager.conf`): attachments up to 30 MB instead of nginx's 1 MB, streamed uploads and
  downloads, and longer timeouts for exports.
- **Demo backups** in `demo-backup-samples/`: the same sample account as a Markdown and a JSON export, with notes,
  todo lists, quick notes, daily notes, habits, nested tags, an archive, and photos, a video, a voice memo, a PDF and
  a CSV file. Restore one in Settings → Backup & restore to try every feature. All of it is original.

### Changed

- The API accepts the kind `habit` when listing, creating and importing notes.
  - `PATCH` answers 400 to a change of kind to or from `habit`.
  - Without a `kind`, `GET /api/v1/tags` and `GET /api/v1/notes/calendar` leave habits out.
- Preferences gain `habitTracker` (off by default).
- Exports file habits under `habits/` in every format, and restore reads them back. The browser's export (for
  end-to-end accounts) includes habits too, and the shared export vectors cover them.
- For end-to-end accounts, the server can see which notes are habits and when each changes, so roughly when a habit
  is ticked, but not its name or days. The threat model and the spec say so.
- The side menu fits short windows: below 900 px its items and the calendar are a little smaller, and when the
  window is shorter still, the menu scrolls while the search box and Sign out stay in view.

## [1.2.1] - 2026-09-29

Help when Maple Notes is opened without HTTPS.

### Added

- **A secure-connection notice.** Opened over plain HTTP at an address other than `localhost`, where browsers
  withhold the cryptography Maple Notes needs, the app explains that it needs HTTPS instead of failing at sign-in
  with a misleading error about memory.
- **HTTPS by IP address:** a Portainer stack (`deploy/portainer-stack-https.yml`) that serves Maple Notes through
  Caddy at `https://<server-ip>:8443`, with a certificate from Caddy's own authority, for networks without a domain
  name.
- The README and the in-app help explain why other devices need HTTPS.

## [1.2.0] - 2026-09-29

Titles, todo lists, quick notes, daily notes, and restoring from exports. Every feature works in all three encryption
modes, and each account chooses which ones it uses.

### Added

- **Preferences** per account, shared by all of its devices: `GET`/`PUT /api/v1/account/preferences`, also returned
  with the signed-in user.
- **Note titles** (Settings → Writing, off by default): a title field when writing, stored as the note's first line as
  a Markdown heading. Titles can start with today's date in one of eight formats.
- **Todo lists** (Settings → Features, on by default): a Todo tab for checklists. Add, tick, edit and remove items;
  rename, clear completed, pin, archive and delete lists.
- **Quick notes** (on by default): a Quick notes tab for short notes kept out of the timeline, which can move to Home
  and back.
- **Daily notes** (off by default): today's note at the top of Home, titled with the date and saved when you first
  write. There is one per day, also when two devices start it at once.
- **Appearance** (Settings → Appearance): light, dark or the device's theme, and seven accent colours (Maple, Ocean,
  Forest, Teal, Plum, Amber, Slate), each keeping text contrast at 4.5:1 or better. The device remembers the last
  choice, so the sign-in screen matches.
- **Image viewer:** choosing an image attachment opens it full screen, with previous and next (buttons, arrow keys
  or a swipe) and a download button. End-to-end images are decrypted as usual.
- **Link previews** (Settings → Features, off by default): the title, description and site of links in notes. The
  server fetches the pages, so it sees those links, even for end-to-end accounts. Settings shows this cost next to
  the switch, and turning previews on asks for confirmation in a dialog that explains it. It only
  connects to public addresses: private, loopback, link-local and similar ranges are refused when the connection is
  made, including after redirects and for names that point there. Fetches are limited to http(s) on the standard
  ports, 5 seconds and 512 KB of HTML, and results are cached. `MAPLE_LINK_PREVIEWS=false` turns the feature off for
  the whole server.
- **Storage usage:** Settings → Account shows how much the account stores (notes and files, with counts), from
  `GET /api/v1/account/storage`. Administrators see the server's totals (database, files, backups) and free space
  from `GET /api/v1/admin/storage`, but never another account's usage.
- **Help page:** a user guide in the app, from the side menu, covering every feature with links to the matching
  settings.
- **Formatting toolbar** in every editor: bold, italic, heading, bulleted list, checklist, quote, code and link, with
  Ctrl/⌘+B, I and K. Each change can be undone like typing.
- **Tags page:** every tag with its note count, nested tags under their parents, a filter and A–Z or most-used
  order. The side menu links to it instead of listing tags.
- **Calendar** (on by default): a month calendar in the side menu (and the phone drawer) marks the days with notes,
  in your time zone; choosing a day shows its notes.
- **Restore** (Settings → Backup & restore): bring back Maple Notes exports (`.zip`, any format and layout, with
  attachments) and single `.md`, `.txt` and `.json` files. Notes keep their ID, dates, pinned and archived state, kind
  and daily date. Notes you already have are skipped. For end-to-end accounts the browser encrypts everything first.
- API: notes have a `kind` (`Note`, `Todo`, `Quick`) and a `dailyDate`. `GET /api/v1/notes` and `GET /api/v1/tags`
  take repeatable `kind` parameters. `GET /api/v1/notes` also takes `createdFrom` and `createdBefore`. New endpoints:
  `GET /api/v1/notes/calendar`, `GET /api/v1/notes/daily/{date}`, `POST /api/v1/notes/import` and
  `POST /api/v1/notes/import/existing`.
- **Container images** at `ghcr.io/supunsarachitha/maplenotes` (amd64 and arm64), published from `main` and from
  release tags.
- **A Portainer stack** (`deploy/portainer-stack.yml`) that deploys without changes: it pulls the published image and
  creates the master key on first start, in its own volume. The README shows it, the full `docker-compose.yml` and
  `.env`, and a complete HTTPS setup with Caddy.

### Changed

- **New icon:** the Maple Notes leaf in autumn colours, without the square tile; original artwork, like the emoji in
  spirit but not copied from any emoji font.
- **Settings layout:** Account, Writing, Features, Backup & restore and Password come first. Encryption, the recovery
  key, sessions and account deletion are in a collapsible **Advanced** section, which opens by itself while an
  encryption change is being applied.
- Todo lists no longer lose an item when a refresh from the server arrives just after a quick series of edits (found
  by the browser tests while building 1.2).
- **Exports** record each note's kind and daily date in every format, and file todo lists and quick notes under
  `todo/` and `quick-notes/`. The manifest is version 2.
- Attachment images are responsive: a single image keeps its own shape (never cropped or enlarged, at most 70% of the
  screen height); several become a grid of square thumbnails, three across on wider screens.
- Searches, tag views, tag counts and the archive cover every kind of note that is turned on, with todo lists and
  quick notes labelled.

## [1.1.0] - 2026-09-29

End-to-end encryption: an account can now have its notes, tags and files encrypted in the browser with a key the
server never sees. See the README's upgrade notes before upgrading from 1.0.0, and
[docs/threat-model.md](docs/threat-model.md) for what each mode protects.

### Security

- **Key-derived sign-in:** the password never leaves the browser. It is turned into an authentication key with
  Argon2id (64 MiB, 3 passes, run in a Web Worker) and HKDF, and the server stores only a PBKDF2 hash of that key. This
  is the foundation for end-to-end encryption. Accounts created with 1.0.0 upgrade automatically at their next sign-in.
- API responses are sent with `Cache-Control: no-store` unless they set their own caching, so decrypted notes are not
  kept in the browser's disk cache.

### Added

- `POST /api/v1/auth/prelogin` returns an account's key-derivation parameters and answers in the same shape for
  unknown usernames. It has its own rate limit.
- **End-to-end key management:** accounts have an encryption mode (off, at rest or end-to-end) and every note and
  attachment its own scheme. The browser creates the end-to-end key and stores it on the server only wrapped by the
  password and by a recovery key. Includes an unlock screen, password reset with the recovery key, a new recovery key
  from Settings, and keeping the unlocked key in the browser sealed under a secret that ends with the session.
- **End-to-end encrypted notes and tags:** in end-to-end mode the browser encrypts each note under an ID it chooses,
  and turns tags into blind tokens with encrypted names; the server filters and counts by token. Search and nested tag
  filters work in the browser, and neither note text, tag names nor search terms reach the server.
- **End-to-end encrypted attachments:** files and their names are encrypted in the browser before upload. A media
  service worker decrypts them on the fly for the page, fetching only the byte ranges it needs, so images appear at
  once and videos seek; without it, the page decrypts whole files.
- `GET /api/v1/attachments/{id}/info` returns an attachment's details without its content.
- **Switching to and from end-to-end encryption** in Settings, now a choice of three modes. Turning it on explains
  what changes, asks for an acknowledgement and shows the recovery key once; existing notes and files are then
  encrypted in the browser, and turning it off decrypts them there. The conversion resumes after a reload, never
  overwrites an edit, keeps note timestamps, and can be reversed midway. Once it finishes, the server deletes the key
  nothing needs any more: an end-to-end account leaves the server with no key to its content.
- **Export for end-to-end accounts**, built in the browser with the same structure as the server's (checked against
  the server's own archives for all 12 format and layout combinations) and streamed to disk through the service worker.
- **Documentation:** the end-to-end encryption specification with shared test vectors (`docs/e2ee-spec.md`), a threat
  model (`docs/threat-model.md`), and upgrade and forgotten-password notes in the README.

### Changed

- **API (breaking for third-party clients):** sign-in, registration, password change, the encryption setting and
  account deletion take an authentication key or a `proof` instead of a password; see the OpenAPI document and
  `docs/e2ee-spec.md`. The bundled web app is updated.
- Password rules (at least 10 characters) are checked by the web app, since the server no longer sees passwords.
- **API (breaking for third-party clients):** `GET`/`PUT /api/v1/account/encryption` use `mode` (`Off`, `AtRest`,
  `EndToEnd`) instead of `enabled`, and accounts carry `encryptionMode` and `hasEndToEndKey` instead of
  `encryptionEnabled`.
- The Content-Security-Policy allows WebAssembly compilation (`'wasm-unsafe-eval'`, which does not allow JavaScript
  `eval`) and same-origin workers.
- Attachment URLs carry the stored version (`?v=`), so a file whose stored bytes change gets a new URL while
  downloads stay cacheable.
- `GET /api/v1/export` answers HTTP 409 for an account with end-to-end encrypted content, which only the app can
  export.

## [1.0.0] - 2026-09-28

First release.

### Added

- **Notes**
  - Timeline feed with a quick-post composer, pinned notes and cursor-based infinite scroll that stays stable while
    new notes arrive.
  - Create, inline edit, pin, archive and restore, and delete with confirmation.
  - GitHub-flavoured Markdown and clickable `#tags` (including nested tags) with a tag list and tag filter.
  - Search that works on encrypted notes.
- **Attachments**
  - File picker, paste and drag-and-drop uploads with progress; streamed to storage and never buffered whole.
  - Inline images, video and audio; HTTP Range downloads.
  - Configurable size limit (`MAPLE_MAX_UPLOAD_MB`).
  - Hourly cleanup of abandoned uploads and orphan files.
- **Export**
  - ZIP archive of Markdown (with YAML front matter), plain text or JSON.
  - Flat or year, month or day folders by the note's local date; optional date range and archived notes.
  - Decrypted attachments in `attachments/`, linked from notes by relative path, plus a `manifest.json`.
  - Streamed while it is generated.
- **Accounts**
  - The first account becomes the administrator; optional open registration.
  - Password change, "sign out everywhere", and account deletion.
  - Administration of accounts (disable, change role, delete) and instance settings.
- **Web app**
  - Mobile-first responsive layout: navigation drawer on phones, sidebar on wide screens.
  - Light and dark themes, keyboard shortcuts, accessible dialogs and menus, reduced-motion support.
- **Operations**
  - Single multi-architecture Docker image (chiseled, non-root, built-in health check) and a hardened
    `docker-compose.yml`.
  - `generate-key` and online `backup` commands.
  - Automatic database migrations with an encrypted backup first.
  - OpenAPI document with an interactive reference (`MAPLE_API_DOCS`).
- **Documentation**
  - README, architecture guide, third-party notices, and a license policy with an automated dependency license
    check.

### Security

- **Database encryption:** the whole database is always encrypted (SQLCipher v4 format via SQLite3 Multiple
  Ciphers) with a key derived from `MAPLE_MASTER_KEY`, which is never stored in the data volume.
- **Per-account encryption at rest:** each account has its own data key.
  - Note text uses AES-256-GCM; attachments use chunked AES-256-GCM that detects tampering, truncation and
    reordering.
  - The switch in Settings converts existing data in the background, safely across crashes and concurrent edits.
- **Crypto-shredding:** deleting an account destroys its data key; the database runs with `secure_delete`.
- **Session key protection:** the ASP.NET Core Data Protection key ring is encrypted, so a copied volume cannot be
  used to forge sessions.
- **Sign-in:**
  - PBKDF2-HMAC-SHA512 password hashing with 210,000 iterations.
  - Identical responses for unknown users and wrong passwords.
  - Lockout after 5 failures, and per-IP rate limiting.
- **Web protections:**
  - HttpOnly, SameSite=Strict session cookies validated on every request, plus antiforgery tokens.
  - Strict Content-Security-Policy and security headers; HSTS over HTTPS.
  - Trusted-proxy allowlist for forwarded headers.
  - Request body limits.
- **Uploaded files** are served inline only for passive media types, and always with `nosniff` and a sandboxing
  Content-Security-Policy.

[Unreleased]: https://github.com/supunsarachitha/MapleNotes/compare/v1.35.1...HEAD
[1.35.1]: https://github.com/supunsarachitha/MapleNotes/compare/v1.35.0...v1.35.1
[1.35.0]: https://github.com/supunsarachitha/MapleNotes/compare/v1.34.1...v1.35.0
[1.34.1]: https://github.com/supunsarachitha/MapleNotes/compare/v1.34.0...v1.34.1
[1.34.0]: https://github.com/supunsarachitha/MapleNotes/compare/v1.33.0...v1.34.0
[1.33.0]: https://github.com/supunsarachitha/MapleNotes/compare/v1.32.2...v1.33.0
[1.32.2]: https://github.com/supunsarachitha/MapleNotes/compare/v1.32.1...v1.32.2
[1.32.1]: https://github.com/supunsarachitha/MapleNotes/compare/v1.32.0...v1.32.1
[1.32.0]: https://github.com/supunsarachitha/MapleNotes/compare/v1.31.3...v1.32.0
[1.31.3]: https://github.com/supunsarachitha/MapleNotes/compare/v1.31.2...v1.31.3
[1.31.2]: https://github.com/supunsarachitha/MapleNotes/compare/v1.31.1...v1.31.2
[1.31.1]: https://github.com/supunsarachitha/MapleNotes/compare/v1.31.0...v1.31.1
[1.31.0]: https://github.com/supunsarachitha/MapleNotes/compare/v1.30.0...v1.31.0
[1.30.0]: https://github.com/supunsarachitha/MapleNotes/compare/v1.29.0...v1.30.0
[1.29.0]: https://github.com/supunsarachitha/MapleNotes/compare/v1.28.1...v1.29.0
[1.28.1]: https://github.com/supunsarachitha/MapleNotes/compare/v1.28.0...v1.28.1
[1.28.0]: https://github.com/supunsarachitha/MapleNotes/compare/v1.27.0...v1.28.0
[1.27.0]: https://github.com/supunsarachitha/MapleNotes/compare/v1.26.2...v1.27.0
[1.26.2]: https://github.com/supunsarachitha/MapleNotes/compare/v1.26.1...v1.26.2
[1.26.1]: https://github.com/supunsarachitha/MapleNotes/compare/v1.26.0...v1.26.1
[1.26.0]: https://github.com/supunsarachitha/MapleNotes/compare/v1.25.0...v1.26.0
[1.25.0]: https://github.com/supunsarachitha/MapleNotes/compare/v1.24.3...v1.25.0
[1.24.3]: https://github.com/supunsarachitha/MapleNotes/compare/v1.24.2...v1.24.3
[1.24.2]: https://github.com/supunsarachitha/MapleNotes/compare/v1.24.1...v1.24.2
[1.24.1]: https://github.com/supunsarachitha/MapleNotes/compare/v1.24.0...v1.24.1
[1.24.0]: https://github.com/supunsarachitha/MapleNotes/compare/v1.23.0...v1.24.0
[1.23.0]: https://github.com/supunsarachitha/MapleNotes/compare/v1.22.0...v1.23.0
[1.22.0]: https://github.com/supunsarachitha/MapleNotes/compare/v1.21.1...v1.22.0
[1.21.1]: https://github.com/supunsarachitha/MapleNotes/compare/v1.21.0...v1.21.1
[1.21.0]: https://github.com/supunsarachitha/MapleNotes/compare/v1.20.0...v1.21.0
[1.20.0]: https://github.com/supunsarachitha/MapleNotes/compare/v1.19.0...v1.20.0
[1.19.0]: https://github.com/supunsarachitha/MapleNotes/compare/v1.18.2...v1.19.0
[1.18.2]: https://github.com/supunsarachitha/MapleNotes/compare/v1.18.1...v1.18.2
[1.18.1]: https://github.com/supunsarachitha/MapleNotes/compare/v1.18.0...v1.18.1
[1.18.0]: https://github.com/supunsarachitha/MapleNotes/compare/v1.17.1...v1.18.0
[1.17.1]: https://github.com/supunsarachitha/MapleNotes/compare/v1.17.0...v1.17.1
[1.17.0]: https://github.com/supunsarachitha/MapleNotes/compare/v1.16.1...v1.17.0
[1.16.1]: https://github.com/supunsarachitha/MapleNotes/compare/v1.16.0...v1.16.1
[1.16.0]: https://github.com/supunsarachitha/MapleNotes/compare/v1.15.0...v1.16.0
[1.15.0]: https://github.com/supunsarachitha/MapleNotes/compare/v1.12.0...v1.15.0
[1.12.0]: https://github.com/supunsarachitha/MapleNotes/compare/v1.11.0...v1.12.0
[1.11.0]: https://github.com/supunsarachitha/MapleNotes/compare/v1.10.1...v1.11.0
[1.10.1]: https://github.com/supunsarachitha/MapleNotes/compare/v1.10.0...v1.10.1
[1.10.0]: https://github.com/supunsarachitha/MapleNotes/compare/v1.9.0...v1.10.0
[1.9.0]: https://github.com/supunsarachitha/MapleNotes/compare/v1.8.1...v1.9.0
[1.8.1]: https://github.com/supunsarachitha/MapleNotes/compare/v1.8.0...v1.8.1
[1.8.0]: https://github.com/supunsarachitha/MapleNotes/compare/v1.7.0...v1.8.0
[1.7.0]: https://github.com/supunsarachitha/MapleNotes/compare/v1.6.0...v1.7.0
[1.6.0]: https://github.com/supunsarachitha/MapleNotes/compare/v1.5.0...v1.6.0
[1.5.0]: https://github.com/supunsarachitha/MapleNotes/compare/v1.4.0...v1.5.0
[1.4.0]: https://github.com/supunsarachitha/MapleNotes/compare/1.3.1...v1.4.0
[1.3.1]: https://github.com/supunsarachitha/MapleNotes/compare/1.3.0...1.3.1
[1.3.0]: https://github.com/supunsarachitha/MapleNotes/compare/1.2.1...1.3.0
[1.2.1]: https://github.com/supunsarachitha/MapleNotes/compare/1.2.0...1.2.1
[1.2.0]: https://github.com/supunsarachitha/MapleNotes/compare/1.1.0...1.2.0
[1.1.0]: https://github.com/supunsarachitha/MapleNotes/compare/1.0...1.1.0
[1.0.0]: https://github.com/supunsarachitha/MapleNotes/releases/tag/1.0
