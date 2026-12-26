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

## Highlights

- **Timeline feed** of notes, with todo lists, quick notes, daily notes, a habit tracker and budgets beside it.
- **Markdown and `#tags`**, labels, reminders, moods and stickers.
- **Attachments**: photos, video, audio and any other file, with a full-screen viewer.
- **Encryption chosen per account**: encrypted at rest (the default) or end to end, on an encrypted database.
- **Works offline**: reads, searches and writes without a connection; saving is instant, sent in the background.
- **Accounts** with two-factor sign-in, passkeys, an audit log and per-account storage limits.
- **Export and restore** as Markdown, text or JSON, also to and from Falcon Notes on Android.
- **One small, hardened Docker container**, with signed images and a checkable web app.

Everything else: [Features](docs/features.md).

## Quick start

1. **Create the master key** and keep a copy somewhere safe: `openssl rand -base64 32` (or
   `docker run --rm ghcr.io/supunsarachitha/maplenotes:latest generate-key`).
2. **Start it with Docker Compose:** clone the repository, `cp .env.example .env`, put the key after
   `MAPLE_MASTER_KEY=`, then `docker compose up -d --build`.
3. **Open <http://localhost:8080>** and create the first account; it becomes the administrator. From other devices,
   Maple Notes needs HTTPS ([Reverse proxy and HTTPS](docs/reverse-proxy.md)).

Details, `docker run` and Portainer stacks: [Installing Maple Notes](docs/install.md).

## Documentation

| Page | What it covers |
|---|---|
| [Features](docs/features.md) | Everything Maple Notes does, with screenshots. |
| [Installing](docs/install.md) | The master key, Docker Compose, `docker run`, Portainer stacks and sample data. |
| [Reverse proxy and HTTPS](docs/reverse-proxy.md) | Caddy and Nginx Proxy Manager setups. |
| [Configuration](docs/configuration.md) | Every environment variable, with its default. |
| [Security](docs/security.md) | The security model, forgotten passwords, checking an image and the web app. |
| [Backups](docs/backups.md) | Backing up and restoring an account or a whole instance, and the nightly backup to a NAS folder. |
| [Upgrading](docs/upgrading.md) | How to upgrade, and the notes for each version. |
| [Development](docs/development.md) | Running from source, tests and the tech stack. |
| [Architecture](docs/architecture.md) | Design, file formats and cryptography. |
| [Threat model](docs/threat-model.md) | What each encryption mode protects against, and what it does not. |
| [End-to-end encryption spec](docs/e2ee-spec.md) | The exact formats of end-to-end encrypted data. |
| [Roadmap](docs/roadmap.md) | Missing features and open security items. |
| [Changelog](CHANGELOG.md) | What changed in each release. |
| [Contributing](CONTRIBUTING.md) | Reporting bugs and suggesting ideas. |
| [Security policy](SECURITY.md) | Reporting a vulnerability privately. |
| [Code of conduct](CODE_OF_CONDUCT.md) | How everyone taking part is expected to behave. |

## Falcon Notes

[Falcon Notes](https://supunsarachitha.github.io/FalconNotes/) is the offline Android companion of Maple Notes: no
server, no account, no internet permission. The two do not sync, but each restores the other's backups
([more](docs/features.md#falcon-notes-the-offline-android-app)).

## Support

If Maple Notes is useful to you, you can support its development:

<a href="https://buymeacoffee.com/jkhy9gtjs"><img src="https://img.shields.io/badge/Buy%20me%20a%20coffee-FFDD00?style=for-the-badge&logo=buymeacoffee&logoColor=black" alt="Buy me a coffee"></a>

## License

Maple Notes is **source-available** under the [PolyForm Noncommercial License 1.0.0](LICENSE). You may use,
modify and share it for any noncommercial purpose; commercial use needs a separate license from the copyright holder.

Third-party components keep their own licenses: see [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md) and
[docs/licensing.md](docs/licensing.md).
