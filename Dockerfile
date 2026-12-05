# syntax=docker/dockerfile:1
#
# Maple Notes: single-container image (React SPA + ASP.NET Core API).
#
# Stages
#   web      Node.js builds the React SPA into static files.
#   build    .NET SDK restores and publishes the server for the target CPU architecture.
#   runtime  Chiseled Ubuntu with the ASP.NET Core runtime: no shell, no package manager, non-root user (UID 1654).
#
# Multi-architecture: the build stages run on the builder's native platform and cross-publish for $TARGETARCH,
# so `docker buildx build --platform linux/amd64,linux/arm64 .` works without emulating the SDK.
#
# Base images are pinned by digest as well as tag, so a re-pushed tag cannot change what goes into a release without a
# commit here. The digest is the multi-architecture index, so every platform still resolves. The monthly maintenance
# routine refreshes them with `python3 scripts/refresh-base-images.py`, which looks up each tag's current digest.

# ---------------------------------------------------------------------------------------------------------------------
FROM --platform=$BUILDPLATFORM node:24-alpine@sha256:c20202e30389495313c0525dea9595a486ff2b09dda6bdf40bf95706e2498a54 AS web
WORKDIR /src
COPY src/maple-web/package.json src/maple-web/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY src/maple-web/ ./
RUN npm run build

# ---------------------------------------------------------------------------------------------------------------------
FROM --platform=$BUILDPLATFORM mcr.microsoft.com/dotnet/sdk:10.0-noble@sha256:cf3f65c82e25016f002204a1940137934f5a368b4fa7084b6b744b08a4832eff AS build
ARG TARGETARCH
WORKDIR /src

# Restore first, in its own layer, so package downloads are cached until a project file changes.
COPY global.json Directory.Build.props Directory.Packages.props .editorconfig ./
COPY src/MapleNotes.Server/MapleNotes.Server.csproj src/MapleNotes.Server/
RUN dotnet restore src/MapleNotes.Server/MapleNotes.Server.csproj -a $TARGETARCH -p:Configuration=Release

COPY src/MapleNotes.Server/ src/MapleNotes.Server/
RUN dotnet publish src/MapleNotes.Server/MapleNotes.Server.csproj \
        --configuration Release --arch $TARGETARCH --no-restore \
        --output /app -p:UseAppHost=false \
    && mkdir -p /data-template

# ---------------------------------------------------------------------------------------------------------------------
# "-extra" adds ICU and time-zone data, needed to export notes grouped by the user's local dates.
FROM mcr.microsoft.com/dotnet/aspnet:10.0-noble-chiseled-extra@sha256:34effe1dcde0312696c4d45bcb8782f8b3f8dbc7b05510e4c80b3d7ba23252b6 AS runtime

LABEL org.opencontainers.image.title="Maple Notes" \
      org.opencontainers.image.description="Self-hosted micro-note taking, encrypted at rest or end to end" \
      org.opencontainers.image.version="1.32.2" \
      org.opencontainers.image.source="https://github.com/supunsarachitha/MapleNotes" \
      org.opencontainers.image.licenses="PolyForm-Noncommercial-1.0.0"

WORKDIR /app

# Application files stay root-owned (read-only for the app user); only the data directory is writable.
COPY --from=build /app ./
COPY --from=web /src/dist ./wwwroot
COPY --from=build --chown=1654:1654 /data-template /app/data

# License terms travel with the binaries (some third-party licenses require it).
COPY LICENSE THIRD-PARTY-NOTICES.md /app/licenses/

ENV ASPNETCORE_HTTP_PORTS=8080 \
    MAPLE_DATA_DIR=/app/data

USER 1654
EXPOSE 8080
VOLUME ["/app/data"]

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
    CMD ["dotnet", "/app/MapleNotes.Server.dll", "--healthcheck"]

ENTRYPOINT ["dotnet", "/app/MapleNotes.Server.dll"]
