# Security

What Maple Notes encrypts and how, what that protects against, and how to check the image and the web app you run.

- [Security model](#security-model)
- [Forgotten passwords](#forgotten-passwords)
- [Checking an image](#checking-an-image)
- [Checking the web app](#checking-the-web-app)

## Security model

| What | How |
|---|---|
| Database | The whole SQLite file is encrypted (SQLCipher v4 format, AES-256) with a key derived from the master key. Always on. |
| Notes and attachments | Each account chooses a mode in Settings. **Encrypted at rest** (the default): notes and files are also encrypted with the account's own key, which the server holds (AES-256-GCM). **End-to-end**: the browser encrypts notes, file names and files with a key the server never sees (AES-256-GCM), and tags become keyed tokens. **Off**: only the database encryption applies. |
| End-to-end keys | Created in the browser and stored on the server only in wrapped form: once under a key derived from your password, once under a recovery key that is shown to you once. An open session keeps the key in the browser as a non-extractable key, sealed with a secret that lives in the session cookie. |
| Passwords | Never leave the browser: it derives a sign-in key with Argon2id (64 MiB), and the server stores only a PBKDF2-HMAC-SHA512 hash of that key (210,000 iterations). Lockout after 5 failed attempts, which also counts wrong password confirmations and treats unknown usernames alike; rate limiting per client IP and a global cap on concurrent sign-ins. |
| Two-factor sign-in | Optional, per account, unless administrators require a second factor (two-factor sign-in or a passkey) for administrators or everyone; a covered account without one can only set one up or sign out: a code from an authenticator app (TOTP) or a single-use recovery code after the password. The secret is stored encrypted with a key derived from the master key, recovery codes only as HMACs; wrong codes count toward the lockout. |
| Passkeys | Optional, per account (WebAuthn, checked with .NET's own cryptography): the server keeps only each passkey's public key, and every use needs the fingerprint, face or PIN, so a passkey replaces both the password and the two-factor code. With end-to-end encryption, a passkey that supports the PRF extension also unwraps the data key from a copy wrapped under a secret only that passkey produces ([e2ee-spec.md §6a](e2ee-spec.md#6a-passkeys-that-unlock)); storing that copy needs the password. |
| Sessions | HttpOnly, SameSite=Strict cookies naming a session kept on the server and checked on every request, so signing out (one device or everywhere) or a password change takes effect at once, and a copied cookie stops working. Every session ends 90 days after sign-in at the latest (`MAPLE_SESSION_MAX_DAYS` changes that, see [Configuration](configuration.md)). |
| New-device sign-ins | A sign-in from a browser and network the account has not used in 90 days sends a push notification (no note content) to the account's devices that have notifications on, shows a banner in the app on its other devices until dismissed, and is marked **New device** in the device list. |
| Web | Strict Content-Security-Policy, antiforgery tokens, API responses never cached by the browser, and uploaded files never run as web content. |
| Images | Base images pinned by digest. Published images are signed by CI (cosign, keyless) and carry an SBOM and build provenance; see [Checking an image](#checking-an-image). |
| Web app | Each release publishes a signed list of the web app's file hashes; `scripts/verify-instance.py` checks an instance against it from outside the browser. See [Checking the web app](#checking-the-web-app). |

**What this protects:**
- Anyone who gets a copy of your disk, volume or backups without the master key sees only ciphertext.
- With end-to-end encryption, even the server cannot read your notes, titles, todo items, habits, tags, file names or
  files. Someone with the master key, the database or full control of the server's data sees only ciphertext, sizes,
  timestamps, which kind each note is (timeline, todo list, quick note, habit or budget; a habit's last change shows roughly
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
- Stored data uses only symmetric encryption, which a future quantum computer cannot break, but HTTPS, passkeys,
  push notifications and release signatures use public-key cryptography that it could. See
  [A future quantum computer](threat-model.md#a-future-quantum-computer).

Details: [docs/threat-model.md](threat-model.md), [docs/architecture.md](architecture.md#cryptography) and
[docs/e2ee-spec.md](e2ee-spec.md). Security reviews: the full audit of 1.10.1, with its open findings, is
[docs/security-audit-2026-10.md](security-audit-2026-10.md); the latest review, for 1.17.1, is
[docs/security/review-1.17.1.md](security/review-1.17.1.md).

## Forgotten passwords

Maple Notes sends no email, so there are no reset links. With end-to-end encryption, choose **Forgot your password?**
on the sign-in page and enter your recovery key: you set a new password and get a new recovery key. Accounts without
end-to-end encryption cannot reset a forgotten password; keep it in a password manager.

## Checking an image

Every image CI publishes to `ghcr.io/supunsarachitha/maplenotes` is signed with [cosign](https://docs.sigstore.dev/)
without a long-lived key: the signature's certificate names the workflow and the branch or tag that built it, and is
recorded in Sigstore's public transparency log. To check that an image came from this repository's CI (cosign 3 or
later):

```sh
cosign verify ghcr.io/supunsarachitha/maplenotes:latest \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com \
  --certificate-identity-regexp '^https://github\.com/supunsarachitha/MapleNotes/\.github/workflows/ci\.yml@refs/(heads/main|tags/v[0-9.]+)$'
```

Replace `latest` with a release tag such as `v1.31.2` to check a release. The images also carry an SBOM (SPDX) and a
build provenance attestation, which list the packages inside and the exact commit and base images used:

```sh
docker buildx imagetools inspect ghcr.io/supunsarachitha/maplenotes:latest --format '{{ json .SBOM }}'
docker buildx imagetools inspect ghcr.io/supunsarachitha/maplenotes:latest --format '{{ json .Provenance }}'
```

The base images in the `Dockerfile` are pinned by digest, so a release always builds from the same upstream images
until a commit here changes them.

## Checking the web app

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

---

[← Back to the README](../README.md#documentation)
