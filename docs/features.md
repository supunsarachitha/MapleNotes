# Features

Everything Maple Notes does, feature by feature. The in-app Help explains how to use each one.

- **Timeline feed.** Newest notes first, a round + button (bottom right, or N) that opens the editor full screen, pinned notes above the feed, and infinite
  scroll that stays stable while new notes arrive. Pictures, players and link previews load as they come into view,
  so a long timeline with thousands of notes and files opens as quickly as a short one.
- **Full note lifecycle.** Create, edit inline (optionally with a double-tap, always with the cursor at the end), pin,
  label, archive (and restore), print (or save as PDF), and delete into a trash that keeps notes for 30 days (or 7, 14,
  90 days, a year, or until you empty it), with Undo; or, with the trash off, delete for good after confirming.
  Leaving a note you have not saved (Back, a link, closing the tab) asks first, so a draft is never lost by accident.
  Optionally, a note opened for writing on Home starts with the current time on its own line (a new note), or gets a
  blank line and the time at its end (an edit), for a log with times; the time is left out if nothing is written.
- **Reminders.** Ask to be reminded of a note or quick note, once or every day, week or month. Reminders arrive as
  notifications on every device where you turn them on, even when the app is closed (on iPhone and iPad, once it is on
  the Home Screen), and a Reminders page lists what is coming up. The server sends them itself (Web Push), with no
  third-party account to set up.
- **Titles and dates.** Optionally give notes, and quick notes too, a title, which can start with today's date in the
  format you choose.
- **Todo lists.** A Todo tab for checklists: add items, tick them off (ticked items move to the bottom), drag them
  into order (or move them with the arrow keys), edit them all at once as Markdown, rename, pin and archive lists.
- **Quick notes.** A scratchpad tab for short notes that stay out of your timeline, written with the same round + button
  (or N) as Home; move one to Home when it is worth keeping.
- **Daily notes.** Optionally, today's note at the top of Home, titled with the date and saved when you first write.
  Optionally, a note of yours serves as the template each new day's note starts with.
- **Habit tracker.** Optionally, a Habits tab: tick off the days you keep each habit, and follow your progress in a
  chart of weeks or months, with streaks, and in a month calendar.
- **Budgets.** Optionally, a Budgets tab for projects with a budget, such as a renovation, a trip or a month of
  groceries. Add what you expect to pay and what you have paid (with a receipt photo if you like), and Maple Notes
  forecasts the final cost: from your plan when costs are expected, with an allowance for surprises you choose per
  project, or from your spending pace otherwise. It says early when a project is heading over, when the money runs
  out and what to trim. An expected cost can be paid in parts, and only what's left of it is forecast. Costs can be
  grouped in categories, each with its share of the budget. One currency
  for the whole account; nothing is converted.
- **Link previews.** Optionally, the title and description of links in your notes. Off by default: the server fetches
  the pages, so it sees the links.
- **Calendar.** A month calendar in the side menu marks the days you wrote on; choose a day to see its notes.
- **Your choice of features.** Each account turns titles, todo lists, quick notes, daily notes, the calendar, the
  habit tracker, budgets, the mood tracker, stickers, the archive, the Tags page, labels, the trash and Help in the side
  menu on or off in Settings, on
  every device at once.
  Turning a feature off hides it and deletes nothing. Settings is organised in sections (Account, Appearance, Side
  menu, Writing, Notes & files, Notifications, Budgets (while Budgets is on), Labels, Backup & data, Privacy & security,
  Administration for administrators, and About), each
  with its own address. **Search settings** at the top of the list finds a setting by its name or a related word (dark,
  2FA, export, currency), opens its section and highlights it.
- **Markdown and tags.** GitHub-flavoured Markdown (task lists you tick in place, tables, code), with a formatting toolbar and shortcuts
  in the editor, and clickable `#tags`, including
  nested tags such as `#work/meetings`. A Tags page lists them all, nested, with counts, a filter and two orders.
  Optionally, your existing tags are suggested while you type one.
  Optionally, editing a note, or clicking into the Today box, opens the full screen editor (Settings → Writing →
  Editing).
