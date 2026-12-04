# Configuration

Every server setting, with its default. Settings each person chooses live in the app's Settings page.

All settings are environment variables.

| Variable | Default | Description |
|---|---|---|
| `MAPLE_MASTER_KEY` | — | **Required.** The root key: 32 random bytes in base64 (see [The master key](install.md#the-master-key)). Never stored in the data volume. |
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
| `MAPLE_BACKUP_DIR` | — | Folder in the container for the nightly backup of the whole server, usually a NAS share Docker mounts there, e.g. `/app/backup-target` (see [Nightly backup to a folder](backups.md#nightly-backup-to-a-folder)). Absolute, and outside `MAPLE_DATA_DIR`. Unset: Settings → Administration → Backup to a folder says it is not set up. The folder is never created: if it is missing or read-only, the card says **Backup folder not connected**. |
| `MAPLE_API_DOCS` | `false` | Publish the OpenAPI document (`/openapi/v1.json`) and API reference (`/scalar`). |
| `ASPNETCORE_HTTP_PORTS` | `8080` | Port inside the container. |
| `AllowedHosts` | `*` | Restrict accepted host names, e.g. `notes.example.com`. |

With `docker compose`, put these in `.env`; `docker-compose.yml` passes the common ones through.

---

[← Back to the README](../README.md#documentation)
