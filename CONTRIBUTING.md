# Contributing to Maple Notes

Thank you for your interest in Maple Notes. Bug reports and ideas are very welcome.

- [What is accepted](#what-is-accepted)
- [Reporting a bug](#reporting-a-bug)
- [Suggesting an idea](#suggesting-an-idea)
- [Security problems](#security-problems)
- [Code of conduct](#code-of-conduct)

## What is accepted

| Welcome | Not accepted for now |
|---|---|
| Bug reports, as [issues](https://github.com/supunsarachitha/MapleNotes/issues/new/choose) | Pull requests from outside the project |
| Ideas and feature requests | |
| Questions about installing and running Maple Notes | |

Maple Notes is source-available under the [PolyForm Noncommercial License 1.0.0](LICENSE), and the copyright holder
keeps the right to offer it under other terms. To keep that simple, the project does not take outside code at the
moment: pull requests from outside the project are closed without review. Describe the change in an issue instead,
with as much detail as you like (even a patch in the issue is fine to explain it); the maintainer writes the fix.

You are still free to fork and change Maple Notes for any noncommercial purpose, as the licence allows.

## Reporting a bug

Before opening an issue, check the [open issues](https://github.com/supunsarachitha/MapleNotes/issues) and the
[upgrade notes](docs/upgrading.md). Then use the **Bug report** form, and include:

- the Maple Notes version (Settings → About),
- how you run it (Docker image tag, reverse proxy or tunnel, HTTPS or not),
- the browser and device, and whether you use the installed app,
- the steps that show the problem, what you expected and what happened,
- the encryption mode of the account (encrypted at rest, end-to-end or off) if notes or files are involved.

Never paste notes, passwords, recovery keys, the master key, cookies or the contents of `.env` into an issue.

## Suggesting an idea

Use the **Feature idea** form. Say what you want to do and why, not only the button you would add: the
[roadmap](docs/roadmap.md) lists what is already planned.

## Security problems

Do not open a public issue for a security problem. Follow the [security policy](SECURITY.md) and report it privately.

## Code of conduct

Everyone taking part is expected to follow the [code of conduct](CODE_OF_CONDUCT.md).
