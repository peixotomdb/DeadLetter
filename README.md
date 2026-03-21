<p align="center">
  <img src="deadletter-ui/public/WhiteBackgroundLogo.jpg" alt="Deadletter logo" width="420"/>
</p>

<h1 align="center">📮 deadLetter</h1>
<h3 align="center">Where Messages Go to Rest</h3>

<p align="center">
  Local-first message observability for development.<br/>
  Capture SMTP traffic. Inspect raw and rendered email safely. Browse Kafka. Monitor Redis.<br/>
  One backend. One UI. Zero accidental deliveries by default.
</p>

<p align="center">
  <strong>SMTP sink</strong> · <strong>HTTP API</strong> · <strong>Static Web UI</strong> · <strong>Kafka tools</strong> · <strong>Redis tools</strong> · <strong>SSE live updates</strong>
</p>

---

## Table of Contents

- [What Is deadLetter?](#what-is-deadletter)
- [Why It Exists](#why-it-exists)
- [Feature Matrix](#feature-matrix)
- [Architecture](#architecture)
- [Fastest Start: Run From Docker Hub](#fastest-start-run-from-docker-hub)
- [Build And Run The Local Docker Image](#build-and-run-the-local-docker-image)
- [Full Local Stack With Docker Compose](#full-local-stack-with-docker-compose)
- [Development From Source](#development-from-source)
- [Running Modes](#running-modes)
- [Configuration](#configuration)
- [Ports](#ports)
- [UI Routes](#ui-routes)
- [Data Model And Storage](#data-model-and-storage)
- [HTTP API Reference](#http-api-reference)
- [Server-Sent Events](#server-sent-events)
- [CLI](#cli)
- [Traffic Generators And Test Helpers](#traffic-generators-and-test-helpers)
- [Repository Layout](#repository-layout)
- [Operational Notes And Safety](#operational-notes-and-safety)
- [What deadLetter Is Not](#what-deadletter-is-not)

---

## What Is deadLetter?

`deadLetter` is a local development workspace for message debugging.

At its core, it is a tiny SMTP sink:

- your application sends mail to `deadLetter` instead of a real provider
- `deadLetter` accepts the message, stores the raw `.eml`, extracts metadata, parses MIME bodies, and indexes the result in memory
- you inspect everything from a web UI, a JSON HTTP API, or the bundled CLI

But it does not stop at email.

The current project also includes:

- a Kafka module for browsing brokers, topics, partitions, consumer groups, schemas, and messages
- a Redis module for Pub/Sub monitoring, live subscriptions over SSE, server info, channels, and key discovery
- live backend events so the UI updates as traffic arrives
- replay and retention controls so captured email can be resent intentionally and cleaned up automatically

This makes `deadLetter` less like a toy fake inbox and more like a compact message debugging cockpit for local environments, QA rigs, demos, CI helpers, and internal platform teams.

---

## Why It Exists

Because message-driven development is annoying when your tooling is thin.

You do not want to:

- point development builds at real SMTP providers
- lose the raw message source while trying to debug HTML rendering
- spin up five different dashboards just to inspect email, Kafka, and Redis traffic
- guess whether a background worker actually emitted the event it promised to emit
- accidentally deliver test email to a real user

`deadLetter` is built for that gap:

- **safe by default**: email replay is disabled until you explicitly enable it
- **filesystem-backed**: raw emails and metadata survive process restarts
- **fast to boot**: one Go binary, one HTTP server, optional static UI
- **friendly to automation**: clean JSON endpoints and SSE streams
- **friendly to humans**: searchable UI, rendered previews, settings, exports, and test helpers

---

## Feature Matrix

| Area | What deadLetter does |
| --- | --- |
| SMTP capture | Accepts SMTP traffic on `:1025`, stores raw `.eml` plus JSON state, and rebuilds the in-memory index on startup |
| Email inspection | Lists messages, fetches full metadata, fetches raw RFC822 payloads, and shows parsed MIME content |
| HTML preview | Renders sanitized HTML email safely while preserving the original raw source on disk |
| Duplicate detection | Flags likely repeated emails based on sender + subject activity within a short time window |
| Replay | Re-sends a captured message to a configured SMTP target when replay is explicitly enabled |
| Retention | Keeps messages for a configurable duration and can run manual or scheduled cleanup |
| Live backend events | Streams backend events over SSE for email, replay, retention, and Kafka activity |
| Kafka observability | Connects to Kafka, lists brokers/topics, browses messages, tails live partitions, manages topics, inspects consumers, resets offsets |
| Schema Registry | Lists subjects, fetches versions, registers schemas, deletes subjects, and deserializes Confluent wire-format payloads |
| Redis observability | Connects to Redis, fetches server info, lists channels, publishes messages, subscribes live, lists keys, and inspects DB usage |
| Web UI | Static-exportable Next.js UI with home dashboard, inbox, Kafka workspace, Redis workspace, settings, theme toggle, and sound toggles |
| CLI | Bundled `deadletterctl` supports listing, showing, replaying, and exporting emails |
| Docker | Single multi-stage image that bundles the Go backend and exported UI |
| Compose | Ready-made local stack for `deadLetter + Kafka + Schema Registry + Redis` |

---

## Architecture

```mermaid
flowchart LR
  APP["Your app / tests / workers"] --> SMTP["SMTP sink :1025"]
  SMTP --> STORE["Filesystem storage (/data or ./data)"]
  STORE --> INDEX["In-memory index"]
  INDEX --> API["HTTP API :8025"]
  API --> UI["Static Web UI"]
  API --> CLI["deadletterctl"]
  API --> SSE["SSE streams"]
  API <--> KAFKA["Kafka + Schema Registry (optional)"]
  API <--> REDIS["Redis (optional)"]
```

### Key runtime facts

- The **filesystem is the source of truth** for captured email.
- The **in-memory index** exists for fast listing, metrics, timeline generation, repeated-message detection, and replay counters.
- The **UI can be served by the same Go server** when `-ui-dir` or `DEADLETTER_UI_DIR` is set.
- Kafka and Redis support are **optional**. The core SMTP sink does not require them.

---

## Fastest Start: Run From Docker Hub

If someone outside the repo just wants the product running immediately, this is the shortest path:

```bash
docker pull peixotomdb/deadletter:latest

docker run -d \
  --name deadletter \
  -p 1025:1025 \
  -p 8025:8025 \
  -v "$PWD/data:/data" \
  peixotomdb/deadletter:latest
```

Then open:

- UI + API: [http://localhost:8025](http://localhost:8025)
- SMTP sink: `localhost:1025`

What this gives you:

- the Go backend
- the exported web UI
- persisted runtime data under `./data`
- persisted settings under `./data/deadletter-config.json`

### Docker Hub quick test

```bash
python3 send_email.py --host 127.0.0.1 --port 1025 --count 3
```

Then visit:

- [http://localhost:8025/emails](http://localhost:8025/emails)

### Docker Hub with external Kafka and Redis

If you already have Kafka or Redis running elsewhere, you can wire them in at container start:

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

On Linux, replace `host.docker.internal` with your actual host IP or use an appropriate Docker network strategy.

---

## Build And Run The Local Docker Image

If you want to build the image yourself instead of pulling from Docker Hub:

```bash
docker build -t deadletter:local .

docker run -d \
  --name deadletter-local \
  -p 1025:1025 \
  -p 8025:8025 \
  -v "$PWD/data:/data" \
  deadletter:local
```

This uses the same deployment model as the published image:

- Go backend compiled statically
- exported Next.js UI copied into the image
- runtime data persisted under `/data`

---

## Full Local Stack With Docker Compose

The repository includes a compose stack that starts:

- `deadletter`
- Kafka
- Schema Registry
- Redis

Run:

```bash
docker compose up --build
```

Services exposed by default:

- `deadletter`: `1025` (SMTP), `8025` (UI + API)
- `kafka`: `9092`
- `schema-registry`: `8081`
- `redis`: internal-only by default in the provided compose file

Once booted:

- UI: [http://localhost:8025](http://localhost:8025)
- Kafka module: [http://localhost:8025/kafka](http://localhost:8025/kafka)
- Redis module: [http://localhost:8025/redis](http://localhost:8025/redis)

### Kafka-only infra for local backend development

If you only want Kafka + Schema Registry and prefer to run the Go backend locally:

```bash
docker compose -f docker-compose.kafka.yml up -d
```

---

## Development From Source

### Prerequisites

- Go `1.24.x` toolchain
- Node.js `22+`
- `pnpm` via Corepack
- Docker, if you want the optional Kafka/Redis stack
- Python 3, if you want to use the included traffic generators

### 1. Run the backend only

```bash
go run ./cmd/deadletter \
  -addr ":1025" \
  -http-addr ":8025" \
  -data-dir ./data \
  -config-path ./deadletter-config.json \
  -http-allow-origins "*"
```

This starts:

- SMTP on `localhost:1025`
- HTTP API on `localhost:8025`

If you do not pass `-ui-dir`, you still get the API, but not the static exported UI.

### 2. Run backend + UI in development mode

Backend:

```bash
go run ./cmd/deadletter \
  -addr ":1025" \
  -http-addr ":8025" \
  -data-dir ./data \
  -config-path ./deadletter-config.json \
  -http-allow-origins "http://localhost:3000"
```

Frontend:

```bash
cd deadletter-ui
corepack enable
pnpm install
NEXT_PUBLIC_API_BASE_URL=http://localhost:8025 pnpm dev
```

Then open:

- UI dev server: [http://localhost:3000](http://localhost:3000)
- Backend API: [http://localhost:8025](http://localhost:8025)

### 3. Run the optional Kafka infra for local development

```bash
docker compose up kafka schema-registry
```

The provided `docker-compose.yml` keeps Redis internal-only by default. If you want a locally running backend on your host machine to connect to Redis in Docker, either:

- uncomment the `6379:6379` port mapping in `docker-compose.yml` and start `redis`
- or run Redis separately on your host

Then run the backend locally with Kafka enabled:

```bash
KAFKA_BROKERS=localhost:9092 \
SCHEMA_REGISTRY_URL=http://localhost:8081 \
go run ./cmd/deadletter \
  -addr ":1025" \
  -http-addr ":8025" \
  -data-dir ./data \
  -config-path ./deadletter-config.json \
  -http-allow-origins "http://localhost:3000"
```

If you also exposed Redis on the host, add:

```bash
REDIS_ADDR=localhost:6379
```

### 4. Build the static UI and serve everything from the Go server

```bash
cd deadletter-ui
corepack enable
pnpm install
pnpm build

cd ..
go run ./cmd/deadletter \
  -addr ":1025" \
  -http-addr ":8025" \
  -data-dir ./data \
  -config-path ./deadletter-config.json \
  -ui-dir ./deadletter-ui/out
```

This is the same deployment model used by the final Docker image.

---

## Running Modes

### Mode 1: SMTP sink only

Use the backend alone and point your app to:

- host: `127.0.0.1`
- port: `1025`

### Mode 2: SMTP sink + local UI

Run Go locally and Next.js on `localhost:3000`.

### Mode 3: Single binary/server with static UI

Build the UI once, serve it from `deadLetter`, and expose just `:8025`.

### Mode 4: Full local message lab

Run `deadLetter` plus Kafka, Schema Registry, and Redis via Docker Compose.

---

## Configuration

`deadLetter` has three configuration layers:

1. CLI flags
2. JSON config file
3. environment variables for Kafka/Redis/UI overrides

### CLI flags

| Flag | Default | Purpose |
| --- | --- | --- |
| `-addr` | `:1025` | SMTP listen address |
| `-http-addr` | `:8025` | HTTP API listen address |
| `-data-dir` | `data` | where captured email artifacts are stored |
| `-http-allow-origins` | `*` | CORS allowlist for separate frontend development |
| `-config-path` | `deadletter-config.json` | persisted JSON config path |
| `-ui-dir` | empty unless `DEADLETTER_UI_DIR` is set | directory containing static UI assets |

### Environment variables

| Variable | Purpose |
| --- | --- |
| `DEADLETTER_VERSION` | backend/runtime version label exposed by the API and logs |
| `DEADLETTER_UI_DIR` | alternate way to point the backend at exported UI assets |
| `KAFKA_BROKERS` | comma-separated Kafka brokers, overrides persisted Kafka config |
| `SCHEMA_REGISTRY_URL` | Schema Registry base URL, overrides persisted Kafka config |
| `REDIS_ADDR` | Redis address, overrides persisted Redis config |
| `REDIS_PASSWORD` | Redis password, overrides persisted Redis config |
| `NEXT_PUBLIC_DEADLETTER_VERSION` | frontend build-time version label used in the UI |
| `NEXT_PUBLIC_API_BASE_URL` | frontend API base URL for standalone UI development |
| `NEXT_TELEMETRY_DISABLED` | used by the UI build image |

For the Docker image, `DEADLETTER_VERSION` and `NEXT_PUBLIC_DEADLETTER_VERSION` are wired from the same image build/runtime value so the backend and UI stay aligned.

### Config file shape

The config file persists replay, retention, Kafka, and Redis settings.

Example:

```json
{
  "replay": {
    "enabled": false,
    "host": "localhost",
    "port": 1025,
    "helo": "deadletter",
    "timeout_seconds": 30
  },
  "retention": {
    "minutes": 4320
  },
  "kafka": {
    "brokers": ["localhost:9092"],
    "sasl": {
      "enabled": false,
      "mechanism": "PLAIN",
      "username": "",
      "password": ""
    },
    "tls": {
      "enabled": false,
      "insecure_skip_verify": false
    },
    "schema_registry_url": "http://localhost:8081"
  },
  "redis": {
    "addr": "localhost:6379",
    "password": "",
    "db": 0
  }
}
```

### Defaults

#### Replay defaults

- disabled: `false`
- host: `localhost`
- port: `1025`
- HELO: `deadletter`
- timeout: `30s`

#### Retention defaults

- `3 days` (`4320` minutes)
- maximum allowed retention: `365 days`

#### Kafka defaults

- brokers: `localhost:9092`
- no auth
- no TLS

#### Redis defaults

- address: `localhost:6379`
- DB: `0`

---

## Ports

| Port | Protocol | Meaning |
| --- | --- | --- |
| `1025` | SMTP | incoming email sink |
| `8025` | HTTP | API and, when configured, the static UI |
| `9092` | Kafka | optional local Kafka broker |
| `8081` | HTTP | optional Schema Registry |
| `6379` | Redis | optional Redis |

---

## UI Routes

When the exported UI is being served by the Go backend, these routes are available:

| Route | Purpose |
| --- | --- |
| `/` | home dashboard |
| `/emails` | email inbox, detail view, replay/export controls |
| `/kafka` | Kafka overview, topics, partitions, consumers, schemas |
| `/redis` | Redis overview, channels, live subscription, keys |

### UI highlights

#### Email UI

- searchable inbox
- read/unread filters
- sender/time sorting
- rendered HTML preview
- raw body and raw headers panes
- download `.eml`
- download `.json`
- replay selected email
- duplicate highlighting
- command palette
- keyboard shortcuts
- live updates via SSE

#### Kafka UI

- cluster overview cards
- brokers page
- searchable topic list
- topic creation and deletion
- per-partition browsing
- live tail over SSE
- message production
- message export
- consumer lag overview
- offset reset actions
- schema inspection
- message deserialization via Schema Registry

#### Redis UI

- server overview
- channel list
- live Pub/Sub stream
- channel detail page
- publish form
- message detail panel
- key search by pattern

#### Global UI behavior

- settings dialog
- theme toggle
- sound toggle
- static export friendly

---

## Data Model And Storage

### Filesystem layout

Captured email is stored by day:

```text
data/
  2026-03-21/
    153045-1742571045123456789.eml
    153045-1742571045123456789.json
```

Each accepted email produces:

- one raw RFC822 file: `*.eml`
- one JSON state file: `*.json`

### Email JSON shape

The API exposes email records in this form:

```json
{
  "immutable": {
    "id": "153045-1742571045123456789",
    "received_at": "2026-03-21T15:30:45Z",
    "size_bytes": 4821,
    "envelope": {
      "from": "System Notifications <noreply@example.test>",
      "to": ["alice@example.test"]
    },
    "headers": {
      "subject": "Password reset request",
      "date": "Sat, 21 Mar 2026 15:30:45 +0000"
    },
    "paths": {
      "raw": "data/2026-03-21/153045-1742571045123456789.eml",
      "state": "data/2026-03-21/153045-1742571045123456789.json"
    }
  },
  "state": {
    "indexed_at": "2026-03-21T15:30:45Z",
    "last_replayed": "0001-01-01T00:00:00Z",
    "replay_count": 0,
    "flags": []
  },
  "derived": {
    "repeated": false
  },
  "parsed": {
    "headers": {
      "content-type": ["multipart/alternative; boundary=..."],
      "subject": ["Password reset request"]
    },
    "bodies": [
      {
        "content_type": "text/plain",
        "content": "This is an automated test email.",
        "size_bytes": 32
      },
      {
        "content_type": "text/html",
        "charset": "utf-8",
        "content": "<!doctype html>...",
        "size_bytes": 2048,
        "sanitized": true
      }
    ]
  }
}
```

### Important storage semantics

- `immutable` is intended to never change after capture
- `state` is mutable and tracks replay counters and timestamps
- the in-memory index is rebuilt from the JSON files on startup
- HTML preview content is sanitized before rendering in the UI
- raw source is still preserved exactly in the `.eml`

### Duplicate detection

An email is marked as `derived.repeated = true` when the system observes the same effective repetition signature within a short runtime window.

Current signature:

- normalized sender
- normalized subject

This powers the duplicate badge in the inbox UI.

### Retention behavior

- the retention manager runs periodically in the background
- default cleanup interval is `1 hour`
- manual cleanup is also available over HTTP
- cleanup removes both `.json` and `.eml` artifacts

---

## HTTP API Reference

### Base URL

By default:

```text
http://localhost:8025
```

### Response conventions

- JSON endpoints return standard JSON objects
- raw email uses `Content-Type: message/rfc822`
- streaming endpoints use `text/event-stream`
- most failures return:

```json
{
  "error": "..."
}
```

---

### Health And Core Status

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/health` | overall runtime health, version, uptime, email metrics, timeline, replay config, retention config |
| `GET` | `/events` | backend event stream over SSE |

Example:

```bash
curl -s http://localhost:8025/health | jq
```

Health response shape:

```json
{
  "version": "v1.2.0",
  "uptime_seconds": 123,
  "metrics": {
    "total_emails": 10,
    "total_bytes": 24576,
    "last_ids": ["153045-...", "153012-..."]
  },
  "timeline": [
    "Last email received just now from noreply@example.test",
    "3 emails captured in the last 5 minutes."
  ],
  "smtp": {
    "addr": ":1025",
    "status": "listening"
  },
  "http": {
    "addr": ":8025",
    "status": "listening"
  },
  "storage": {
    "data_dir": "data"
  },
  "replay": {
    "config": {
      "enabled": false,
      "host": "localhost",
      "port": 1025,
      "helo": "deadletter",
      "timeout_seconds": 30
    }
  },
  "retention": {
    "config": {
      "minutes": 4320
    }
  }
}
```

---

### Email Capture Endpoints

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/emails` | list all captured email records, newest first |
| `GET` | `/emails/:id` | fetch one captured email with parsed details |
| `GET` | `/emails/:id/raw` | fetch the raw `.eml` payload |

Examples:

```bash
curl -s http://localhost:8025/emails | jq
```

```bash
curl -s http://localhost:8025/emails/<id> | jq
```

```bash
curl -s http://localhost:8025/emails/<id>/raw
```

List response:

```json
{
  "items": [
    {
      "immutable": {},
      "state": {},
      "derived": {}
    }
  ]
}
```

Detail response:

```json
{
  "item": {
    "immutable": {},
    "state": {},
    "derived": {},
    "parsed": {}
  }
}
```

---

### Replay Configuration And Replay Actions

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/config/replay` | read current replay configuration |
| `PUT` | `/config/replay` | update replay configuration |
| `POST` | `/replay` | replay one captured email by ID |

#### Replay config payload

```json
{
  "enabled": true,
  "host": "localhost",
  "port": 1025,
  "helo": "deadletter",
  "timeout_seconds": 30
}
```

Example:

```bash
curl -X PUT http://localhost:8025/config/replay \
  -H 'Content-Type: application/json' \
  -d '{
    "enabled": true,
    "host": "localhost",
    "port": 1025,
    "helo": "deadletter",
    "timeout_seconds": 30
  }'
```

Replay request:

```json
{
  "id": "153045-1742571045123456789"
}
```

Replay response:

```json
{
  "result": {
    "id": "153045-1742571045123456789",
    "success": true,
    "message": "replay completed",
    "destination": "localhost:1025",
    "envelope_from": "noreply@example.test",
    "envelope_to": ["alice@example.test"],
    "duration_ms": 12
  }
}
```

Notes:

- replay is **disabled by default**
- replay uses the stored raw email plus stored envelope metadata
- replay increments `replay_count` and updates `last_replayed`

---

### Retention Configuration And Cleanup

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/config/retention` | read the current retention policy |
| `PUT` | `/config/retention` | update retention in minutes or days |
| `POST` | `/retention/cleanup` | run cleanup using retention policy or the `scope` query param |
| `POST` | `/retention/cleanup/all` | delete all stored email immediately |

Retention config payloads:

```json
{
  "minutes": 1440
}
```

or

```json
{
  "days": 7
}
```

Cleanup examples:

```bash
curl -X POST http://localhost:8025/retention/cleanup
```

```bash
curl -X POST "http://localhost:8025/retention/cleanup?scope=all"
```

```bash
curl -X POST http://localhost:8025/retention/cleanup/all
```

Cleanup response:

```json
{
  "summary": {
    "deleted_ids": ["153045-...", "152901-..."],
    "count": 2,
    "freed_bytes": 9216
  }
}
```

---

### Kafka Endpoints

All Kafka endpoints live under `/kafka`.

Kafka is optional. If the backend cannot reach Kafka, these endpoints may return `503` or `502` depending on the situation.

#### Kafka config and cluster status

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/kafka/config` | fetch current Kafka connection config and connectivity status |
| `PUT` | `/kafka/config` | replace Kafka connection config |
| `GET` | `/kafka/brokers` | list broker nodes |

Kafka config example:

```json
{
  "brokers": ["localhost:9092"],
  "sasl": {
    "enabled": false,
    "mechanism": "PLAIN",
    "username": "",
    "password": ""
  },
  "tls": {
    "enabled": false,
    "insecure_skip_verify": false
  },
  "schema_registry_url": "http://localhost:8081"
}
```

#### Topics

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/kafka/topics` | list topics, partitions, replication, and aggregated message counts |
| `POST` | `/kafka/topics` | create a topic |
| `GET` | `/kafka/topics/:name` | get one topic with offsets and message count |
| `DELETE` | `/kafka/topics/:name` | delete a topic |

Create topic payload:

```json
{
  "name": "orders",
  "partitions": 3,
  "replication_factor": 1
}
```

#### Message browsing and production

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/kafka/topics/:name/messages` | browse topic messages |
| `GET` | `/kafka/topics/:name/tail` | live SSE tail for a topic partition |
| `POST` | `/kafka/topics/:name/messages` | produce one message |

Browse query parameters:

| Param | Meaning |
| --- | --- |
| `partition` | partition number, default `0` |
| `offset` | starting offset; `-1` means latest N, `-2` means earliest |
| `limit` | number of records, default `50`, max `500` |
| `search` | case-insensitive search against key and value |

Example:

```bash
curl -s "http://localhost:8025/kafka/topics/orders/messages?partition=0&offset=-1&limit=20" | jq
```

Produce payload:

```json
{
  "topic": "orders",
  "key": "order-123",
  "value": "{\"status\":\"created\"}",
  "headers": {
    "content-type": "application/json",
    "source": "checkout-service"
  }
}
```

Message record shape:

```json
{
  "partition": 0,
  "offset": 14,
  "key": "order-123",
  "value": "{\"status\":\"created\"}",
  "raw_value": "eyJzdGF0dXMiOiJjcmVhdGVkIn0=",
  "headers": {
    "content-type": "application/json"
  },
  "timestamp": "2026-03-21T18:10:00Z"
}
```

#### Consumer groups

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/kafka/consumers` | list consumer groups |
| `GET` | `/kafka/consumers/:groupId` | fetch one consumer group with offsets and lag |
| `POST` | `/kafka/consumers/:groupId/reset` | reset offsets for a topic to earliest or latest |

Reset payload:

```json
{
  "topic": "orders",
  "to": "latest"
}
```

#### Schema Registry

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/kafka/schemas` | list schema subjects |
| `GET` | `/kafka/schemas/:subject` | fetch a schema version, defaults to `latest` |
| `POST` | `/kafka/schemas/:subject` | register a new schema version |
| `DELETE` | `/kafka/schemas/:subject` | delete a subject |

Optional query parameter:

- `version=latest`
- `version=1`
- `version=2`

Register payload:

```json
{
  "schema": "{\"type\":\"record\",\"name\":\"OrderCreated\",\"fields\":[{\"name\":\"id\",\"type\":\"string\"}]}",
  "schemaType": "AVRO"
}
```

#### Message deserialization

| Method | Path | Purpose |
| --- | --- | --- |
| `POST` | `/kafka/deserialize` | decode a Confluent wire-format payload using Schema Registry |

Payload:

```json
{
  "value": "AAAAAAABew=="
}
```

Optional field:

```json
{
  "value": "AAAAAAABew==",
  "schema_registry_url": "http://localhost:8081"
}
```

Response:

```json
{
  "deserialized": "{\"id\":\"123\"}",
  "schema_id": 1,
  "schema_type": "AVRO"
}
```

Notes:

- the input must be base64
- the payload must use the Confluent wire format
- supported schema types: `AVRO`, `JSON`, `PROTOBUF`

---

### Redis Endpoints

All Redis endpoints live under `/redis`.

Redis is optional. If Redis is not configured or reachable, these endpoints may return `503` or `502`.

#### Redis config and server info

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/redis/config` | fetch Redis connection config and connectivity status |
| `PUT` | `/redis/config` | replace Redis connection config |
| `GET` | `/redis/info` | basic server info and current DB key count |
| `GET` | `/redis/databases` | list databases with key counts |

Redis config payload:

```json
{
  "addr": "localhost:6379",
  "password": "",
  "db": 0
}
```

#### Channels and publishing

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/redis/channels` | list active Pub/Sub channels |
| `POST` | `/redis/publish` | publish one message to a channel |
| `GET` | `/redis/subscribe/:channel` | live SSE stream for a channel |
| `GET` | `/redis/subscribe` | live SSE stream for all matching channels |

List channels query parameter:

- `pattern=*`

Publish payload:

```json
{
  "channel": "notifications",
  "message": "{\"type\":\"welcome\"}"
}
```

Publish response:

```json
{
  "published": true,
  "channel": "notifications",
  "receivers": 1
}
```

#### Keys

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/redis/keys` | scan keys by pattern |

Query parameters:

| Param | Meaning |
| --- | --- |
| `pattern` | match pattern, default `*` |
| `limit` | maximum returned keys, default `100` |

Example:

```bash
curl -s "http://localhost:8025/redis/keys?pattern=user:*&limit=50" | jq
```

Key response:

```json
{
  "keys": ["user:1", "user:2"],
  "count": 2
}
```

---

## Server-Sent Events

### Global backend event stream

`GET /events`

Each SSE message is emitted as:

```text
data: {"type":"...","timestamp":"...","payload":{...}}
```

Example:

```bash
curl -N http://localhost:8025/events
```

### Event types emitted by the backend

| Event type | When it happens | Payload highlights |
| --- | --- | --- |
| `email.received` | a new email is captured | `id`, `from`, `subject`, `repeated` |
| `replay.started` | replay begins | `id`, `destination` |
| `replay.completed` | replay succeeds | `id`, `destination`, `duration_ms` |
| `replay.failed` | replay fails | `id`, `destination`, `error` |
| `retention.cleanup` | cleanup completes | `scope`, `retention_minutes`, `deleted`, `freed_bytes`, `ids` |
| `kafka.topic.created` | topic is created via API | `name` |
| `kafka.topic.deleted` | topic is deleted via API | `name` |
| `kafka.message.produced` | message is produced via API | `topic`, `key` |
| `kafka.offsets.reset` | consumer offsets are reset | `group_id`, `topic`, `to` |
| `kafka.message.received` | Kafka watcher emits topic activity | `topic`, `key`, `partition`, `offset` |

### Kafka live tail stream

`GET /kafka/topics/:name/tail?partition=0`

Each event is a serialized `MessageRecord`.

### Redis live streams

- `GET /redis/subscribe/:channel`
- `GET /redis/subscribe?pattern=*`

Each event is a serialized `ChannelMessage`:

```json
{
  "channel": "notifications",
  "pattern": "*",
  "payload": "{\"type\":\"welcome\"}",
  "timestamp": 1742571045123
}
```

---

## CLI

The repository includes a small CLI for email operations:

```bash
go run ./cmd/deadletterctl list
go run ./cmd/deadletterctl show <id>
go run ./cmd/deadletterctl replay <id>
go run ./cmd/deadletterctl export <id> eml
go run ./cmd/deadletterctl export <id> json
```

CLI options:

```bash
go run ./cmd/deadletterctl -h
```

API base URL can be changed with:

```bash
DEADLETTER_API=http://localhost:8025 go run ./cmd/deadletterctl list
```

or:

```bash
go run ./cmd/deadletterctl -api http://localhost:8025 list
```

### CLI behavior

- `list` prints a compact table-like line per message
- `show` prints one email as formatted JSON
- `replay` triggers the HTTP replay endpoint
- `export ... eml` writes `<id>.eml`
- `export ... json` writes `<id>.json`

---

## Traffic Generators And Test Helpers

The repository ships with several helpers to generate realistic development traffic.

### Random HTML-only email sender

```bash
python3 send_email.py --host 127.0.0.1 --port 1025 --count 10
```

What it does:

- sends randomized HTML-only emails
- varies sender, recipient, and subject
- helps validate HTML rendering and sanitization

### SMTP stress sender

```bash
python3 send_email_ST.py --host 127.0.0.1 --port 1025 --workers 50 --rate 10 --duration 30
```

What it does:

- opens many SMTP workers
- pushes high traffic through the sink
- useful for UI responsiveness and retention tests

### Kafka sample producer

Install dependency:

```bash
pip install kafka-python-ng
```

Run:

```bash
python3 send_kafka.py --broker localhost:9092 --topics 5 --messages 50
```

What it does:

- creates realistic sample topics
- produces JSON messages with keys and headers
- helps exercise the Kafka UI and API quickly

### Bulk HTML mailer with templates

```bash
python3 mailer-python/send-bulk-email.py
```

This helper uses:

- realistic recipient CSV data
- bundled email templates
- concurrent workers
- embedded branding assets from the UI

Bundled templates:

- `password_reset.html`
- `verify_email.html`
- `account_notification.html`
- `build_success.html`
- `test_alert.html`
- `weekly_report.html`
- `security_notice.html`

---

## Repository Layout

| Path | Purpose |
| --- | --- |
| `cmd/deadletter` | main Go application entrypoint |
| `cmd/deadletterctl` | CLI for interacting with the HTTP API |
| `internal/smtp` | SMTP server and session handling |
| `internal/storage` | email persistence, parsing, indexing, cleanup |
| `internal/httpapi` | Gin router, handlers, SSE, UI route serving |
| `internal/replay` | SMTP replay service |
| `internal/retention` | retention manager and cleanup scheduling |
| `internal/events` | in-process event bus |
| `internal/kafka` | Kafka admin, browsing, consumer, schema, and tail logic |
| `internal/redis` | Redis client wrapper for info, pub/sub, and keys |
| `internal/config` | persisted runtime settings store |
| `deadletter-ui` | Next.js web UI, exported statically for production image |
| `mailer-python` | richer email traffic generator with templates |
| `send_email.py` | quick email generator |
| `send_email_ST.py` | SMTP stress test helper |
| `send_kafka.py` | Kafka fixture producer |
| `Dockerfile` | multi-stage backend + UI production image |
| `docker-compose.yml` | full local stack |
| `docker-compose.kafka.yml` | Kafka + Schema Registry only |

---

## Operational Notes And Safety

### Safe defaults

- replay starts disabled
- email is captured locally instead of delivered externally
- HTML preview is sanitized for browser display

### Persistence model

- email survives restart because it is stored on disk
- replay and retention settings survive restart if `config-path` points to a persisted file
- Kafka and Redis settings are also persisted through the same config store

### CORS

If you run the UI separately on another origin, make sure the backend allows that origin:

```bash
-http-allow-origins "http://localhost:3000"
```

Use `*` only when that matches your local development needs.

### Recommended deployment scope

`deadLetter` is intended for:

- local development
- ephemeral shared dev stacks
- QA environments
- CI support tooling
- internal demos

It is **not** intended to be an internet-facing, multi-tenant production mail service.

---

## What deadLetter Is Not

To set expectations clearly:

- it is not a production SMTP relay
- it is not a deliverability platform
- it is not a full mail provider replacement
- it is not an authenticated public SaaS control plane
- it is not a permanent Kafka or Redis operations console for large production estates

It is a focused developer tool: capture, inspect, debug, replay intentionally, and move on.

---

## Useful Command Recap

### Run from source

```bash
go run ./cmd/deadletter \
  -addr ":1025" \
  -http-addr ":8025" \
  -data-dir ./data \
  -config-path ./deadletter-config.json \
  -http-allow-origins "http://localhost:3000"
```

### Run the UI in dev mode

```bash
cd deadletter-ui
corepack enable
pnpm install
NEXT_PUBLIC_API_BASE_URL=http://localhost:8025 pnpm dev
```

### Run from Docker Hub

```bash
docker run -d \
  --name deadletter \
  -p 1025:1025 \
  -p 8025:8025 \
  -v "$PWD/data:/data" \
  peixotomdb/deadletter:latest
```

### Run full stack

```bash
docker compose up --build
```

### Send test email

```bash
python3 send_email.py --host 127.0.0.1 --port 1025 --count 5
```

### Produce Kafka test data

```bash
pip install kafka-python-ng
python3 send_kafka.py --broker localhost:9092 --topics 5 --messages 50
```

### Health check

```bash
curl -s http://localhost:8025/health | jq
```

---

<p align="center">
  Built for debugging the messages you were never meant to send for real.
</p>
