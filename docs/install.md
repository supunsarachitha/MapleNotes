# Installing Maple Notes

How to run Maple Notes with Docker Compose, `docker run` or a Portainer stack, and how to try it with sample data.

- [Before you start](#before-you-start)
- [The master key](#the-master-key)
- [Docker Compose (recommended)](#docker-compose-recommended)
- [docker run](#docker-run)
- [Portainer](#portainer)
- [Try it with sample data](#try-it-with-sample-data)

## Before you start

You need Docker. Maple Notes listens on port 8080 inside the container. Open it at `http://localhost:8080` (or the `MAPLE_PORT` you set) on the server
itself; from any other device it needs HTTPS, because browsers only allow its in-page encryption on HTTPS or
`localhost` (see [Reverse proxy and HTTPS](reverse-proxy.md)).

## The master key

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

## Docker Compose (recommended)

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
# All settings: see docs/configuration.md.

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
      # Optional nightly backup to a NAS share (docs/backups.md): uncomment this line, the volume line below and the
      # maple-backup volume at the end.
      # MAPLE_BACKUP_DIR: /app/backup-target
    volumes:
      - maple-data:/app/data
      # - maple-backup:/app/backup-target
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
  # The NAS share for the optional backup, mounted by Docker. Use the NAS's IP address, a NAS account that may only
  # use this folder, and NAS_BACKUP_PASSWORD in .env. uid/gid 1654 is the user Maple Notes runs as. If the NAS is
  # unreachable when the container starts, Maple Notes does not start until it is back.
  # maple-backup:
  #   driver: local
  #   driver_opts:
  #     type: cifs
  #     device: "//192.168.1.20/backups/maple-notes"
  #     o: "username=maple-backup,password=${NAS_BACKUP_PASSWORD},vers=3.0,uid=1654,gid=1654,file_mode=0640,dir_mode=0750"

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

# Only for the optional nightly backup to a NAS share (see docs/backups.md and the commented lines in
# docker-compose.yml): the password of the NAS account. Avoid commas in it; they end the mount options.
# NAS_BACKUP_PASSWORD=
```

</details>

The image is built from this repository (`build: .`), so keep both files in the cloned folder. To update, see
[Upgrading](upgrading.md).

## docker run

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

## Portainer

Paste this stack into Portainer (**Stacks → Add stack → Web editor**) and deploy it without changes. It pulls the
image that this repository's CI publishes to GitHub's container registry (`ghcr.io/supunsarachitha/maplenotes`, for
amd64 and arm64), so nothing is built on your server. It creates the master key on first start, in its own volume
(`maple-notes-key`), separate from the notes (`maple-notes-data`). It is also in the repository as
[`deploy/portainer-stack.yml`](../deploy/portainer-stack.yml).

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
      # Optional nightly backup to a NAS share (docs/backups.md): uncomment this line, the volume line below and the
      # maple-notes-backup volume at the end.
      # MAPLE_BACKUP_DIR: /app/backup-target
    volumes:
      - maple-notes-data:/app/data
      - maple-notes-key:/run/maple-key:ro
      # - maple-notes-backup:/app/backup-target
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
  # The NAS share for the optional backup, mounted by Docker. Use the NAS's IP address (names ending in .local do not
  # resolve here), a NAS account that may only use this folder, and add NAS_BACKUP_PASSWORD under "Environment
  # variables" in Portainer. uid/gid 1654 is the user Maple Notes runs as. If the NAS is unreachable when the stack
  # starts, Maple Notes does not start until it is back.
  # maple-notes-backup:
  #   name: maple-notes-backup
  #   driver: local
  #   driver_opts:
  #     type: cifs
  #     device: "//192.168.1.20/backups/maple-notes"
  #     o: "username=maple-backup,password=${NAS_BACKUP_PASSWORD},vers=3.0,uid=1654,gid=1654,file_mode=0640,dir_mode=0750"
```

</details>

> [!IMPORTANT]
> **Right after the first start, copy the master key somewhere safe** (the command is at the top of the stack) and
> keep it apart from backups of `maple-notes-data`. The key volume sits on the same server as the data, like a `.env`
> file would, so it protects copies of the data volume but not a stolen server disk.

> [!NOTE]
> **Opening Maple Notes from other computers needs HTTPS.** Maple Notes encrypts your password and notes in the browser,
> and browsers only allow that on HTTPS pages or on `localhost`. At `http://<server-ip>:8088` the app explains this
> instead of signing in. Use a reverse proxy with HTTPS ([Reverse proxy and HTTPS](reverse-proxy.md)), or, without a domain name,
> the stack that follows.

**HTTPS by IP address, without a domain name.** This stack adds [Caddy](https://caddyserver.com) in front of Maple
Notes, serving it at `https://<server-ip>:8443` with a certificate from Caddy's own local authority, made for the one
address you set in `MAPLE_HOSTNAME` (an environment variable you add under Portainer's editor), and for no other
name. The browser warns once that it does not know that authority; accept it (or install the authority's root
certificate on your devices), and everything works. It is also in the repository as
[`deploy/portainer-stack-https.yml`](../deploy/portainer-stack-https.yml).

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
# certificate instead (see docs/reverse-proxy.md).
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

**Behind Nginx Proxy Manager, with a domain name.** A third stack joins Nginx Proxy Manager's Docker network; it
and the Proxy Host configuration it needs are in
[Reverse proxy and HTTPS](reverse-proxy.md#nginx-proxy-manager).

The stacks pull the published image rather than building: building in Portainer fails when it reaches Docker through
its agent ("failed to list workers … frame too large").

**Bind mounts:** if you mount a host directory instead of a named volume, make it writable by the container's user:
`sudo chown -R 1654:1654 ./data`.

## Try it with sample data

To look around without installing anything, try the [live demo](https://maplenotes.onrender.com/): create an
account and restore one of the sample backups below. It is a public demo, so don't keep anything private there.

[`demo-backup-samples/`](../demo-backup-samples/) holds a sample account as a Markdown and a JSON export: notes, todo
lists, quick notes, daily notes, habits, nested tags, archived notes, photos, a video, a voice memo, a PDF and a CSV
file. Create an account, then restore either file in **Settings → Backup & data**. Settings are not part of a
backup, so to see everything, turn on note titles and daily notes (under **Writing**), the habit tracker (under **Side menu**) and link
previews (under **Notes & files**) in Settings.

---

[← Back to the README](../README.md#documentation)
