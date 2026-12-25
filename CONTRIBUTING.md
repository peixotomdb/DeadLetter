# Contributing to deadletter

Thanks for taking the time. Bug reports, docs fixes and features are all welcome.

## Before you start

- Open an issue first for anything beyond a small fix, so we can agree on the approach.
- Keep pull requests focused. One change per PR is much easier to review and release.
- Commit messages follow [Conventional Commits](https://www.conventionalcommits.org/). The release pipeline
  reads the first line of the merge commit: `feat:` bumps the minor version, `fix:` bumps the patch,
  a `!` or a `BREAKING CHANGE:` footer bumps the major. Anything else (`docs:`, `chore:`, `refactor:`)
  does not cut a release.

## Development setup

Requirements: Go 1.26+, Node 20+ and pnpm 9+ (for the UI), Docker (optional, for the Kafka/Redis stack).

```bash
git clone https://github.com/peixotomdb/deadletter
cd deadletter

# backend only: serves the API, UI bundle is empty on a fresh clone
make build && ./deadletter up

# full build with the UI embedded, same as the release pipeline
make all && ./deadletter up
```

For UI work, run the Next.js dev server against a running backend:

```bash
./deadletter up                      # terminal 1, API on :8025
cd deadletter-ui && pnpm dev         # terminal 2, UI on :3000 with hot reload
```

Need Kafka, Schema Registry and Redis locally? `docker compose -f docker-compose.kafka.yml up` brings up
Kafka and the registry; the full `docker compose up` also builds and runs deadletter itself.

## Checks

Run these before opening a PR. CI runs the same set.

```bash
make test        # go vet, gofmt check, go test
cd deadletter-ui && pnpm typecheck && pnpm build   # TypeScript must typecheck and the static export must still build
```

`make ui-check` runs the same two UI steps from the repo root.

Go code is formatted with `gofmt`. UI code is TypeScript + React; keep it consistent with the surrounding files.

## Project layout

```
cmd/deadletter/         server binary (SMTP, HTTP API, UI, webhook catch-all)
cmd/deadletterctl/      companion CLI that talks to the HTTP API
cmd/deadletter-menu/    macOS menu-bar companion (CGO, darwin only)
internal/httpapi/       Gin handlers, one file per surface
internal/smtp/          SMTP server and session handling
internal/storage/       filesystem persistence and in-memory index
internal/kafka/         kafka-go wrapper, Schema Registry client, deserialization
internal/redis/         go-redis wrapper and pub/sub
internal/webhook/       webhook store, forwarder and Standard Webhooks verification
internal/ui/            //go:embed of the Next.js export
deadletter-ui/          Next.js app (static export)
examples/               Python traffic generators for demos and smoke tests
```

## Reporting a security issue

Please do not open a public issue. See [SECURITY.md](./SECURITY.md).
