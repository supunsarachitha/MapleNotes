<p align="center">
  <img src="src/maple-web/public/favicon.svg" width="72" height="72" alt="Maple Notes logo">
</p>

<h1 align="center">Maple Notes</h1>

<p align="center">
  A self-hosted place for quick notes, encrypted at rest or end to end.<br>
  Timeline feed · todo lists · daily notes · habit tracker · budgets · moods and stickers · Markdown and #tags · attachments · export and restore · one Docker container.
</p>

<p align="center">
  <a href="https://github.com/supunsarachitha/MapleNotes/actions/workflows/ci.yml"><img src="https://github.com/supunsarachitha/MapleNotes/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="CHANGELOG.md"><img src="https://img.shields.io/github/v/tag/supunsarachitha/MapleNotes?label=release&sort=semver" alt="Latest release"></a>
  <img src="https://img.shields.io/badge/.NET-10%20LTS-512BD4" alt=".NET 10 LTS">
  <img src="https://img.shields.io/badge/license-PolyForm%20Noncommercial-8f1d21" alt="License: PolyForm Noncommercial 1.0.0">
</p>

<p align="center">
  <a href="https://supunsarachitha.github.io/MapleNotes/"><b>Website</b></a> ·
  <a href="https://maplenotes.onrender.com/"><b>Live demo</b></a> ·
  <a href="https://supunsarachitha.github.io/FalconNotes/"><b>Falcon Notes for Android</b></a> ·
  <a href="https://buymeacoffee.com/jkhy9gtjs"><b>Buy me a coffee</b></a>
</p>

![Home Feed](docs/screenshots/home-feed.png)

## Features

- **Timeline feed.** Newest notes first, a round + button (bottom right, or N) that opens the editor full screen, pinned notes above the feed, and infinite
  scroll that stays stable while new notes arrive. Pictures, players and link previews load as they come into view,
  so a long timeline with thousands of notes and files opens as quickly as a short one.
- **Full note lifecycle.** Create, edit inline (optionally with a double-tap, always with the cursor at the end), pin,
  label, archive (and restore), print (or save as PDF), and delete into a trash that keeps notes for 30 days (or 7, 14,
  90 days, a year, or until you empty it), with Undo; or, with the trash off, delete for good after confirming.
  Leaving a note you have not saved (Back, a link, closing the tab) asks first, so a draft is never lost by accident.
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
  out and what to trim. An expected cost can be paid in parts, and only what's left of it is forecast. One currency
  for the whole account; nothing is converted.
- **Link previews.** Optionally, the title and description of links in your notes. Off by default: the server fetches
  the pages, so it sees the links.
- **Calendar.** A month calendar in the side menu marks the days you wrote on; choose a day to see its notes.
- **Your choice of features.** Each account turns titles, todo lists, quick notes, daily notes, the calendar, the
  habit tracker, budgets, the archive, the Tags page, labels, the trash and Help in the side menu on or off in Settings, on
  every device at once.
  Turning a feature off hides it and deletes nothing. Settings is organised in sections (Account, Appearance, Side
  menu, Writing, Notes & files, Budgets (while Budgets is on), Labels, Backup & data, Privacy & security, and Administration for administrators), each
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
- **Checkable releases.** Each release publishes a signed list of the web app's file hashes, and a script checks
  that an instance serves exactly those files; Settings → About runs a quick version of the check in the browser.
- **Mobile first.** Responsive design, keyboard shortcuts, and accessible menus and dialogs.
- **Install it as an app.** Add Maple Notes to your phone's home screen, or install it on your computer, and it opens
  in its own window, with the app's name and icon (or the ones an administrator chose).
- **Read, search and write offline.** On a device where you stay signed in, the app keeps every note, todo list, quick
  note, habit and budget on the device (text only, kept up to date in the background), so it opens without a
  connection and shows and searches all of them, still encrypted on the device for end-to-end accounts; a switch in
  Settings → Notes & files turns this off for the device. New notes and edits made offline are
  kept on the device and saved when the server can be reached again; an edit never overwrites a newer one made
  elsewhere, it is saved as a separate note instead. Signing out deletes them. It also opens offline on a network that
  hangs (a VPN or private DNS left on, Wi-Fi without internet) and when a proxy such as Cloudflare answers with an
  error or its sign-in page.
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
| ![Mobile View](docs/screenshots/mobile-view.png) | ![Todo lists, with handles to drag items into order](docs/screenshots/todo.png) | ![Settings → Appearance: theme, accent colour, week start, time zone and text sizes](docs/screenshots/settings.png) |

| Habit tracker |
|---|
| ![Habit tracker: the last seven days to tick for each habit, and the share of days done per week](docs/screenshots/habits.png) |

Dark mode: [screenshot](docs/screenshots/home-feed-dark.png).

## Quick start

