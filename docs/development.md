# Development

How to run Maple Notes from source and run its tests, and what it is built with.

## Running it from source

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

## API description and web app types

The web app's wire types come from the server code, so the two cannot drift apart unnoticed:

1. Every Debug build of the server (`dotnet build`, `dotnet test`, `dotnet run`) writes the OpenAPI description to
   `docs/openapi.json`. The build tool (`Microsoft.Extensions.ApiDescription.Server`) loads the app without starting it:
   no configuration is needed, no database is opened and no background job runs. Release builds (and so the container
   image) skip this step, and no instance serves the file (outside Development, `/openapi/v1.json` is only there when
   `MAPLE_API_DOCS=true`).
2. `npm run api:types` (in `src/maple-web`) turns that file into `src/lib/api.generated.ts` with `openapi-typescript`.
   The generator has its own small npm project in `scripts/api-types` (it needs TypeScript 5, the app uses
   TypeScript 7) and installs it on first use.
3. `src/lib/types.ts` takes the app's wire types from the generated ones, so `npm run typecheck` fails when a server
   change breaks the client. See [architecture.md](architecture.md#api-description-and-wire-types) for how the
   deliberate differences are written.

After changing a request or response record, a controller's status codes or its XML comments, build the server, run
`npm run api:types` and commit both `docs/openapi.json` and `src/lib/api.generated.ts`. Never edit either by hand.
CI's **API description and web app types are up to date** step rebuilds both and fails when they differ from the
committed files.

## Tech stack

| Layer | Technology |
|---|---|
| Server | ASP.NET Core 10 (LTS), controllers, built-in OpenAPI with XML docs (written to `docs/openapi.json` at build time) |
| Data | Entity Framework Core 10, SQLite with [SQLite3 Multiple Ciphers](https://utelle.github.io/SQLite3MultipleCiphers/) (SQLCipher v4 format) |
| Crypto | .NET `AesGcm` and `HKDF`, ASP.NET Core Data Protection, Identity password hasher; in the browser, WebCrypto and Argon2id from `hash-wasm` |
| Web | React 19, TypeScript (wire types generated from the OpenAPI description by openapi-typescript), Vite, Tailwind CSS 4, TanStack Query, Radix UI, react-markdown, fflate (ZIP export in the browser), a service worker for offline reading and encrypted media |
| Tests | xUnit v3, `WebApplicationFactory`, Vitest, Testing Library |
| Container | Multi-stage, multi-architecture build; chiseled Ubuntu 26.04 runtime image (OpenSSL 3.5) |

Architecture, file formats and design decisions: [docs/architecture.md](architecture.md).

---

[← Back to the README](../README.md#documentation)
