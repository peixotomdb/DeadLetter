<p align="center">
  <img src="deadletter-ui/public/WhiteBackgroundLogo.jpg" alt="deadletter logo" width="420"/>
</p>

<h1 align="center">📮 deadletter</h1>
<h3 align="center"><em>Where messages go to rest.</em></h3>

<p align="center">
  <strong>One binary.</strong> Capture SMTP. Browse Kafka. Watch Redis. Catch webhooks.<br/>
  Local-first. Zero accidental deliveries. No SaaS, no signup, no telemetry.
</p>

<p align="center">
  <a href="https://github.com/peixotomdb/deadletter/releases"><img alt="Release" src="https://img.shields.io/github/v/release/peixotomdb/deadletter?color=blueviolet"></a>
  <a href="https://hub.docker.com/r/peixotomdb/deadletter"><img alt="Docker" src="https://img.shields.io/docker/pulls/peixotomdb/deadletter?color=2496ED&logo=docker&logoColor=white"></a>
  <a href="https://github.com/peixotomdb/deadletter/actions/workflows/go.yml"><img alt="Build" src="https://github.com/peixotomdb/deadletter/actions/workflows/go.yml/badge.svg"></a>
  <img alt="Go" src="https://img.shields.io/badge/go-1.23%2B-00ADD8?logo=go&logoColor=white">
  <img alt="License" src="https://img.shields.io/badge/license-MIT-green">
</p>

```console
$ curl -fsSL https://deadletter.dev/install.sh | bash

🍺 installing deadletter (darwin/arm64)
==> resolving version
✓  version: v1.2.0
==> downloading deadletter_1.2.0_darwin_arm64.tar.gz
==> verifying checksum
✓  checksum ok
==> installing to /usr/local/bin/deadletter

🍺 deadletter installed · 12.8 MB

  $ deadletter up --smtp :1025 --kafka :9092 --redis :6379
```

```console
~ $ deadletter up --smtp :1025 --kafka :9092 --redis :6379
📮 deadletter v1.2.0 · Where messages go to rest
[14:02:18] ● storage   ./data · 0 captured
[14:02:18] ● kafka     brokers :9092
[14:02:18] ● redis     :6379
[14:02:18] ● webhooks  listening on :8025/webhooks/* · 0 stored
[14:02:18] ● smtp      listening on :1025
[14:02:18] ● api       http://localhost:8025

→ open http://localhost:8025
```

---

## Table of Contents

