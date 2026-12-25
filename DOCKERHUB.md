# Docker Hub copy

Source for the description shown at https://hub.docker.com/r/peixotomdb/deadletter.

## Short description

Local-first message debugging: SMTP capture, Kafka browser, Redis pub/sub, webhook inbox. One image, web UI included.

## Overview

# deadletter

deadletter is a local message debugging tool. Run it next to your app, point your SMTP, Kafka, Redis and webhook clients at it,
and inspect everything from one web UI. Nothing leaves your machine unless you explicitly replay or forward it.

- SMTP sink on `1025` with raw + parsed storage, HTML preview, replay and retention
- Web UI and HTTP API on `8025`
- Webhook catch-all at `/webhooks/*` with Standard Webhooks signature verification and replay
- Optional Kafka (topics, messages, consumer lag, Schema Registry) and Redis (pub/sub, keys) views
- Persistent data in `/data`

## Quick start

```bash
docker run -d \
  --name deadletter \
  -p 1025:1025 \
  -p 8025:8025 \
  -v "$PWD/data:/data" \
  peixotomdb/deadletter:latest
```

Open http://localhost:8025. Send mail to `localhost:1025`. Fire webhooks at `http://localhost:8025/webhooks/anything`.

## With Kafka and Redis

```bash
docker run -d \
  --name deadletter \
  -p 1025:1025 \
  -p 8025:8025 \
  -v "$PWD/data:/data" \
  -e KAFKA_BROKERS=host.docker.internal:9092 \
  -e SCHEMA_REGISTRY_URL=http://host.docker.internal:8081 \
  -e REDIS_ADDR=host.docker.internal:6379 \
  peixotomdb/deadletter:latest
```

## Tags

- `latest`: most recent release
- `X.Y.Z`, `X.Y`, `X`: semver tags, built from the matching git tag
- Platforms: `linux/amd64`, `linux/arm64`. Distroless base image.

## Links

- Source and docs: https://github.com/peixotomdb/deadletter
- Releases and checksums: https://github.com/deadletter-engine/homebrew-deadletter/releases
