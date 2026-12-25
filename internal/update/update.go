// Package update implements `deadletter update` — a self-updater that fetches
// the latest GitHub Release for the current OS/arch, verifies sha256, and
// atomically replaces the running binary.
package update

import (
	"archive/tar"
	"compress/gzip"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"time"
)

const (
	defaultRepo = "deadletter-engine/homebrew-deadletter"
	userAgent   = "deadletter-self-updater"
	httpTimeout = 30 * time.Second
)

// Options controls the update flow.
type Options struct {
	CurrentVersion string    // e.g. v1.2.0
	Repo           string    // defaults to defaultRepo (the public release repo)
	Out            io.Writer // defaults to os.Stdout
	CheckOnly      bool      // if true, only report availability
}

// Run executes the self-update flow.
func Run(opts Options) error {
	if opts.Out == nil {
		opts.Out = os.Stdout
	}
	if opts.Repo == "" {
		opts.Repo = defaultRepo
	}

	out := opts.Out
	fmt.Fprintf(out, "==> checking %s for updates\n", opts.Repo)

	latest, err := fetchLatestTag(opts.Repo)
	if err != nil {
		return fmt.Errorf("fetch latest release: %w", err)
	}

	curr := strings.TrimSpace(opts.CurrentVersion)
	if sameVersion(curr, latest) {
		fmt.Fprintf(out, "✓  already on latest: %s\n", latest)
		return nil
	}

	fmt.Fprintf(out, "✓  latest: %s  (current: %s)\n", latest, curr)
	if opts.CheckOnly {
		fmt.Fprintf(out, "   run 'deadletter update' to install.\n")
		return nil
	}

	osName, arch := runtime.GOOS, runtime.GOARCH
	tarball := fmt.Sprintf("deadletter_%s_%s_%s.tar.gz", strings.TrimPrefix(latest, "v"), osName, arch)
	tarURL := fmt.Sprintf("https://github.com/%s/releases/download/%s/%s", opts.Repo, latest, tarball)
	sumURL := fmt.Sprintf("https://github.com/%s/releases/download/%s/checksums.txt", opts.Repo, latest)

	fmt.Fprintf(out, "==> downloading %s\n", tarball)
	tarBytes, err := httpGet(tarURL)
	if err != nil {
		return fmt.Errorf("download tarball: %w", err)
	}

	fmt.Fprintf(out, "==> verifying checksum\n")
	sumBody, err := httpGet(sumURL)
	if err != nil {
		return fmt.Errorf("download checksums: %w", err)
	}
	if err := verifyChecksum(tarball, tarBytes, sumBody); err != nil {
		return fmt.Errorf("checksum: %w", err)
	}
	fmt.Fprintf(out, "✓  checksum ok\n")

	bin, err := extractBinary(tarBytes, "deadletter")
	if err != nil {
		return fmt.Errorf("extract binary: %w", err)
	}

	target, err := resolveExecutable()
	if err != nil {
		return fmt.Errorf("resolve executable: %w", err)
	}

	fmt.Fprintf(out, "==> installing to %s\n", target)
	if err := replaceBinary(target, bin); err != nil {
		return fmt.Errorf("replace binary: %w", err)
	}

	fmt.Fprintf(out, "\n🍺 deadletter updated · %s → %s\n", curr, latest)
	return nil
}

// -- HTTP helpers -----------------------------------------------------------

var httpClient = &http.Client{Timeout: httpTimeout}