- [Why deadletter?](#why-deadletter)
- [Feature comparison](#feature-comparison)
- [Install](#install)
  - [Homebrew](#homebrew-recommended-on-macoslinux)
  - [curl | bash](#curl--bash)
  - [Docker](#docker)
  - [From source](#from-source)
- [First run & updates](#first-run--updates)
- [Quick start](#quick-start)
- [CLI](#cli)
- [Configuration](#configuration)
- [Architecture](#architecture)
- [Feature reference](#feature-reference)
  - [SMTP capture](#smtp-capture)
  - [Kafka workspace](#kafka-workspace)
  - [Redis workspace](#redis-workspace)
  - [Webhook inbox](#webhook-inbox)
  - [Web UI](#web-ui)
- [HTTP API](#http-api)
- [Server-Sent Events](#server-sent-events)
- [Data model](#data-model)
- [Traffic generators](#traffic-generators)
- [Repository layout](#repository-layout)
- [Operational notes](#operational-notes)
- [What deadletter is not](#what-deadletter-is-not)
- [Contributing](#contributing)
- [License](#license)

---

## Why deadletter?

Dev loops stall when messages disappear. An email that a staging SMTP silently swallowed. A Kafka message you can't find three partitions later. A Redis channel you need to eavesdrop on for thirty seconds. A webhook the remote vendor fired once at 3am.

**deadletter is the single local stop for all of that.** Run it next to your app. Point your SMTP/Kafka/Redis/webhook clients at it. Open the UI. Every message captured, replayable, diffable, durable on disk — never leaving your machine.

- 🏠 **Local-first.** No SaaS, no account, no outbound traffic. The filesystem is the source of truth.
- 📦 **Single binary.** ~19 MB static Go binary, or a distroless Docker image. No JVM, no Node runtime, no Ruby gem chain.
- 🔌 **Four protocols, one UI.** SMTP inbox + Kafka browser + Redis pub/sub + webhook catch-all — sharing config, storage, and live updates.
- 🛡️ **Safe by default.** Replay/forward are opt-in. Captures never leave disk unless you explicitly press the button.
- 🎛️ **Ops-free.** Retention runs in-process. CORS is tunable. SSE keeps the UI live with no websockets to babysit.

---

## Feature comparison

A full matrix against every dev-tool-that-does-one-thing. **deadletter is the only tool that covers all four message surfaces in a single binary.**

| Tool | SMTP | Kafka | Redis | Webhooks | Web UI | Local-first | Single binary | OSS | Pricing |
|---|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|---|
| **📮 deadletter** | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | Free |
| [Mailpit](https://github.com/axllent/mailpit) | ✅ | ❌ | ❌ | ❌ | ✅ | ✅ | ✅ | ✅ | Free |
| [MailHog](https://github.com/mailhog/MailHog) | ✅ | ❌ | ❌ | ❌ | ✅ | ✅ | ✅ | ✅ | Free (unmaintained) |
| [MailCatcher](https://mailcatcher.me) | ✅ | ❌ | ❌ | ❌ | ✅ | ✅ | ❌ (Ruby gem) | ✅ | Free |
| [Mailtrap](https://mailtrap.io) | ✅ | ❌ | ❌ | ❌ | ✅ | ❌ SaaS | ❌ | ❌ | Free tier + paid |
| [webhook.site](https://webhook.site) | ❌ | ❌ | ❌ | ✅ | ✅ | ❌ SaaS | ❌ | partial | Free + paid |
| [Smee.io](https://smee.io) | ❌ | ❌ | ❌ | ✅ | ✅ | ❌ SaaS | ❌ | ✅ | Free |
| [Hookdeck](https://hookdeck.com) | ❌ | ❌ | ❌ | ✅ | ✅ | ❌ SaaS | ❌ | ❌ | Free tier + paid |
| [ngrok](https://ngrok.com) (inspect) | ❌ | ❌ | ❌ | ✅ | ✅ | partial | ✅ | ❌ | Free + paid |
| [Kafka UI (Provectus)](https://github.com/provectus/kafka-ui) | ❌ | ✅ | ❌ | ❌ | ✅ | ✅ | ❌ (JAR/Docker) | ✅ | Free |
| [Redpanda Console](https://github.com/redpanda-data/console) | ❌ | ✅ | ❌ | ❌ | ✅ | ✅ | ✅ | partial | Free + Enterprise |
| [AKHQ](https://akhq.io) | ❌ | ✅ | ❌ | ❌ | ✅ | ✅ | ❌ (JAR/Docker) | ✅ | Free |
| [Conduktor](https://conduktor.io) | ❌ | ✅ | ❌ | ❌ | ✅ | partial | ❌ (Docker) | ❌ | Free tier + paid |
| [RedisInsight](https://redis.io/insight) | ❌ | ❌ | ✅ | ❌ | ✅ | ✅ (desktop) | ✅ | ❌ | Free |
| [Redis Commander](https://github.com/joeferner/redis-commander) | ❌ | ❌ | ✅ | ❌ | ✅ | ✅ | ❌ (Node) | ✅ | Free |

> Tools outside the message-inbox niche (Postman, Wireshark, general log aggregators) are not listed. The matrix focuses on direct substitutes for at least one of deadletter's surfaces.

---

## Install

### Homebrew (recommended on macOS/Linux)

```bash
brew tap peixotomdb/deadletter
brew install deadletter
```

```console
🍺 deadletter installed · 12.8 MB
```

Upgrade with `brew upgrade deadletter`. Run as a background service with `brew services start deadletter`.

### curl | bash

```bash
curl -fsSL https://deadletter.dev/install.sh | bash
```

Downloads the latest release binary for your OS/arch, verifies its SHA256, drops it in `/usr/local/bin`. Respects `NO_COLOR`, `DEADLETTER_VERSION=v1.2.0`, `DEADLETTER_PREFIX=/opt`.

Prefer to read before running? [install.sh](./install.sh) is ~120 lines of plain bash.

### Docker

```bash
docker run --rm -p 1025:1025 -p 8025:8025 \
  -v "$PWD/data:/data" \
  peixotomdb/deadletter:latest
```

Full local stack (deadletter + Kafka + Schema Registry + Redis) via docker compose:

```bash
docker compose up
```

Images are multi-arch (`linux/amd64`, `linux/arm64`), distroless, ~15 MB compressed.

### From source

```bash
git clone https://github.com/peixotomdb/deadletter
cd deadletter
go build -ldflags='-s -w' -o deadletter ./cmd/deadletter
./deadletter up
```

Requires **Go 1.23+**. The binary builds without the UI (the embedded bundle is empty on a fresh clone). The UI is a separate Next.js app in `deadletter-ui/`: `pnpm install && pnpm build`, then either point `--ui-dir` at `deadletter-ui/out`, or copy `deadletter-ui/out/*` into `internal/ui/dist/` before `go build` to embed it, as the release pipeline does. For UI development, `pnpm dev` (port 3000).

---

## First run & updates

On the first launch in a fresh directory, `deadletter up` detects a missing config and drops you into an interactive setup:

```console
$ deadletter up
📮 deadletter setup (first run)

Press Enter for defaults shown in [brackets].

Use recommended defaults? (emails + webhooks, no Kafka/Redis) [Y/n]: 
✓ wrote deadletter-config.json
→ run deadletter up to start.
```

Hit Enter to accept the safe defaults (SMTP + webhooks on, Kafka/Redis off). Answer `n` once if you want to flip on Kafka or Redis and supply their addresses. The wizard writes `deadletter-config.json` next to the binary — re-run it any time with:

```bash
deadletter init          # refuses to overwrite; pass --force to redo
deadletter init --force
```

Headless environments (Docker, CI, piped stdin) skip the wizard and keep the existing default behavior.

### In-place updates

```bash
deadletter update          # fetch latest release, verify sha256, swap the binary
deadletter update --check  # just report what's available
```

No `rm`, no re-running the install script. The updater downloads the release tarball for your OS/arch, verifies the published `checksums.txt`, and atomically replaces the running binary. If the install path needs root (`/usr/local/bin`), re-run with `sudo deadletter update`.

Homebrew users can keep using `brew upgrade deadletter` — same outcome, different delivery.

---

## Quick start

```bash
# start everything on default ports
deadletter up

# point at real infrastructure
deadletter up --smtp :1025 --kafka :9092 --redis :6379

# custom HTTP + data directory
deadletter up --http :9000 --data-dir /var/lib/deadletter
```

Then:

- Point your app's SMTP client at **`localhost:1025`** — no TLS, no auth required.
- Open the UI at **http://localhost:8025**.
- Fire webhooks at **`http://localhost:8025/webhooks/anything`** — captured with full body + headers.
- Browse Kafka topics and consumer-group lag from the Kafka tab.
- Tail Redis pub/sub channels from the Redis tab.

---

## CLI

### `deadletter` — capture server

```
deadletter up [flags]

Flags:
  --smtp ADDR                 SMTP listen address       (default :1025)
  --http ADDR                 HTTP API + UI address     (default :8025)
  --kafka BROKERS             Kafka brokers (comma-separated)
  --redis ADDR                Redis address
  --data-dir PATH             where to store captures   (default ./data)
  --config-path PATH          persisted JSON config     (default ./deadletter-config.json)
  --ui-dir PATH               static UI assets path     (env: DEADLETTER_UI_DIR)
  --http-allow-origins LIST   CORS allowlist            (default *)
  --no-color                  disable ANSI boot output
  --quiet                     silence boot bullet lines

deadletter version       print version
deadletter help          show inline help
```

Legacy `-addr` / `-http-addr` single-dash flags still work for Docker-image back-compat.

### `deadletterctl` — companion CLI

```
deadletterctl list                      # list captured emails
deadletterctl show <id>                 # pretty-print an email as JSON
deadletterctl replay <id>               # trigger replay through configured target
deadletterctl export <id> eml|json      # write to <id>.eml or <id>.json

# Configure via env: DEADLETTER_API=http://host:8025
```

---

## Configuration

Three layers, with **precedence: CLI flag > env var > config file > built-in default**.

### Config file (`deadletter-config.json`)

Auto-created on first run, auto-persisted on UI settings changes.

```json
{
  "replay": {
    "enabled": false,
    "host": "localhost",
    "port": 1025,
    "helo": "deadletter",
    "timeout_seconds": 30
  },
  "retention": { "minutes": 4320 },
  "kafka": {
    "brokers": ["localhost:9092"],
    "sasl":   { "enabled": false, "mechanism": "PLAIN", "username": "", "password": "" },
    "tls":    { "enabled": false, "insecure_skip_verify": false },
    "schema_registry_url": "http://localhost:8081"
  },
  "redis":   { "addr": "localhost:6379", "password": "", "db": 0 },
  "webhook": { "forward_enabled": false, "target_url": "", "timeout_seconds": 10 }
}
```

### Environment variables

| Var | Purpose |
|---|---|
| `DEADLETTER_VERSION` | Version label shown in UI/API (build-time override) |
| `DEADLETTER_UI_DIR` | Static UI assets path (alternative to `--ui-dir`) |
| `KAFKA_BROKERS` | Comma-separated brokers (overrides config file) |
| `SCHEMA_REGISTRY_URL` | Schema Registry base URL |
| `REDIS_ADDR` | Redis host:port |
| `REDIS_PASSWORD` | Redis password |
| `NO_COLOR` | Disable ANSI colors in boot output |

### Ports

| Port | Protocol | What |
|---|---|---|
| `1025` | SMTP | Mail sink |
| `8025` | HTTP | API + UI + webhook catch-all + SSE |
| `9092` | Kafka | Outbound connection (deadletter is a client) |
| `8081` | HTTP | Schema Registry (outbound) |
| `6379` | Redis | Outbound connection |

---

## Architecture

```
       your app / tests / workers
                  │
      ┌───────────┴───────────────────────────────────────┐
      │ SMTP :1025        HTTP /webhooks/*                │
      ▼                   ▼
 ┌──────────┐        ┌──────────┐
 │ smtp srv │        │ webhook  │
 └────┬─────┘        │ capture  │
      │              └────┬─────┘
      ▼                   ▼
 ┌─────────────────────────────────────────────────────┐
 │ filesystem saver  +  in-memory index  +  event bus  │
 └───────────────────────────┬─────────────────────────┘
                             │
      ┌──────────────────────┴──────────────────────┐
      ▼                      ▼                      ▼
 ┌──────────┐          ┌──────────┐           ┌──────────┐
 │ replay   │          │retention │           │  HTTP    │
 │ service  │          │ manager  │           │ API (Gin)│
 └──────────┘          └──────────┘           └────┬─────┘
                                                   │
                                ┌──────────────────┼──────────────────┐
                                ▼                  ▼                  ▼
                           Kafka client       Redis client       SSE → UI
                        (segmentio/kafka-go)  (go-redis)       (Next.js static)
```

**Key runtime facts**

- Filesystem is the source of truth: raw `.eml` + sidecar `.json` per message. Index rebuilds from disk on startup.
- In-memory index is metric/lookup-only — kill the process and state reloads intact.
- Event bus fans out to SSE streams; no websockets, no external queue.
- Kafka/Redis connections are lazy — not needed for SMTP/webhook capture to work.
- No CGO. Static binary. Distroless Docker image.

---

## Feature reference

### SMTP capture

- Standard RFC822 on `:1025`, no auth, no TLS by default.
- Parses MIME multipart, decodes charsets, sanitizes HTML for safe browser preview — raw `.eml` always preserved.
- Duplicate detection on `(sender, subject)` within runtime window.
- **Replay** (opt-in): re-sends stored raw email through a configured SMTP target, with per-message count + last-replayed timestamp.
- **Send-test** endpoint for smoke-checking without a real MTA: `POST /emails/send-test`.

### Kafka workspace

- Brokers overview, cluster metadata.
- Topic list with create/delete, per-topic stats (partitions, message count, bytes).
- Message browser: filter by partition/offset/limit, case-insensitive search across key/value.
- **Live tail over SSE** for any topic-partition.
- Message production with headers.
- Consumer-group list with per-partition lag, offset reset to earliest/latest.
- **Schema Registry**: list subjects, fetch versions, register schemas, delete subjects. Confluent wire-format decode (AVRO, JSON, PROTOBUF).
- Auth: SASL `PLAIN` / `SCRAM-SHA-256` / `SCRAM-SHA-512`, TLS with optional skip-verify.

### Redis workspace

- Server info card: version, mode, connected clients, memory, uptime.
- Database list with key counts.
- Pub/Sub: list channels, publish, **live subscribe over SSE** to channels or patterns.
- Key browser: `SCAN` by pattern with count/limit.

### Webhook inbox

- Generic catch-all at `/webhooks/*` — accepts any HTTP verb, any path.
- Stores raw body, all headers, path, method, query, timestamp.
- Searchable index with total requests + bytes metrics.
- **Replay** to a configured upstream with retry count + delay.
- Optional forward-on-receive for local-to-remote proxying.

### Web UI

Next.js 16 + React 19, Radix UI, Tailwind CSS 4. Statically exported — served directly by the Go binary (no Node runtime in prod).

| Route | What |
|---|---|
| `/` | Dashboard with live traffic counters |
| `/emails` | Inbox with search, rendered+raw preview, replay, export `.eml`/`.json` |
| `/kafka` | Brokers, topics, messages, consumers, schemas, live tail |
| `/redis` | Server info, channels, pub/sub stream, key browser |
| `/webhooks` | Requests with headers, body, replay controls |

Global: dark/light theme, sound on new message, command palette (`⌘K`), settings modal for Kafka/Redis/replay/retention.

---

## HTTP API

Full reference lives in the UI's settings panel. Selected endpoints:

**Health & events**

```
GET  /health
GET  /events                          # SSE: email, replay, retention, kafka, webhook
```

**Emails**

```
GET  /emails                          # list
GET  /emails/:id                      # metadata + parsed body
GET  /emails/:id/raw                  # raw .eml bytes
POST /emails/send-test                # quick sanity check
```

**Replay & retention**

```
GET  /config/replay
PUT  /config/replay
POST /replay                          # body: {"id":"..."}
GET  /config/retention
PUT  /config/retention
POST /retention/cleanup               # respect policy
POST /retention/cleanup/all           # wipe everything
```

**Kafka**

```
GET  /kafka/config | PUT
GET  /kafka/brokers
GET  /kafka/topics | POST | DELETE /kafka/topics/:name
GET  /kafka/topics/:name/messages?partition=&offset=&limit=
POST /kafka/topics/:name/messages
GET  /kafka/topics/:name/tail         # SSE
GET  /kafka/consumers
POST /kafka/consumers/:group/reset
GET  /kafka/schemas
POST /kafka/schemas
POST /kafka/deserialize
```

**Redis**

```
GET  /redis/config | PUT
GET  /redis/info
GET  /redis/databases
GET  /redis/channels
POST /redis/publish
GET  /redis/subscribe/:channel        # SSE
GET  /redis/keys?pattern=&count=
```

**Webhooks**

```
GET  /webhook/requests | :id
POST /webhook/replay
GET  /webhook/config | PUT
POST /webhook/cleanup
ANY  /webhooks/*path                  # catch-all; stored as capture
```

---

## Server-Sent Events

Every live view in the UI is powered by the same bus:

```
event: email.received
data:  { "id": "...", "from": "...", "subject": "..." }

event: webhook.received
data:  { "id": "...", "method": "POST", "path": "/webhooks/stripe" }

event: kafka.tail
data:  { "topic": "...", "partition": 0, "offset": 42, "key": "...", "value": "..." }

event: redis.message
data:  { "channel": "...", "payload": "..." }

event: retention.cleanup
data:  { "removed": 17 }
```

Consume with any EventSource client; no auth on local bind.

---

## Data model

Captures are laid out deterministically on disk:

```
data/
├── 2026-04-18/
│   ├── 14-02-18-123456789.eml        # raw RFC822
│   └── 14-02-18-123456789.json       # metadata + parsed mirror
└── webhooks/
    └── 2026-04-18/
        └── 14-03-01-987654321.json   # request dump
```

The JSON sidecar holds envelope, parsed headers, body parts with charset, size, received_at, `last_replayed`, `replay_count`, duplicate flag. The `.eml` is immutable; only the sidecar mutates (on replay bookkeeping, flag toggles).

---

## Traffic generators

The repo ships a few Python helpers under [`examples/`](./examples), useful for smoke tests and demos:

- [send_email.py](./examples/send_email.py) — single HTML email
- [send_email_ST.py](./examples/send_email_ST.py) — stress-test bulk mailer
- [send_kafka.py](./examples/send_kafka.py) — Kafka producer with AVRO samples
- [mailer-python/](./examples/mailer-python) — templated campaign mailer

---

## Repository layout

```
cmd/
  deadletter/        ← main server binary
  deadletterctl/     ← companion CLI
internal/
  banner/            ← pretty boot output
  config/            ← JSON config store
  events/            ← in-process event bus
  httpapi/           ← Gin handlers (email, kafka, redis, webhook, …)
  kafka/             ← kafka-go wrapper + schema registry client
  redis/             ← go-redis wrapper + pub/sub
  replay/            ← SMTP replay service
  retention/         ← background cleanup
  smtp/              ← SMTP server
  storage/           ← filesystem saver + in-memory index
  webhook/           ← webhook catch-all store + forwarder
deadletter-ui/       ← Next.js 16 app (static export)
Formula/             ← Homebrew formula
install.sh           ← curl | bash installer
Dockerfile           ← distroless multi-stage
docker-compose.yml   ← full stack (deadletter + kafka + redis)
.goreleaser.yml      ← release pipeline
```

---

## Operational notes

- **Safe by default.** Replay and webhook forwarding are both disabled on fresh install. Nothing leaves the host until explicitly enabled.
- **Disk pressure.** Retention defaults to 3 days (`4320` minutes). Manual `/retention/cleanup/all` wipes everything; the UI has the button.
- **CORS.** `*` by default. In shared dev environments set `--http-allow-origins http://localhost:3000,https://dev.internal`.
- **No auth.** deadletter assumes a trusted local bind. Don't expose `:8025` to the public internet without a reverse proxy + auth layer.
- **No telemetry.** No phone-home, no analytics, no update checks. Ever.

---

## What deadletter is not

- **Not a production MTA.** It captures; it doesn't deliver to the real internet. Replay is for re-sending into another sink.
- **Not a Kafka cluster.** It's a client — it needs brokers to browse.
- **Not a long-term archive.** Retention is a hard TTL. Ship to S3 or a proper message warehouse if you need compliance.
- **Not multi-tenant.** One user, one host, one UI. That's the point.

---

## Contributing

Issues and PRs welcome at [github.com/peixotomdb/deadletter](https://github.com/peixotomdb/deadletter/issues).

```bash
go test ./...                      # unit + integration
cd deadletter-ui && pnpm lint      # UI lint
```

---

## License

MIT © 2025 [@peixotomdb](https://github.com/peixotomdb)
