# syntax=docker/dockerfile:1

# ── Go backend ──────────────────────────────────────────────
FROM --platform=$BUILDPLATFORM golang:1.26 AS backend
WORKDIR /src
ARG TARGETOS TARGETARCH
ARG DEADLETTER_VERSION=dev
ENV DEADLETTER_VERSION=$DEADLETTER_VERSION

COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 GOOS=$TARGETOS GOARCH=$TARGETARCH \
    go build -ldflags="-s -w" -o /bin/deadletter ./cmd/deadletter

# ── Next.js static export ──────────────────────────────────
FROM --platform=$BUILDPLATFORM node:22-bookworm-slim AS ui
WORKDIR /ui
ARG DEADLETTER_VERSION=dev
ENV NEXT_TELEMETRY_DISABLED=1 NODE_ENV=production CI=true \
    NEXT_PUBLIC_DEADLETTER_VERSION=$DEADLETTER_VERSION

COPY deadletter-ui/package.json deadletter-ui/pnpm-lock.yaml ./
RUN corepack enable && corepack prepare pnpm@10.30.0 --activate && pnpm install --frozen-lockfile --ignore-scripts
COPY deadletter-ui .
RUN pnpm build

# ── Final image ────────────────────────────────────────────
FROM gcr.io/distroless/base-debian12
WORKDIR /app
ARG DEADLETTER_VERSION=dev

LABEL org.opencontainers.image.title="deadLetter" \
      org.opencontainers.image.description="Capture, inspect, and debug messages across protocols" \
      org.opencontainers.image.source="https://github.com/peixotomdb/deadletter" \
      org.opencontainers.image.version=$DEADLETTER_VERSION

COPY --from=backend /bin/deadletter /usr/local/bin/deadletter
COPY --from=ui      /ui/out         /ui

EXPOSE 1025 8025
VOLUME ["/data"]

ENV DEADLETTER_UI_DIR=/ui \
    DEADLETTER_VERSION=$DEADLETTER_VERSION

ENTRYPOINT ["/usr/local/bin/deadletter"]
CMD [ \
  "-addr",              ":1025",  \
  "-http-addr",         ":8025",  \
  "-data-dir",          "/data",  \
  "-config-path",       "/data/deadletter-config.json", \
  "-http-allow-origins","*"       \
]