- **Labels.** Optionally, coloured labels you put on notes and todo lists by hand, in ten colours, listed in the side
  menu with their notes. A label can keep its notes out of Home and Quick notes, so they show only on the label's page.
  Default labels can be put on every new note written with Home's + button (and taken off one before posting).
  With end-to-end encryption their names are encrypted too.
- **Attachments.** Images, video, audio and any other file, added by file picker, paste or drag-and-drop, with
  upload progress. Images keep their shape on any screen and open in a full-screen viewer (pinch or double-tap to
  zoom in, drag to look around); audio and video play inline, and video can be skipped to any point. Optionally, photos are shrunk in the browser before they upload (with
  the Large size, at most 2560 pixels on the longest side, as WebP where the browser can save it and as JPEG where it
  cannot), often to a tenth of the size. Animated pictures upload as they are.
- **Search.** Finds text in your notes, including encrypted ones. With end-to-end encryption, search runs in your
  browser.
- **Encryption, chosen per account.**
  - The database is always encrypted.
  - **Encrypted at rest** (the default): each account's notes and files are also encrypted with its own key, which
    the server holds.
  - **Off**: only the database encryption for notes. Attached files are still encrypted on disk, with a key derived
    from the master key, since they live outside the database.
  - **End-to-end**: your browser encrypts notes, tags, label names, file names and files with a key only you hold. The server
    stores ciphertext it cannot read, and a recovery key lets you reset a forgotten password.
  - Changing mode converts existing notes and files safely, resuming if it is interrupted.
