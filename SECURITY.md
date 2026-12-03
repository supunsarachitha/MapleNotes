# Security policy

## Supported versions

Security fixes go into the newest release. Upgrade to the latest `ghcr.io/supunsarachitha/maplenotes` image to get
them; the [upgrade notes](docs/upgrading.md) list anything to do between versions.

| Version | Supported |
|---|---|
| Latest release | Yes |
| Older releases | No |

## Reporting a vulnerability

Report it privately through GitHub: open the repository's **Security** tab and choose
[**Report a vulnerability**](https://github.com/supunsarachitha/MapleNotes/security/advisories/new). Only the
maintainer sees the report, and no e-mail address is needed. Please do not open a public issue, discussion or pull
request about it.

Helpful details:

- the version and how the instance runs (image tag, reverse proxy or tunnel, configuration that matters),
- what an attacker can do and what they need first (an account, network access, the master key...),
- steps or a proof of concept, and the encryption mode involved if notes or files are affected.

Test only against an instance you run yourself, and never use other people's data.

## What to expect

- An acknowledgement within a week.
- An assessment, and a fix plan if the report is confirmed, kept up to date in the private advisory.
- A fixed release and a published advisory, crediting you unless you prefer otherwise.

## More about Maple Notes security

- [Security model](docs/security.md): what is encrypted and how, and how to check an image and the web app you run.
- [Threat model](docs/threat-model.md): what each encryption mode protects against, and what it does not.
- [Roadmap](docs/roadmap.md): open security items that are already known.