func httpGet(url string) ([]byte, error) {
	req, err := http.NewRequest(http.MethodGet, url, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", userAgent)
	resp, err := httpClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode >= 300 {
		return nil, fmt.Errorf("http %d: %s", resp.StatusCode, url)
	}
	return io.ReadAll(resp.Body)
}

func fetchLatestTag(repo string) (string, error) {
	body, err := httpGet("https://api.github.com/repos/" + repo + "/releases/latest")
	if err != nil {
		return "", err
	}
	var payload struct {
		TagName string `json:"tag_name"`
	}
	if err := json.Unmarshal(body, &payload); err != nil {
		return "", err
	}
	tag := strings.TrimSpace(payload.TagName)
	if tag == "" {
		return "", errors.New("no tag_name in release response")
	}
	return tag, nil
}

// FetchLatest returns the latest release tag for repo (defaults to the
// built-in deadletter repo when empty). Exposed for callers that want the
// version without running a full update flow.
func FetchLatest(repo string) (string, error) {
	if repo == "" {
		repo = defaultRepo
	}
	return fetchLatestTag(repo)
}

// SameVersion reports whether two version strings refer to the same release,
// ignoring a leading "v" and surrounding whitespace.
func SameVersion(a, b string) bool {
	return sameVersion(a, b)
}

// -- checksum ---------------------------------------------------------------

func verifyChecksum(name string, data, sumsFile []byte) error {
	want, err := findSum(name, sumsFile)
	if err != nil {
		return err
	}
	got := sha256.Sum256(data)
	if hex.EncodeToString(got[:]) != want {
		return fmt.Errorf("sha256 mismatch")
	}
	return nil
}

func findSum(name string, sums []byte) (string, error) {
	for _, raw := range strings.Split(string(sums), "\n") {
		line := strings.TrimSpace(raw)
		if line == "" {
			continue
		}
		parts := strings.Fields(line)
		if len(parts) != 2 {
			continue
		}
		if parts[1] == name || parts[1] == "*"+name {
			return strings.ToLower(parts[0]), nil
		}
	}
	return "", fmt.Errorf("no checksum entry for %s", name)
}

// -- tar extraction ---------------------------------------------------------

func extractBinary(tarGz []byte, wantName string) ([]byte, error) {
	gz, err := gzip.NewReader(strings.NewReader(string(tarGz)))
	if err != nil {
		return nil, err
	}
	defer gz.Close()

	tr := tar.NewReader(gz)
	for {
		hdr, err := tr.Next()
		if errors.Is(err, io.EOF) {
			break
		}
		if err != nil {
			return nil, err
		}
		base := filepath.Base(hdr.Name)
		if base != wantName {
			continue
		}
		if hdr.Typeflag != tar.TypeReg {
			continue
		}
		buf, err := io.ReadAll(tr)
		if err != nil {
			return nil, err
		}
		return buf, nil
	}
	return nil, fmt.Errorf("binary %q not found in archive", wantName)
}

// -- binary replacement -----------------------------------------------------

func resolveExecutable() (string, error) {
	exe, err := os.Executable()
	if err != nil {
		return "", err
	}
	if resolved, err := filepath.EvalSymlinks(exe); err == nil {
		exe = resolved
	}
	return exe, nil
}

// replaceBinary writes new bytes next to the target, chmods 0755, then renames
// atomically on the same filesystem. Works for running binaries on Unix.
func replaceBinary(target string, data []byte) error {
	dir := filepath.Dir(target)
	tmp, err := os.CreateTemp(dir, ".deadletter.new.*")
	if err != nil {
		if os.IsPermission(err) {
			return fmt.Errorf("%w — try: sudo deadletter update", err)
		}
		return err
	}
	tmpPath := tmp.Name()
	cleanup := func() { _ = os.Remove(tmpPath) }

	if _, err := tmp.Write(data); err != nil {
		_ = tmp.Close()
		cleanup()
		return err
	}
	if err := tmp.Close(); err != nil {
		cleanup()
		return err
	}
	if err := os.Chmod(tmpPath, 0o755); err != nil {
		cleanup()
		return err
	}
	if err := os.Rename(tmpPath, target); err != nil {
		cleanup()
		if os.IsPermission(err) {
			return fmt.Errorf("%w — try: sudo deadletter update", err)
		}
		return err
	}
	return nil
}

// -- version comparison -----------------------------------------------------

func sameVersion(a, b string) bool {
	return normalize(a) == normalize(b)
}

func normalize(v string) string {
	v = strings.TrimSpace(v)
	v = strings.TrimPrefix(v, "v")
	return v
}