- **Export and restore.** Download everything, decrypted, as a ZIP of Markdown, plain text or JSON files, in flat or
  year/month/day folders, with attachments linked by relative path. Restore such an export into any account, even on
  another server: notes keep their dates, pins, archive state, kind, labels and files, and notes you already have are
  skipped. The same exports restore in [Falcon Notes](#falcon-notes-the-offline-android-app), the offline Android
  app, and its backups restore here.
  Single Markdown, text and JSON files can be added too. With end-to-end encryption, your browser does both. To
  start over, an account can delete all of its notes and files at once and keep its sign-in and settings.
- **Storage at a glance.** Settings shows how much your notes and files take; administrators see the server's totals
  and free disk space, never another person's usage, and can compact the database to give the space deleted notes
  leave behind back to the disk.
- **Storage limit.** Optionally, administrators set how much each account can store, notes and files together. Each
  account sees its own usage against it; anything that would pass it is refused, and nothing already stored is lost.
- **Help built in.** A user guide in the app explains every feature, and works offline.
- **Accounts.** Multiple users with secure authentication, each with a display name of their choice, and optional
  two-factor sign-in with an authenticator app and single-use recovery codes. Passkeys sign in with a fingerprint,
  face or device PIN instead of the password, and on most current devices also unlock end-to-end notes. Settings
  lists every signed-in browser and device, each of which can be signed out on its own. Exporting everything, administrator changes
  and changes to the second sign-in step ask the person to confirm it is them (password, code or passkey) unless they
  did in the last ten minutes, so a session left open is not enough on its own. The first account becomes the
  administrator, who can give the app its own name and icon, open registration, limit each account's storage, choose
  how long devices stay signed in (30 to 400 days), require two-factor sign-in or a passkey for administrators or for
  everyone, disable or remove accounts, turn off two-factor sign-in for someone who lost their phone, and appoint other
  administrators. An audit log shows sign-ins (made and refused, by password
  or passkey), changes people make to their own password, two-factor sign-in, passkeys, recovery key and encryption,
  and what administrators changed, for 180 days. Its entries are hash-chained under a key derived from the master key,
  so an edit or deletion made directly in the database shows up when an administrator presses **Check the log**, and
  they can also be written to standard output for a log collector. Administrators never see anyone's notes.
- **Nightly backup of the whole server.** Administrators can have every account's notes and files, the settings and
  the audit log copied every night to a folder that Docker mounts, such as a shared folder on a NAS (Settings →
  Administration → **Backup to a folder**). Each copy is one archive with a SHA-256 list, read back and checked after
  writing; 7 daily, 4 weekly and 12 monthly copies are kept, and only files Maple Notes wrote are ever deleted.
  **Check folder**, **Back up now** and **Stop** are on the card, with the last good copy and the next run. When
  backups fail twice or for 36 hours, administrators see a banner and get a notification. The master key is never in a
  copy. See [Backups](backups.md#nightly-backup-to-a-folder).
- **Checkable releases.** Each release publishes a signed list of the web app's file hashes, and a script checks
  that an instance serves exactly those files; Settings → About runs a quick version of the check in the browser.
- **Mobile first.** Responsive design, keyboard shortcuts, and accessible menus and dialogs.
- **Install it as an app.** Add Maple Notes to your phone's home screen, or install it on your computer, and it opens
  in its own window, with the app's name and icon (or the ones an administrator chose).
- **Read, search and write offline.** On a device where you stay signed in, the app keeps every note, todo list, quick
  note, habit and budget on the device (text only, kept up to date in the background), so it opens without a
  connection and shows and searches all of them, still encrypted on the device for end-to-end accounts; a switch in
  Settings → Notes & files turns this off for the device. Such a device also opens at once online: lists, searches,
  the calendar, tags and labels show the copy straight away and update from the server a moment later. Saving is
  instant: every change is kept on the device at once and sent in the background, marked "Not saved yet" until the
  server has it, so offline changes are saved when the server can be reached again; an edit made offline never
  overwrites a newer one made elsewhere, it is saved as a separate note instead. Pinning, archiving, moving to the trash and
  restoring work offline too: the lists change at once and the change is saved later, in the order made (the most
  recent change wins). Signing out deletes them. It also opens offline
  on a network that hangs (a VPN or private DNS left on, Wi-Fi without internet) and when a proxy such as Cloudflare
  answers with an error or its sign-in page.
- **Appearance.** Light or dark (or follow your device), seven accent colours, the size of note text, the side menu's
  order (drag or arrows) and text size, the first day of the week, and the time zone (each device's own, or one for
  all), chosen in Settings and applied on every device.
- **Moods.** Notes and quick notes can carry a mood — Awful, Bad, Okay, Good or Great — shown as a smiley on the card.
  Turn on **Mood tracker** in Settings → Writing, then pick one in the composer. In end-to-end mode the mood is
  encrypted with the note. Exports and backups carry it.
- **Stickers.** Add sticker packs in Settings → Writing: ZIP files of pictures kept on this device. Put a sticker on a
  note from the sticker picker in the composer; it uploads as a picture attachment, so it stays on the note and across
  devices. Exports and restores carry stickers, and are compatible with Falcon Notes.
- **Small and hardened.** One container: non-root, read-only root filesystem, built-in health check.

| Mobile | Todo lists | Settings |
|---|---|---|
| ![Mobile View](screenshots/mobile-view.png) | ![Todo lists, with handles to drag items into order](screenshots/todo.png) | ![Settings → Appearance: theme, accent colour, week start, time zone and text sizes](screenshots/settings.png) |

| Habit tracker |
|---|
| ![Habit tracker: the last seven days to tick for each habit, and the share of days done per week](screenshots/habits.png) |

Dark mode: [screenshot](screenshots/home-feed-dark.png).

## Falcon Notes: the offline Android app

[Falcon Notes](https://supunsarachitha.github.io/FalconNotes/) is the offline companion of Maple Notes: an Android app
([source](https://github.com/supunsarachitha/FalconNotes)) with the same timeline, todo lists, daily notes
and habit tracker, based on Maple Notes 1.8.0. It needs no server, no account and no internet permission, and keeps
everything on the device, always encrypted.

The two do not sync, but each restores the other's backups. Export in one, under **Settings → Backup & data**, and
restore the ZIP in the other: notes keep their dates, pins, archive state, kind and files, and notes that are already
there are skipped. Labels do not move between the two yet: Falcon Notes' backups do not carry them, and it leaves out
the labels in a Maple Notes backup.

---

[← Back to the README](../README.md#documentation)
