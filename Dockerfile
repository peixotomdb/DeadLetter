# syntax=docker/dockerfile:1

FROM --platform=$BUILDPLATFORM golang:1.23 AS backend-build
WORKDIR /src
ARG TARGETOS
ARG TARGETARCH

COPY go.mod go.sum ./
RUN go mod download

COPY . .
RUN CGO_ENABLED=0 GOOS=$TARGETOS GOARCH=$TARGETARCH go build -ldflags="-s -w" -o /bin/deadletter ./cmd/deadletter

FROM --platform=$BUILDPLATFORM node:22-bookworm-slim AS ui-build
WORKDIR /ui
ENV NEXT_TELEMETRY_DISABLED=1 \
    NODE_ENV=production \
    CI=true

COPY deadletter-ui/package.json deadletter-ui/pnpm-lock.yaml ./
RUN corepack enable && pnpm install --frozen-lockfile
COPY deadletter-ui .
RUN pnpm build

FROM gcr.io/distroless/base-debian12
WORKDIR /app

COPY --from=backend-build /bin/deadletter /usr/local/bin/deadletter
COPY --from=ui-build /ui/out /ui

EXPOSE 1025 8025
VOLUME ["/data"]

ENV DEADLETTER_DATA_DIR=/data \
    DEADLETTER_CONFIG_PATH=/data/deadletter-config.json \
    DEADLETTER_UI_DIR=/ui

ENTRYPOINT ["/usr/local/bin/deadletter"]
CMD ["-addr", ":1025", "-http-addr", ":8025", "-data-dir", "/data", "-config-path", "/data/deadletter-config.json", "-http-allow-origins", "*"]
