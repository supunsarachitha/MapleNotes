# Upgrading

How to move to a new version, and what changed for each one, newest first.

- [How to upgrade](#how-to-upgrade)
- [Notes for each version](#notes-for-each-version)

## How to upgrade

With Docker Compose, in the cloned folder:

```sh
git pull
docker compose up -d --build
```

With a Portainer stack, open the stack and choose **Update the stack**: the stacks pull the newest image on every
deploy. With `docker run`, pull `ghcr.io/supunsarachitha/maplenotes:latest`, remove the container and start it again
with the same command; the data volume keeps everything.

Database migrations run automatically at startup, after an automatic backup.

## Notes for each version

### From 1.34 to 1.35

Nothing to do: there are no migrations, new tables, settings, preferences or endpoints, and nothing changed for API
clients. On a device where you stay signed in, saving is now instant and changes are sent to the server in the
background ("Not saved yet" shows until the server has them). Open the app once while online after updating so the
new service worker installs; it deletes its old copies of recently read lists, and offline reading then comes from
the copy of every note kept on the device. The archive and the trash need a connection. If the new version does not
start, go back to `ghcr.io/supunsarachitha/maplenotes:v1.34.1` and open an issue.

### From 1.34.0 to 1.34.1

Nothing to do: there are no migrations, new tables, settings or API changes. The container image now runs on Ubuntu
26.04 (OpenSSL 3.5) instead of Ubuntu 24.04; the data volume, the key volume and the stack files stay as they are. If
the new version does not start, go back to `ghcr.io/supunsarachitha/maplenotes:v1.34.0` and open an issue.

### From 1.33 to 1.34

Nothing to do: there are no migrations, new tables, settings or API changes. Both changes are in the web app: a device
that keeps every note offline now opens with its copy at once, and pinning, archiving, moving to the trash and
restoring work offline. Open the app once while online after updating so the new version is saved for offline use.

### From 1.32 to 1.33

Nothing to do: there are no migrations or new tables. One new account preference, `stampTimeOnOpen` (off by default),
is returned and accepted by the preferences API; clients that do not send it keep the default. Turn it on in
**Settings → Writing → Add the time when a note opens** to have Home notes start with the current time.

### From 1.32.0 to 1.32.1

Nothing to do: there are no migrations, new settings or API changes. **Back up now** no longer shows "Could not start
the backup." when the backup has started.

### From 1.31 to 1.32

Nothing to do: there are no migrations, and the backup state is kept in the existing instance settings. The nightly
backup to a folder is optional and stays off until you set `MAPLE_BACKUP_DIR` and mount a folder there (for a NAS, an
SMB share as a `cifs` volume; the commented lines in the Portainer stack and `docker-compose.yml` show how, see
[Backups](backups.md)). Then turn it on in Settings → Administration → **Backup to a folder**. For API clients: new
administrator endpoints under `/api/v1/admin/backup`, and the status reply has a `backupProblem` field for
administrators.

### From 1.31.2 to 1.31.3

Nothing to do: there are no migrations, new settings or API changes. The sign-in page no longer floods the server
with passkey requests when the quiet passkey request fails at once (for example when the app is opened by IP address).

### From 1.31.1 to 1.31.2

Nothing to do: there are no migrations, new settings or API changes. On phones the system bars now take the page
background instead of the accent colour; an installed app picks up the new colour from its manifest when the browser
refreshes it.

### From 1.31.0 to 1.31.1

Nothing to do: there are no migrations or new settings. Saving offline on a network that hangs no longer spins. For
API clients, `POST /api/v1/notes` takes an optional `id` (UUID version 7); sending an ID the account already has
returns that note instead of creating another. Requests without `id` behave as before.

### From 1.30 to 1.31

Nothing to do: there are no migrations or new account settings. Devices signed in with **Keep me signed in** now keep
every active note for offline use (a switch per device in Settings → Notes & files → Offline). For API clients there
are two new read endpoints, `GET /api/v1/notes/versions` and `POST /api/v1/notes/batch`; nothing existing changed.

### From 1.29 to 1.30

Nothing to do: there are no migrations, new settings or new endpoints, and nothing changed for API clients. Settings
has a search box, pictures can be zoomed, and the app opens offline on a network that hangs or behind a proxy's error
page (open it online once after updating so the new offline copy is saved).

### From 1.28 to 1.29

Nothing to do: there are no migrations, new settings or new endpoints, and nothing changed for API clients. Quick
notes are written with the same round + button as Home (or N) instead of the box at the top.

### From 1.28.0 to 1.28.1

Nothing to do: there are no migrations, new settings or new endpoints, and nothing changed for API clients. Note
cards keep the line breaks you type.

### From 1.27 to 1.28

Nothing to do: there are no migrations, new settings or new endpoints, and nothing changed for API clients. The
editor's toolbar has more tools.

### From 1.26 to 1.27

Nothing to do: there are no migrations, new settings or new endpoints, and nothing changed for API clients. The top
bar shows today's date in place of the Online/Offline badge.

### From 1.26.1 to 1.26.2

Nothing to do: there are no migrations, new settings or new endpoints, and nothing changed for API clients. Notes
written offline in quick succession are always sent in the order they were written.

### From 1.26.0 to 1.26.1

Nothing to do: there are no migrations, new settings or new endpoints, and nothing changed for API clients. On
phones, the full-screen editor now stays above the on-screen keyboard, so its Post/Save button is visible while
typing.

### From 1.25 to 1.26

Nothing to do: there are no migrations and no new tables. Settings → Labels can now choose labels that every note
written with Home's + button starts with; nothing changes until a user picks some. For API clients: `POST
/api/v1/notes` accepts `labelIds` (the account's labels, at most 20), and preferences gained `defaultLabels` (label IDs
separated by commas, empty by default), which accounts that have never saved it read as empty.

### From 1.24 to 1.25

Nothing to do: there are no migrations, new settings or new endpoints, and nothing changed for API clients. Home's
writing stats are thinner, and the New note box on Home is replaced by a round + button at the bottom right (or N) that
opens the editor full screen; closing it keeps the draft.

### From 1.24.2 to 1.24.3

Nothing to do: there are no migrations, new settings or new endpoints, and nothing changed for API clients. Passkey
errors now say what went wrong, and a passkey whose password manager cannot unlock end-to-end notes (Bitwarden's
extension, for example) is reported as sign-in only. A refused passkey sign-in records its exact reason in the audit
log.

### From 1.24.1 to 1.24.2

Nothing to do on the server. On each device that should work offline, open the app once on a good connection and keep
it open for a few seconds, so the new offline copy is saved in full. If that update cannot download every file, the app
keeps the copy it already has and tries again on the next visit.

### From 1.24.0 to 1.24.1

Nothing to do: there are no migrations and no new settings. This release fixes two security issues (see the CHANGELOG)
and makes the app load less code before the first screen. One API change: registering a push endpoint that another
account already uses with different browser keys now answers 409 instead of moving it; the web app shows the message.

### From 1.23 to 1.24

Nothing to do: there are no server changes, migrations or new settings. Budget projects can now hold category shares
and payments linked to an expected cost (indented `id:` and `towards:` lines in the project's note). Projects made with
1.23 open unchanged. A project that uses these links, opened in 1.23, keeps the lines as details text and counts the
whole estimate of each expected cost again.

### From 1.22 to 1.23

Nothing to do: there are no migrations and no new tables. The new Budgets tab is off until each user turns it on with
its eye in Settings → Side menu. Budget projects are notes of the new kind `Budget`, so they are encrypted, exported
(under `budgets/`), restored and trashed like other notes. Like habits, they are left out of the timeline, the tag and
label counts and the calendar unless a request asks for `kind=budget`. Three new preferences (`budgets`,
`budgetCurrency`, `budgetSurprisePercent`) take their defaults on accounts that have never saved them. An export that
contains budget projects needs 1.23 or later to restore them as budgets.

### From 1.21 to 1.22

Nothing to do for most installations: everyone stays signed in, and the new rules are off until an administrator turns
them on. The migrations add a `Sessions` table, a `KnownDevices` table, an `AuditChainAnchor` table and a `Hash` column
on the audit log. Each session from before the upgrade keeps working and gets a server record on its first request; its
90 days (`MAPLE_SESSION_MAX_DAYS`) count from then, and it is asked to confirm once (password, code or passkey) before
an export, an administrator action or a second-factor change. Such sessions raise no new-device notice. Attachment
files of accounts with encryption off are encrypted by a background migration after the start; it resumes after a
restart. Audit entries from before the upgrade are not covered by the new hash chain and age out after 180 days.

New settings: **Require two-factor sign-in or a passkey for** in Settings → Administration (Nobody by default), and
the optional `MAPLE_SESSION_MAX_DAYS` (default 90) and `MAPLE_AUDIT_STDOUT` environment variables. If you deploy with
`deploy/portainer-stack-npm.yml`, set the new stack variables `NPM_NETWORK` and `MAPLE_TRUSTED_PROXIES` and point the
Proxy Host at `maple-notes`, port 8080; with `deploy/portainer-stack-https.yml`, set `MAPLE_HOSTNAME` to the address
Caddy should serve.

For API clients: protected actions answer 403 with `code: "confirmation_required"` until `POST /api/v1/auth/confirm`
succeeds, and accounts the second-factor rule covers get 403 `second_factor_enrolment_required` until they set one up.
New endpoints: `GET /api/v1/auth/sessions`, `DELETE /api/v1/auth/sessions/{id}`, `GET /api/v1/auth/confirm`,
`POST /api/v1/auth/confirm/passkey-options`, `GET /api/v1/auth/sign-in-notices`,
`POST /api/v1/auth/sign-in-notices/{id}/dismiss` and `GET /api/v1/admin/audit/verify`. Nothing was removed.

### From 1.20 to 1.21

Nothing to do: no migration and no new settings. Ticking a todo item now moves it to the bottom of its list (and saves
that order); lists that already exist keep their order until items are ticked. Nothing changed for API clients.

### From 1.19 to 1.20

Nothing to do. The migration adds `NoteReminders` and `PushSubscriptions` tables, empty until someone sets a reminder
or turns notifications on. Notifications need the app on HTTPS (or `localhost`), like passkeys, and the server must be
able to reach the browsers' push services on the internet (Google, Apple, Mozilla, Microsoft) over HTTPS. Optionally set
`MAPLE_PUSH_CONTACT` to a `mailto:` or `https:` address those services can use to reach you.

For API clients: new `PUT`/`DELETE /api/v1/notes/{id}/reminder`, `GET /api/v1/reminders`, `GET /api/v1/push/key` and
`/api/v1/account/push-subscriptions`; the side menu order may include `reminders`. Nothing was removed or changed in a
way that breaks existing clients.

### From 1.18 to 1.19

Nothing to do. The migration adds an `AuditEntries` table; the audit log starts empty and fills from the first
sign-in after the upgrade. Accounts keep using each device's time zone until their owners choose one.

For API clients: preferences gain `timeZone` (an IANA name, or empty for Automatic), and administrators get
`GET /api/v1/admin/audit`. Nothing was removed or changed in a way that breaks existing clients.

### From 1.17 to 1.18

Nothing to do. 1.18.2's migration adds a `Passkeys` table, empty until someone adds a passkey; nothing else in the
database changes. Accounts keep a 30-day trash and medium note text until their owners choose otherwise. Passkeys work
only over HTTPS at the address they were added on (or on `localhost`), so add them at the address you normally use.

For API clients: preferences gained `openFullScreen` (1.18.0), `noteTextSize` and `trashDays` (1.18.2). 1.18.2 adds
`/api/v1/account/passkeys` and `/api/v1/auth/passkey/options` and `/login` (see docs/e2ee-spec.md §6a for passkeys that
unlock end-to-end notes). Nothing was removed or changed in a way that breaks existing clients.

### From 1.16 to 1.17

Nothing to do. The migration adds a mood to each note (none for existing notes) and a sticker flag to each attachment
(off for existing files). Version 1.16.1 changed only dependencies, and 1.17.1 changed only the security headers of the
optional API reference (`MAPLE_API_DOCS=true`).

For API clients: notes gained `mood` and `encryptedMood` (an end-to-end note's mood, encrypted by the browser),
attachments gained `isSticker`, an upload marks a sticker with a `sticker` form field sent before the file, and
preferences gained `moodTracker` and `stickers`.

### From 1.15 to 1.16

Nothing to do. The migration adds a setting to each label, off for every existing label, so no note moves until its
owner chooses to hide a label's notes. For API clients: labels gained `hideNotes`, which `POST` and
`PUT /api/v1/labels` accept, and the feed and pinned lists leave out notes and quick notes with such a label while the
account has labels turned on.

### From 1.12 to 1.15

Nothing to do. On devices that keep notes for offline reading, new notes and edits made offline are now kept and saved
later.

For API clients: `PUT /api/v1/notes/{id}` takes an optional `expectedUpdatedAtUtc`, the note's `updatedAtUtc` as the
client last saw it. When it is given and the note has been edited since, the request fails with 409 and changes
nothing. Requests without it behave as before. `GET` and `PUT /api/v1/admin/settings` gained `sessionDays` (1 to 400;
left out of a `PUT`, it goes back to 30).

The migration adds the columns for two-factor sign-in, which stays off until an account turns it on. A client that
signs in to such an account gets 401 with `twoFactorRequired: true` after the right password, and sends the same
`POST /api/v1/auth/login` again with `twoFactorCode`; `POST /api/v1/auth/recovery/reset` works the same way. The
account gained `twoFactorEnabled`, `/api/v1/account/two-factor` is new, the admin account list gained
`twoFactorEnabled` and `PATCH /api/v1/admin/users/{id}` takes `turnOffTwoFactor`. Preferences gained
`dailyNoteTemplate`, the ID of the note new daily notes start with (empty for none).

### From 1.11 to 1.12

Nothing to do. Every account's browser now registers the service worker (`/sw.js`), which keeps the app and the notes
read recently for offline reading, but only for sessions started with "keep me signed in". Behind a proxy or CDN, make
sure `/sw.js` is not cached for long, as with `index.html`.

For API clients: `GET /api/v1/auth/status` gained `sessionPersistent`.

### From 1.10 to 1.11

Nothing to do. The migration adds the sealed mode record of end-to-end accounts. End-to-end accounts need nothing; an
account that was leaving end-to-end encryption when it was upgraded stops until its owner chooses the new mode again in
Settings. The app can now be installed from the browser.

For API clients: `POST /api/v1/account/e2ee` and, for accounts with an end-to-end key, `PUT /api/v1/account/encryption`
take a sealed `modeRecord`, the account gained `endToEndModeRecord`, and `GET /manifest.webmanifest` is new.

### From 1.9 to 1.10

Nothing to do. Accounts that shrink photos keep today's size (Large) until they choose another in Settings → Notes & files.
For API clients, preferences gained `photoSize` (`Large`, `Medium` or `Small`).

### From 1.8 to 1.9

Nothing to do. Exports now list each note's labels by name, and the manifest lists the labels' colours (manifest
version 3); restoring such an export into Maple Notes 1.8 brings the notes back without their labels. Help stays in the
side menu until an account hides it in Settings → Side menu.

For API clients: `POST /api/v1/notes/import` takes `labelIds`, preferences gained `helpMenu`, and an account with
end-to-end label names (but no end-to-end notes or files) is now exported by the browser: `GET /api/v1/export` answers
409 for it.

### From 1.7 to 1.8

Nothing to do. The migration adds the trash, labels and an index that makes long lists faster. The trash is on for
every account, so deleting now keeps notes for 30 days (they count towards storage until then); turning the trash off
in Settings → Notes & files deletes at once, as before. Labels and tag suggestions stay off until an account turns them on,
and the side menu keeps its usual order.

For API clients: notes gained `labelIds` and `trashedAtUtc`; lists take `state=trash` and `label`; `PATCH
/api/v1/notes/{id}` takes `isTrashed` and `labelIds`; `DELETE /api/v1/notes/{id}` still deletes for good, and `DELETE
/api/v1/notes/trash` empties the trash. Labels are managed at `/api/v1/labels`. Preferences gained `tagSuggestions`,
`labels`, `trash` and `menuOrder`, and conversion batches gained `labels`.

<details>
<summary>Older versions</summary>

**From 1.6 to 1.7.** Nothing to do: titles on quick notes and double-tap to edit stay off until an account turns them
on. For API clients, preferences gained `quickNoteTitles` and `doubleTapToEdit`.

**From 1.5 to 1.6.** Nothing to do: the app keeps its name and icon until an administrator changes them, and every
new setting starts as before. For API clients: the sign-in status gained `branding`, and `version` for signed-in
users; `GET`/`PUT /api/v1/admin/settings` gained `appName` (a `PUT` without it goes back to "Maple Notes");
preferences gained `archive`, `tags`, `menuTextSize` and `weekStart`; and `GET /api/v1/branding/icon`,
`PUT`/`DELETE /api/v1/admin/branding/icon` and `PUT /api/v1/account/display-name` are new.

**From 1.4 to 1.5.** Nothing to do.

**From 1.3 to 1.4.** Nothing to do. There is no storage limit until an administrator sets one, and photo shrinking is
off until an account turns it on. For API clients: `GET`/`PUT /api/v1/admin/settings` gained `storageQuotaMb` (a `PUT`
without it removes the limit); `GET /api/v1/account/storage` gained `quotaBytes`; preferences gained `shrinkPhotos`;
`DELETE /api/v1/account/content` and `POST /api/v1/admin/storage/compact` are new; and uploads and note writes answer
HTTP 507 when they do not fit in an account's storage limit.

**From 1.2 to 1.3.** Nothing to do. The habit tracker is off for every account until it is turned on in Settings →
Side menu. Habits are notes of a new kind, so exports file them under `habits/`; restoring such an export into Maple
Notes 1.2 brings habits back as ordinary notes. The API gained the kind `habit` and the preference `habitTracker`.
Without a `kind`, tag and calendar counts leave habits out.

**From 1.1 to 1.2.** Nothing to do. Existing notes stay in the timeline, and every account starts with todo lists
and quick notes turned on, and titles and daily notes off. Exports now record each note's kind and daily date
(manifest version 2), and file todo lists and quick notes in their own folders. The API only gained fields and
endpoints.

**From 1.0 to 1.1:**

- **Sign-in changed.** Browsers no longer send passwords; they send a key derived from the password. The next time
  each account signs in (or confirms its password in Settings), the browser sends the password one last time so the
  server can switch the account over. Nothing else is needed, and existing sessions stay signed in.
- **Encryption settings** now offer three modes. Accounts keep their current protection: encryption at rest stays on,
  or stays off.
- **API clients** that signed in with a username and password must follow the new sign-in protocol
  ([docs/e2ee-spec.md](e2ee-spec.md#1-password-derived-keys-every-account)), and the encryption endpoint takes a
  mode instead of on/off. See the [changelog](../CHANGELOG.md).

</details>

---

[← Back to the README](../README.md#documentation)
