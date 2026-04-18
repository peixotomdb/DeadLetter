// Package ui embeds the static Next.js export produced by `deadletter-ui` so
// the deadletter binary can serve its web UI with zero external files.
//
// The goreleaser build pipeline runs `pnpm build` and copies the export into
// `dist/` before `go build`. For local dev, run `make ui-sync` (or copy
// `deadletter-ui/out/*` into this package's `dist/`) — otherwise FS() returns
// nil and the HTTP layer falls back to disk (--ui-dir) or 404.
package ui

import (
	"embed"
	"io/fs"
)

//go:embed all:dist
var distFS embed.FS

// FS returns the embedded UI rooted at the export top (so "index.html" is a
// valid key). Returns nil when only the placeholder .gitkeep is present —
// i.e. the UI bundle was not built into this binary.
func FS() fs.FS {
	sub, err := fs.Sub(distFS, "dist")
	if err != nil {
		return nil
	}
	if _, err := fs.Stat(sub, "index.html"); err != nil {
		return nil
	}
	return sub
}