You need Docker. Maple Notes listens on port 8080 inside the container. Open it at `http://localhost:8080` (or the `MAPLE_PORT` you set) on the server
itself; from any other device it needs HTTPS, because browsers only allow its in-page encryption on HTTPS or
`localhost` (see [Reverse proxy](#reverse-proxy-and-https)).

### The master key

Before its first start, Maple Notes needs one secret: the master key. It encrypts the database, the account keys the
server holds and the keys that sign sessions. It is 32 random bytes written as base64 (44 characters, ending in `=`),
and Maple Notes refuses to start with anything else. Either command prints a new one:

```sh
# Anywhere Docker runs, Windows included
docker run --rm ghcr.io/supunsarachitha/maplenotes:latest generate-key

# Linux or macOS
openssl rand -base64 32
```

Give it to Maple Notes as `MAPLE_MASTER_KEY`: in `.env` with Docker Compose, or with `-e` for `docker run`. To keep it
out of the environment, put it in a file and set `MAPLE_MASTER_KEY_FILE` to that file's path instead (a Docker
secret, for example). The [Portainer stacks](#portainer) do that for you: they create the key on first start, in a
volume of its own.

> [!IMPORTANT]
> **Create the key once and never change it:** a different key cannot open the data that already exists.
> **Keep a copy somewhere safe, such as a password manager, apart from your backups.** Without the key, your data
> cannot be recovered, by you or by anyone else.

### Docker Compose (recommended)

```sh
git clone https://github.com/supunsarachitha/MapleNotes.git
cd MapleNotes
cp .env.example .env

# Create the master key (see above) and put it in .env after MAPLE_MASTER_KEY=
openssl rand -base64 32

docker compose up -d --build
```

Open <http://localhost:8080> and create the first account. It becomes the administrator.

The repository's `docker-compose.yml`, in full:

```yaml
# Maple Notes: docker compose setup.
#
#   1. cp .env.example .env
#   2. Generate a master key (openssl rand -base64 32) and put it in .env as MAPLE_MASTER_KEY.
#      Losing this key means losing all data: back it up separately from the data volume.
#   3. docker compose up -d --build     then open http://localhost:8080
#
# All settings: see "Configuration" in README.md.

services:
  maple-notes:
    build: .
    image: maple-notes:latest
    container_name: maple-notes
    restart: unless-stopped
    ports:
      - "${MAPLE_PORT:-8080}:8080"
    environment:
      MAPLE_MASTER_KEY: ${MAPLE_MASTER_KEY:?Set MAPLE_MASTER_KEY in .env (generate one with openssl rand -base64 32)}
      MAPLE_ALLOW_REGISTRATION: ${MAPLE_ALLOW_REGISTRATION:-false}
      MAPLE_MAX_UPLOAD_MB: ${MAPLE_MAX_UPLOAD_MB:-25}
      MAPLE_DEFAULT_ENCRYPTION: ${MAPLE_DEFAULT_ENCRYPTION:-true}
      MAPLE_TRUSTED_PROXIES: ${MAPLE_TRUSTED_PROXIES:-}
      MAPLE_LINK_PREVIEWS: ${MAPLE_LINK_PREVIEWS:-true}
    volumes:
      - maple-data:/app/data
    # Hardening: read-only root filesystem, no Linux capabilities, no privilege escalation.
    read_only: true
    tmpfs:
      - /tmp
    cap_drop:
      - ALL
    security_opt:
      - no-new-privileges:true

    # Alternative: keep the master key in a Docker secret instead of an environment variable.
    # Remove MAPLE_MASTER_KEY above, uncomment the lines below and the "secrets:" section at the end, and put the
    # key in ./secrets/master.key (readable by UID 1654: chmod 0644, inside a directory only you can open).
    #   environment:
    #     MAPLE_MASTER_KEY_FILE: /run/secrets/maple_master_key
    #   secrets:
    #     - maple_master_key

volumes:
  maple-data:

# secrets:
#   maple_master_key:
#     file: ./secrets/master.key
```

<details>
<summary><code>.env.example</code>, which you copy to <code>.env</code> next to it</summary>

```sh
# Copy to .env and fill in. Never commit .env.

# Root secret for all encryption (database, note content, attachments). REQUIRED.
# Generate with: openssl rand -base64 32
#   or, without OpenSSL (e.g. on Windows): docker run --rm ghcr.io/supunsarachitha/maplenotes:latest generate-key
# Set it once: a different key cannot open the data that already exists.
# LOSING THIS KEY MEANS LOSING ALL DATA. Back it up separately from the data volume.
MAPLE_MASTER_KEY=

# Host port that serves Maple Notes.
MAPLE_PORT=8080

# Let visitors create accounts (the first account can always be created and becomes the administrator).
# Administrators can also change this in Settings.
MAPLE_ALLOW_REGISTRATION=false

# Largest attachment, in megabytes.
MAPLE_MAX_UPLOAD_MB=25

# Encryption at rest for new accounts (each user can change it in Settings).
MAPLE_DEFAULT_ENCRYPTION=true

# Behind a reverse proxy: the proxy's address or network (comma-separated), e.g. 172.18.0.0/16.
MAPLE_TRUSTED_PROXIES=

# Let accounts turn on link previews (each account still decides; off by default for them). When on, the server
# fetches the pages linked from notes. Set to false to keep the server from fetching anything.
MAPLE_LINK_PREVIEWS=true
```

</details>

The image is built from this repository (`build: .`), so keep both files in the cloned folder. To update, see
[Upgrading](#upgrading).

### docker run

With the image this repository publishes (no clone needed):

```sh
# Create the master key (see above) and save it safely.
docker run --rm ghcr.io/supunsarachitha/maplenotes:latest generate-key

docker run -d --name maple-notes \
  -p 8080:8080 \
  -e MAPLE_MASTER_KEY='<your key>' \
  -v maple-data:/app/data \
  --read-only --tmpfs /tmp --cap-drop ALL --security-opt no-new-privileges:true \
  --restart unless-stopped \
  ghcr.io/supunsarachitha/maplenotes:latest
```

To use a Docker secret instead of an environment variable, set `MAPLE_MASTER_KEY_FILE` to the secret's path
(see the commented example in `docker-compose.yml`).

### Checking an image

Every image CI publishes to `ghcr.io/supunsarachitha/maplenotes` is signed with [cosign](https://docs.sigstore.dev/)
without a long-lived key: the signature's certificate names the workflow and the branch or tag that built it, and is
recorded in Sigstore's public transparency log. To check that an image came from this repository's CI (cosign 3 or
later):

```sh
cosign verify ghcr.io/supunsarachitha/maplenotes:latest \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com \
  --certificate-identity-regexp '^https://github\.com/supunsarachitha/MapleNotes/\.github/workflows/ci\.yml@refs/(heads/main|tags/v[0-9.]+)$'
```

Replace `latest` with a release tag such as `v1.22.0` to check a release. The images also carry an SBOM (SPDX) and a
build provenance attestation, which list the packages inside and the exact commit and base images used:

```sh
docker buildx imagetools inspect ghcr.io/supunsarachitha/maplenotes:latest --format '{{ json .SBOM }}'
docker buildx imagetools inspect ghcr.io/supunsarachitha/maplenotes:latest --format '{{ json .Provenance }}'
```

The base images in the `Dockerfile` are pinned by digest, so a release always builds from the same upstream images
until a commit here changes them.

### Checking the web app

With end-to-end encryption your notes are safe from the server, but the browser still loads the app's code from it.
To check that an instance delivers the genuine app, each release on GitHub carries `build-manifest.json`, the SHA-256
hash of every file of the web app, taken from the published image and signed by CI. Every instance serves its own copy
at `/build-manifest.json`. Download the release's manifest and its bundle, check the signature, then compare the
instance's files with it:

```sh
cosign verify-blob build-manifest.json --bundle build-manifest.json.sigstore.json \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com \
  --certificate-identity-regexp '^https://github\.com/supunsarachitha/MapleNotes/\.github/workflows/ci\.yml@refs/tags/v[0-9.]+$'
python3 scripts/verify-instance.py https://notes.example.com --manifest build-manifest.json
```

The script (standard Python 3, no packages) fetches every listed file from the instance, compares the hashes, and
exits with 0 when all match and 1 when any file differs, is missing or is listed by the instance but not the release.
Without `--manifest` it downloads the manifest of the version the instance names from GitHub, without checking the
signature. The build is reproducible: CI builds the web app twice and fails if the hashes differ.

Settings → About also has **Verify this app**, which compares the files the browser loaded with the instance's manifest
and shows the manifest's SHA-256, to compare with the digest GitHub shows for the release's `build-manifest.json`. It
catches files changed on the way, for example by a proxy or an extension, but a server that was taken over can fake
it, since it also delivers that page. Run the script for the real test, from a computer you trust, after an upgrade or
whenever something looks wrong.

### Portainer

Paste this stack into Portainer (**Stacks → Add stack → Web editor**) and deploy it without changes. It pulls the
image that this repository's CI publishes to GitHub's container registry (`ghcr.io/supunsarachitha/maplenotes`, for
amd64 and arm64), so nothing is built on your server. It creates the master key on first start, in its own volume
(`maple-notes-key`), separate from the notes (`maple-notes-data`). It is also in the repository as
[`deploy/portainer-stack.yml`](deploy/portainer-stack.yml).

<details>
<summary>The stack (<code>deploy/portainer-stack.yml</code>)</summary>

```yaml
# Maple Notes: a stack to paste into Portainer (Stacks > Add stack > Web editor) and deploy as is.
#
# - The image comes from GitHub's container registry, published by the repository's CI for every change to main
#   (amd64 and arm64). Nothing is built on your server.
# - On first start, a one-off helper creates the master key in its own volume (maple-notes-key), separate from the
#   notes (maple-notes-data). Later starts reuse it.
# - Open http://localhost:8088 on the server itself and create the first account; it becomes the administrator.
#   From other computers, Maple Notes must be opened over HTTPS: browsers only allow the encryption it does in the page
#   on HTTPS or localhost, so http://<server-ip>:8088 cannot sign anyone in. Put it behind an HTTPS reverse proxy, or
#   use portainer-stack-https.yml (HTTPS by IP address, no domain needed) instead of this stack.
#
# BACK UP THE MASTER KEY right after the first start (it encrypts everything; without it the data is lost):
#   docker run --rm -v maple-notes-key:/key:ro alpine cat /key/master.key
# Keep that copy somewhere else (a password manager), not with backups of maple-notes-data.

services:
  maple-notes-key:
    image: alpine:3
    restart: "no"
    command:
      - sh
      - -c
      - test -s /key/master.key || (umask 022 && head -c 32 /dev/urandom | base64 > /key/master.key.new && mv /key/master.key.new /key/master.key)
    volumes:
      - maple-notes-key:/key

  maple-notes:
    image: ghcr.io/supunsarachitha/maplenotes:latest
    pull_policy: always # fetch the newest image on every deploy (Portainer: "Update the stack" with re-pull)
    container_name: maple-notes
    restart: unless-stopped
    depends_on:
      maple-notes-key:
        condition: service_completed_successfully
    ports:
      - "8088:8080"
    environment:
      MAPLE_MASTER_KEY_FILE: /run/maple-key/master.key
      MAPLE_ALLOW_REGISTRATION: "false"
      MAPLE_MAX_UPLOAD_MB: "25"
      MAPLE_DEFAULT_ENCRYPTION: "true"
      MAPLE_LINK_PREVIEWS: "true"
      # Behind a reverse proxy, set its address or network, e.g. 172.16.0.0/12, so real client addresses are used.
      MAPLE_TRUSTED_PROXIES: ""
    volumes:
      - maple-notes-data:/app/data
      - maple-notes-key:/run/maple-key:ro
    read_only: true
    tmpfs:
      - /tmp
    cap_drop:
      - ALL
    security_opt:
      - no-new-privileges:true

volumes:
  maple-notes-data:
    name: maple-notes-data
  maple-notes-key:
    name: maple-notes-key
```

</details>

> [!IMPORTANT]
> **Right after the first start, copy the master key somewhere safe** (the command is at the top of the stack) and
> keep it apart from backups of `maple-notes-data`. The key volume sits on the same server as the data, like a `.env`
> file would, so it protects copies of the data volume but not a stolen server disk.

> [!NOTE]
> **Opening Maple Notes from other computers needs HTTPS.** Maple Notes encrypts your password and notes in the browser,
> and browsers only allow that on HTTPS pages or on `localhost`. At `http://<server-ip>:8088` the app explains this
> instead of signing in. Use a reverse proxy with HTTPS ([below](#reverse-proxy-and-https)), or, without a domain name,
> the stack that follows.

**HTTPS by IP address, without a domain name.** This stack adds [Caddy](https://caddyserver.com) in front of Maple
Notes, serving it at `https://<server-ip>:8443` with a certificate from Caddy's own local authority, made for the one
address you set in `MAPLE_HOSTNAME` (an environment variable you add under Portainer's editor), and for no other
name. The browser warns once that it does not know that authority; accept it (or install the authority's root
certificate on your devices), and everything works. It is also in the repository as
[`deploy/portainer-stack-https.yml`](deploy/portainer-stack-https.yml).

<details>
<summary>The HTTPS stack (<code>deploy/portainer-stack-https.yml</code>)</summary>

```yaml
# Maple Notes over HTTPS without a domain name: a stack to paste into Portainer (Stacks > Add stack > Web editor)
# and deploy as is, for a home or office network where Maple Notes is opened by the server's IP address.
#
# Browsers only allow the encryption Maple Notes does in the page on HTTPS (or localhost), so plain
# http://<server-ip> cannot sign anyone in. Here Caddy serves Maple Notes over HTTPS on port 8443 with a certificate
# from its own local authority, made for the one address you open it by. Before deploying, add an environment variable
# under the editor: MAPLE_HOSTNAME = the server's IP address (e.g. 192.168.1.20) or its local name. Caddy makes a
# certificate for that address only. Open https://<that address>:8443 and accept the browser's warning once (the
# authority is this server's own, not a public one). With a real domain name, use a normal reverse proxy with a public
# certificate instead (see the README).
#
# BACK UP THE MASTER KEY right after the first start (it encrypts everything; without it the data is lost):
#   docker run --rm -v maple-notes-key:/key:ro alpine cat /key/master.key
# Keep that copy somewhere else (a password manager), not with backups of maple-notes-data.

services:
  maple-notes-key:
    image: alpine:3
    restart: "no"
    command:
      - sh
      - -c
      - test -s /key/master.key || (umask 022 && head -c 32 /dev/urandom | base64 > /key/master.key.new && mv /key/master.key.new /key/master.key)
    volumes:
      - maple-notes-key:/key

  maple-notes:
    image: ghcr.io/supunsarachitha/maplenotes:latest
    pull_policy: always
    container_name: maple-notes
    restart: unless-stopped
    depends_on:
      maple-notes-key:
        condition: service_completed_successfully
    expose:
      - "8080" # reachable only through Caddy
    environment:
      MAPLE_MASTER_KEY_FILE: /run/maple-key/master.key
      MAPLE_ALLOW_REGISTRATION: "false"
      MAPLE_MAX_UPLOAD_MB: "25"
      MAPLE_DEFAULT_ENCRYPTION: "true"
      MAPLE_LINK_PREVIEWS: "true"
      MAPLE_TRUSTED_PROXIES: "172.16.0.0/12" # Caddy: only it shares this stack's network, and no port is published
    volumes:
      - maple-notes-data:/app/data
      - maple-notes-key:/run/maple-key:ro
    read_only: true
    tmpfs:
      - /tmp
    cap_drop:
      - ALL
    security_opt:
      - no-new-privileges:true

  maple-notes-https:
    image: caddy:2
    container_name: maple-notes-https
    restart: unless-stopped
    depends_on:
      - maple-notes
    ports:
      - "8443:443"
    environment:
      MAPLE_HOSTNAME: ${MAPLE_HOSTNAME:?Set MAPLE_HOSTNAME to the address you open Maple Notes by, e.g. 192.168.1.20}
      # One fixed site address, so Caddy makes a certificate for no other name. default_sni covers browsers that send
      # no server name, as they do when the page is opened by IP address.
      CADDYFILE: |
        {
        	local_certs
        	skip_install_trust
        	default_sni {$$MAPLE_HOSTNAME}
        }
        https://{$$MAPLE_HOSTNAME} {
        	tls internal
        	reverse_proxy maple-notes:8080
        }
    command:
      - sh
      - -c
      - printf '%s' "$$CADDYFILE" > /tmp/Caddyfile && exec caddy run --config /tmp/Caddyfile --adapter caddyfile
    volumes:
      - maple-notes-https:/data # Caddy's local authority and certificates, kept so the browser warning comes only once

volumes:
  maple-notes-data:
    name: maple-notes-data
  maple-notes-key:
    name: maple-notes-key
  maple-notes-https:
    name: maple-notes-https
```

</details>

**Behind Nginx Proxy Manager, with a domain name.** Maple Notes joins NPM's Docker network without publishing a port,
and trusts forwarded headers only from that network, so no other client can pick its own address for the rate limits.
Add the `NPM_NETWORK` and `MAPLE_TRUSTED_PROXIES` environment variables under Portainer's editor, deploy this stack,
then add a Proxy Host in NPM as described at the top of the stack (forward to `maple-notes`, port 8080), and paste
[`deploy/nginx-proxy-manager.conf`](deploy/nginx-proxy-manager.conf) on its **Advanced** tab. Without that
configuration nginx refuses attachments over 1 MB.

<details>
<summary>The NPM stack (<code>deploy/portainer-stack-npm.yml</code>)</summary>

```yaml
# Maple Notes behind Nginx Proxy Manager (NPM) with a domain name: a stack to paste into Portainer
# (Stacks > Add stack > Web editor).
#
# Maple Notes joins NPM's Docker network and publishes no port, so only containers on that network can reach it, and it
# trusts forwarded headers only from that network. Before deploying, add two environment variables under the editor:
#   NPM_NETWORK:           the name of NPM's network (Portainer > Networks; often npm_default)
#   MAPLE_TRUSTED_PROXIES: that network's IPv4 subnet, shown on its page (e.g. 172.19.0.0/16), or printed by
#                          docker network inspect npm_default --format '{{range .IPAM.Config}}{{.Subnet}}{{end}}'
# If NPM runs on another machine, publish a port instead (ports: - "8088:8080", without the networks lines) and set
# MAPLE_TRUSTED_PROXIES to NPM's own IP address only, so no other client can send its own forwarded headers.
#
# Then, in Nginx Proxy Manager, add a Proxy Host:
#   Details:  Domain Names: your domain (e.g. notes.example.com) | Scheme: http
#             Forward Hostname / IP: maple-notes | Forward Port: 8080
#             Cache Assets: off | Block Common Exploits: off | Websockets Support: off
#   SSL:      Request a new SSL certificate (Let's Encrypt) | Force SSL: on | HTTP/2 Support: on
#   Advanced: paste the "Custom Nginx Configuration" from deploy/nginx-proxy-manager.conf (uploads above nginx's 1 MB
#             default, streamed uploads, exports and videos)
# Open https://<your domain> and create the first account; it becomes the administrator.
#
# BACK UP THE MASTER KEY right after the first start (it encrypts everything; without it the data is lost):
#   docker run --rm -v maple-notes-key:/key:ro alpine cat /key/master.key
# Keep that copy somewhere else (a password manager), not with backups of maple-notes-data.

services:
  maple-notes-key:
    image: alpine:3
    restart: "no"
    command:
      - sh
      - -c
      - test -s /key/master.key || (umask 022 && head -c 32 /dev/urandom | base64 > /key/master.key.new && mv /key/master.key.new /key/master.key)
    volumes:
      - maple-notes-key:/key

  maple-notes:
    image: ghcr.io/supunsarachitha/maplenotes:latest
    pull_policy: always # fetch the newest image on every deploy (Portainer: "Update the stack" with re-pull)
    container_name: maple-notes
    restart: unless-stopped
    depends_on:
      maple-notes-key:
        condition: service_completed_successfully
    expose:
      - "8080" # reachable only from NPM's network
    environment:
      MAPLE_MASTER_KEY_FILE: /run/maple-key/master.key
      MAPLE_ALLOW_REGISTRATION: "false"
      MAPLE_MAX_UPLOAD_MB: "25"
      MAPLE_DEFAULT_ENCRYPTION: "true"
      MAPLE_LINK_PREVIEWS: "true"
      # Trust Nginx Proxy Manager's forwarded headers, so Maple Notes sees HTTPS (secure cookies) and real client
      # addresses (rate limiting). Only NPM's network: a wider range would let other clients set their own address.
      MAPLE_TRUSTED_PROXIES: ${MAPLE_TRUSTED_PROXIES:?Set MAPLE_TRUSTED_PROXIES to the subnet of NPM's network}
    volumes:
      - maple-notes-data:/app/data
      - maple-notes-key:/run/maple-key:ro
    read_only: true
    tmpfs:
      - /tmp
    cap_drop:
      - ALL
    security_opt:
      - no-new-privileges:true
    networks:
      - npm

networks:
  npm:
    external: true
    name: ${NPM_NETWORK:?Set NPM_NETWORK to the name of Nginx Proxy Manager's Docker network}

volumes:
  maple-notes-data:
    name: maple-notes-data
  maple-notes-key:
    name: maple-notes-key
```

</details>

<details>
<summary>The Proxy Host's Custom Nginx Configuration (<code>deploy/nginx-proxy-manager.conf</code>)</summary>

```nginx
# Maple Notes: "Custom Nginx Configuration" for its Proxy Host in Nginx Proxy Manager (Advanced tab).
# NPM already forwards the Host, X-Forwarded-For and X-Forwarded-Proto headers that Maple Notes needs. Maple Notes
# trusts them only from MAPLE_TRUSTED_PROXIES, so set that to NPM's network or address, never a wide range.

# Attachments up to MAPLE_MAX_UPLOAD_MB (25 MB by default) plus a little overhead; nginx allows only 1 MB by default.
# Raise this together with MAPLE_MAX_UPLOAD_MB.
client_max_body_size 30m;

# Stream uploads to Maple Notes and exports and videos to the browser, instead of buffering them in nginx.
proxy_request_buffering off;
proxy_buffering off;

# Large exports can take a while.
proxy_read_timeout 300s;
proxy_send_timeout 300s;
```

The same lines work in a plain nginx `server` block, next to `proxy_pass` and the usual `Host`, `X-Forwarded-For`
and `X-Forwarded-Proto` headers.

</details>

The stacks pull the published image rather than building: building in Portainer fails when it reaches Docker through
its agent ("failed to list workers … frame too large").

**Bind mounts:** if you mount a host directory instead of a named volume, make it writable by the container's user:
`sudo chown -R 1654:1654 ./data`.

### Try it with sample data

To look around without installing anything, try the [live demo](https://maplenotes.onrender.com/): create an
account and restore one of the sample backups below. It is a public demo, so don't keep anything private there.

[`demo-backup-samples/`](demo-backup-samples/) holds a sample account as a Markdown and a JSON export: notes, todo
lists, quick notes, daily notes, habits, nested tags, archived notes, photos, a video, a voice memo, a PDF and a CSV
file. Create an account, then restore either file in **Settings → Backup & data**. Settings are not part of a
backup, so to see everything, turn on note titles and daily notes (under **Writing**), the habit tracker (under **Side menu**) and link
previews (under **Notes & files**) in Settings.

## Falcon Notes: the offline Android app

[Falcon Notes](https://supunsarachitha.github.io/FalconNotes/) is the offline companion of Maple Notes: an Android app
([source](https://github.com/supunsarachitha/FalconNotes)) with the same timeline, todo lists, daily notes
and habit tracker, based on Maple Notes 1.8.0. It needs no server, no account and no internet permission, and keeps
everything on the device, always encrypted.

The two do not sync, but each restores the other's backups. Export in one, under **Settings → Backup & data**, and
restore the ZIP in the other: notes keep their dates, pins, archive state, kind and files, and notes that are already
there are skipped. Labels do not move between the two yet: Falcon Notes' backups do not carry them, and it leaves out
the labels in a Maple Notes backup.

## Configuration

All settings are environment variables.

| Variable | Default | Description |
|---|---|---|
| `MAPLE_MASTER_KEY` | — | **Required.** The root key: 32 random bytes in base64 (see [The master key](#the-master-key)). Never stored in the data volume. |
| `MAPLE_MASTER_KEY_FILE` | — | Path to a file containing the key (Docker secrets). Use instead of `MAPLE_MASTER_KEY`. |
| `MAPLE_DATA_DIR` | `/app/data` | Database, attachments, key ring and backups. Mount a volume here. |
| `MAPLE_ALLOW_REGISTRATION` | `false` | Let visitors create accounts. The first account can always be created. Administrators can also change this in Settings. |
| `MAPLE_DEFAULT_ENCRYPTION` | `true` | Whether new accounts start with encryption at rest on. |
| `MAPLE_MAX_UPLOAD_MB` | `25` | Largest attachment, 1–2048 MB. |
| `MAPLE_TRUSTED_PROXIES` | — | Reverse proxy addresses or CIDR ranges whose `X-Forwarded-*` headers are trusted, e.g. `172.16.0.0/12`. |
| `MAPLE_AUTH_RATE_LIMIT` | `10` | Sign-in, registration and password attempts per client IP per minute (prelogin has a separate budget of the same size). |
| `MAPLE_SESSION_MAX_DAYS` | `90` | Days after sign-in when a session ends however often it is used (1 to 3650). The session length in Settings → Administration is the idle limit within it. |
| `MAPLE_AUDIT_STDOUT` | `false` | Also write every audit log entry to standard output as one JSON line (`"type":"maple-audit"`), for syslog or a SIEM. |
| `MAPLE_LINK_PREVIEWS` | `true` | Let accounts turn on link previews, for which the server fetches linked pages (public addresses only). Set to `false` to keep the server from fetching anything. |
| `MAPLE_PUSH_CONTACT` | the project page | A `mailto:` or `https:` address the push services (Google, Apple, Mozilla, Microsoft) can use to reach whoever runs this server about its reminder notifications. |
| `MAPLE_API_DOCS` | `false` | Publish the OpenAPI document (`/openapi/v1.json`) and API reference (`/scalar`). |
| `ASPNETCORE_HTTP_PORTS` | `8080` | Port inside the container. |
| `AllowedHosts` | `*` | Restrict accepted host names, e.g. `notes.example.com`. |

With `docker compose`, put these in `.env`; `docker-compose.yml` passes the common ones through.

## Security model

| What | How |
|---|---|
| Database | The whole SQLite file is encrypted (SQLCipher v4 format, AES-256) with a key derived from the master key. Always on. |
| Notes and attachments | Each account chooses a mode in Settings. **Encrypted at rest** (the default): notes and files are also encrypted with the account's own key, which the server holds (AES-256-GCM). **End-to-end**: the browser encrypts notes, file names and files with a key the server never sees (AES-256-GCM), and tags become keyed tokens. **Off**: only the database encryption applies. |
| End-to-end keys | Created in the browser and stored on the server only in wrapped form: once under a key derived from your password, once under a recovery key that is shown to you once. An open session keeps the key in the browser as a non-extractable key, sealed with a secret that lives in the session cookie. |
| Passwords | Never leave the browser: it derives a sign-in key with Argon2id (64 MiB), and the server stores only a PBKDF2-HMAC-SHA512 hash of that key (210,000 iterations). Lockout after 5 failed attempts, which also counts wrong password confirmations and treats unknown usernames alike; rate limiting per client IP and a global cap on concurrent sign-ins. |
| Two-factor sign-in | Optional, per account, unless administrators require a second factor (two-factor sign-in or a passkey) for administrators or everyone; a covered account without one can only set one up or sign out: a code from an authenticator app (TOTP) or a single-use recovery code after the password. The secret is stored encrypted with a key derived from the master key, recovery codes only as HMACs; wrong codes count toward the lockout. |
| Passkeys | Optional, per account (WebAuthn, checked with .NET's own cryptography): the server keeps only each passkey's public key, and every use needs the fingerprint, face or PIN, so a passkey replaces both the password and the two-factor code. With end-to-end encryption, a passkey that supports the PRF extension also unwraps the data key from a copy wrapped under a secret only that passkey produces ([e2ee-spec.md §6a](docs/e2ee-spec.md#6a-passkeys-that-unlock)); storing that copy needs the password. |
| Sessions | HttpOnly, SameSite=Strict cookies naming a session kept on the server and checked on every request, so signing out (one device or everywhere) or a password change takes effect at once, and a copied cookie stops working. Every session ends 90 days after sign-in at the latest. |
| New-device sign-ins | A sign-in from a browser and network the account has not used in 90 days sends a push notification (no note content) to the account's devices that have notifications on, shows a banner in the app on its other devices until dismissed, and is marked **New device** in the device list. |
| Web | Strict Content-Security-Policy, antiforgery tokens, API responses never cached by the browser, and uploaded files never run as web content. |
| Images | Base images pinned by digest. Published images are signed by CI (cosign, keyless) and carry an SBOM and build provenance; see [Checking an image](#checking-an-image). |
| Web app | Each release publishes a signed list of the web app's file hashes; `scripts/verify-instance.py` checks an instance against it from outside the browser. See [Checking the web app](#checking-the-web-app). |

**What this protects:**
- Anyone who gets a copy of your disk, volume or backups without the master key sees only ciphertext.
- With end-to-end encryption, even the server cannot read your notes, titles, todo items, habits, tags, file names or
  files. Someone with the master key, the database or full control of the server's data sees only ciphertext, sizes,
  timestamps, which kind each note is (timeline, todo list, quick note or habit; a habit's last change shows roughly
  when you last ticked it, but not its name or days), which days have a daily note, and your feature settings (and,
  if you turn on link previews, the links in your notes).

**What it does not protect:**
- Without end-to-end encryption, the server holds the keys while it runs, so someone who controls the running server,
  or knows the master key, can read the data.
- End-to-end encryption still trusts the server to deliver honest code to your browser. Someone who takes over the
  server could serve a modified web app that captures your password the next time you sign in. It protects the data
  the server stores, not a session with a server that is already compromised. Checking the instance against the
  release's signed file list ([Checking the web app](#checking-the-web-app)) shows whether it serves the genuine app
  at the time of the check, not on every visit.
- If you lose both your password and your recovery key, end-to-end encrypted notes cannot be recovered by anyone.

Details: [docs/threat-model.md](docs/threat-model.md), [docs/architecture.md](docs/architecture.md#cryptography) and
[docs/e2ee-spec.md](docs/e2ee-spec.md). Security reviews: the full audit of 1.10.1, with its open findings, is
[docs/security-audit-2026-10.md](docs/security-audit-2026-10.md); the latest review, for 1.17.1, is
[docs/security/review-1.17.1.md](docs/security/review-1.17.1.md).

### Forgotten passwords

Maple Notes sends no email, so there are no reset links. With end-to-end encryption, choose **Forgot your password?**
on the sign-in page and enter your recovery key: you set a new password and get a new recovery key. Accounts without
end-to-end encryption cannot reset a forgotten password; keep it in a password manager.

## Backups

Every user can download their own notes from **Settings → Backup & data** and restore them there, into the same
account or a new one on any Maple Notes server, 1.2 or later. For the whole instance, back up the data volume.

Everything lives in the data volume. A consistent backup while Maple Notes keeps running:

```sh
# 1. Write an encrypted copy of the database to /app/data/backups
docker exec maple-notes dotnet /app/MapleNotes.Server.dll backup

# 2. Archive the backups, attachments and key ring
docker run --rm -v maple-data:/data -v "$PWD":/out alpine \
  tar czf /out/maple-backup-$(date +%F).tgz -C /data backups attachments keys
```

Keep the master key separately. A backup is useless without it, which is what keeps a leaked backup safe.
End-to-end encrypted content stays encrypted in backups too: after a restore it opens with the same passwords and
recovery keys as before.

**To restore:**
1. Stop the container.
2. Put `attachments/` and `keys/` back into the volume, and copy the chosen database backup to `maple.db`.
3. Delete any `maple.db-wal` and `maple.db-shm` files in the volume. They belong to the replaced database and must
   not be applied to the restored one.
4. Start the container with the **same** master key.

Maple Notes also takes an automatic encrypted backup before every database upgrade and keeps the newest five.

## Upgrading

With Docker Compose, in the cloned folder:

```sh
git pull
docker compose up -d --build
```

With a Portainer stack, open the stack and choose **Update the stack**: the stacks pull the newest image on every
deploy. With `docker run`, pull `ghcr.io/supunsarachitha/maplenotes:latest`, remove the container and start it again
with the same command; the data volume keeps everything.

Database migrations run automatically at startup, after an automatic backup.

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
  ([docs/e2ee-spec.md](docs/e2ee-spec.md#1-password-derived-keys-every-account)), and the encryption endpoint takes a
  mode instead of on/off. See the [changelog](CHANGELOG.md).

</details>

## Reverse proxy and HTTPS

Run Maple Notes behind a TLS-terminating reverse proxy. Here is a complete setup with [Caddy](https://caddyserver.com),
which gets and renews certificates automatically. Point your domain's DNS at the server and open ports 80 and 443.

`docker-compose.yml` (replaces the one above; Maple Notes is then reachable only through Caddy):

```yaml
services:
  maple-notes:
    build: .
    image: maple-notes:latest
    container_name: maple-notes
    restart: unless-stopped
    expose:
      - "8080"
    environment:
      MAPLE_MASTER_KEY: ${MAPLE_MASTER_KEY:?Set MAPLE_MASTER_KEY in .env (generate one with openssl rand -base64 32)}
      MAPLE_ALLOW_REGISTRATION: ${MAPLE_ALLOW_REGISTRATION:-false}
      MAPLE_MAX_UPLOAD_MB: ${MAPLE_MAX_UPLOAD_MB:-25}
      MAPLE_DEFAULT_ENCRYPTION: ${MAPLE_DEFAULT_ENCRYPTION:-true}
      MAPLE_LINK_PREVIEWS: ${MAPLE_LINK_PREVIEWS:-true}
      # Trust forwarded headers from Caddy (Docker's default private networks), so Maple Notes sees real client
      # addresses (for rate limiting) and HTTPS (for secure cookies and HSTS).
      MAPLE_TRUSTED_PROXIES: ${MAPLE_TRUSTED_PROXIES:-172.16.0.0/12}
    volumes:
      - maple-data:/app/data
    read_only: true
    tmpfs:
      - /tmp
    cap_drop:
      - ALL
    security_opt:
      - no-new-privileges:true

  caddy:
    image: caddy:2
    container_name: maple-caddy
    restart: unless-stopped
    ports:
      - "80:80"
      - "443:443"
      - "443:443/udp"
    volumes:
      - ./Caddyfile:/etc/caddy/Caddyfile:ro
      - caddy-data:/data
      - caddy-config:/config
    depends_on:
      - maple-notes

volumes:
  maple-data:
  caddy-data:
  caddy-config:
```

`Caddyfile`, next to it (use your own domain):

```caddyfile
notes.example.com {
    reverse_proxy maple-notes:8080
}
```

Then `docker compose up -d --build` and open `https://notes.example.com`. With another proxy, forward to port 8080
and set `MAPLE_TRUSTED_PROXIES` to the proxy's address or network, so Maple Notes trusts its `X-Forwarded-*` headers.

## Development

Requirements: .NET 10 SDK 10.0.401 or newer (see `global.json`), Node.js 22.12 or later, Docker (for container builds).

```sh
# API server on http://localhost:5051. It uses a public development key and ./data/dev;
# never use that key for real data.
dotnet run --project src/MapleNotes.Server

# Web app with hot reload on http://localhost:5173 (proxies /api to the server)
cd src/maple-web && npm ci && npm run dev
```

```sh
dotnet test                         # server: unit and integration tests
cd src/maple-web && npm test        # web: Vitest
python3 scripts/check-licenses.py   # dependency license policy
```

In Development, the interactive API reference is at <http://localhost:5051/scalar>.

## Tech stack

| Layer | Technology |
|---|---|
| Server | ASP.NET Core 10 (LTS), controllers, built-in OpenAPI with XML docs |
| Data | Entity Framework Core 10, SQLite with [SQLite3 Multiple Ciphers](https://utelle.github.io/SQLite3MultipleCiphers/) (SQLCipher v4 format) |
| Crypto | .NET `AesGcm` and `HKDF`, ASP.NET Core Data Protection, Identity password hasher; in the browser, WebCrypto and Argon2id from `hash-wasm` |
| Web | React 19, TypeScript, Vite, Tailwind CSS 4, TanStack Query, Radix UI, react-markdown, fflate (ZIP export in the browser), a service worker for offline reading and encrypted media |
| Tests | xUnit v3, `WebApplicationFactory`, Vitest, Testing Library |
| Container | Multi-stage, multi-architecture build; chiseled Ubuntu runtime image |

Architecture, file formats and design decisions: [docs/architecture.md](docs/architecture.md).

## Support

If Maple Notes is useful to you, you can support its development:

<a href="https://buymeacoffee.com/jkhy9gtjs"><img src="https://img.shields.io/badge/Buy%20me%20a%20coffee-FFDD00?style=for-the-badge&logo=buymeacoffee&logoColor=black" alt="Buy me a coffee"></a>

## License

Maple Notes is **source-available** under the [PolyForm Noncommercial License 1.0.0](LICENSE). You may use,
modify and share it for any noncommercial purpose; commercial use needs a separate license from the copyright holder.

Third-party components keep their own licenses: see [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md) and
[docs/licensing.md](docs/licensing.md).
