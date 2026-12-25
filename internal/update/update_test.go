package update

import (
	"archive/tar"
	"bytes"
	"compress/gzip"
	"crypto/sha256"
	"encoding/hex"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestNormalize(t *testing.T) {
	cases := map[string]string{
		"v1.2.3":     "1.2.3",
		"1.2.3":      "1.2.3",
		"  v1.2.3  ": "1.2.3",
		"":           "",
		"v":          "",
		"vv1.0":      "v1.0",
	}
	for in, want := range cases {
		if got := normalize(in); got != want {
			t.Errorf("normalize(%q) = %q, want %q", in, got, want)
		}
	}
}

func TestSameVersion(t *testing.T) {
	cases := []struct {
		a, b string
		want bool
	}{
		{"v1.2.3", "1.2.3", true},
		{"1.2.3", "v1.2.3", true},
		{" v1.2.3\n", "1.2.3", true},
		{"v1.2.3", "v1.2.4", false},
		{"", "", true},
		{"dev", "v1.0.0", false},
		{"V1.2.3", "1.2.3", false},
	}
	for _, tc := range cases {
		if got := SameVersion(tc.a, tc.b); got != tc.want {
			t.Errorf("SameVersion(%q, %q) = %v, want %v", tc.a, tc.b, got, tc.want)
		}
	}
}

func TestFindSum(t *testing.T) {
	sums := []byte(strings.Join([]string{
		"",
		"ABCDEF  deadletter_1.0.0_darwin_arm64.tar.gz",
		"123456 *deadletter_1.0.0_linux_amd64.tar.gz",
		"malformed line with three parts here",
		"   ",
	}, "\n"))

	cases := []struct {
		name    string
		want    string
		wantErr bool
	}{
		{name: "deadletter_1.0.0_darwin_arm64.tar.gz", want: "abcdef"},
		{name: "deadletter_1.0.0_linux_amd64.tar.gz", want: "123456"},
		{name: "deadletter_1.0.0_windows_amd64.tar.gz", wantErr: true},
	}
	for _, tc := range cases {
		got, err := findSum(tc.name, sums)
		if tc.wantErr {
			if err == nil {
				t.Errorf("findSum(%q) expected error", tc.name)
			}
			continue
		}
		if err != nil {
			t.Errorf("findSum(%q): %v", tc.name, err)
			continue
		}
		if got != tc.want {
			t.Errorf("findSum(%q) = %q, want %q", tc.name, got, tc.want)
		}
	}
}

func TestVerifyChecksum(t *testing.T) {
	data := []byte("binary payload")
	sum := sha256.Sum256(data)
	hexSum := hex.EncodeToString(sum[:])
	sums := []byte(hexSum + "  pkg.tar.gz\n")

	if err := verifyChecksum("pkg.tar.gz", data, sums); err != nil {
		t.Errorf("matching checksum rejected: %v", err)
	}
	if err := verifyChecksum("pkg.tar.gz", []byte("tampered"), sums); err == nil || !strings.Contains(err.Error(), "mismatch") {
		t.Errorf("tampered payload accepted: %v", err)
	}
	if err := verifyChecksum("other.tar.gz", data, sums); err == nil {
		t.Errorf("missing entry should fail")
	}
}

func buildTarGz(t *testing.T, entries map[string][]byte, dirs ...string) []byte {
	t.Helper()
	var buf bytes.Buffer
	gz := gzip.NewWriter(&buf)
	tw := tar.NewWriter(gz)
	for _, dir := range dirs {
		if err := tw.WriteHeader(&tar.Header{Name: dir, Typeflag: tar.TypeDir, Mode: 0o755}); err != nil {
			t.Fatalf("write dir header: %v", err)
		}
	}
	for name, content := range entries {
		if err := tw.WriteHeader(&tar.Header{Name: name, Typeflag: tar.TypeReg, Mode: 0o755, Size: int64(len(content))}); err != nil {
			t.Fatalf("write header: %v", err)
		}
		if _, err := tw.Write(content); err != nil {
			t.Fatalf("write content: %v", err)
		}
	}
	if err := tw.Close(); err != nil {
		t.Fatalf("close tar: %v", err)
	}
	if err := gz.Close(); err != nil {
		t.Fatalf("close gzip: %v", err)
	}
	return buf.Bytes()
}

func TestExtractBinary(t *testing.T) {
	archive := buildTarGz(t, map[string][]byte{
		"README.md":                   []byte("docs"),
		"deadletter_1.0.0/deadletter": []byte("#!/bin/sh\necho hi\n"),
	}, "deadletter_1.0.0")

	got, err := extractBinary(archive, "deadletter")
	if err != nil {
		t.Fatalf("extractBinary: %v", err)
	}
	if string(got) != "#!/bin/sh\necho hi\n" {
		t.Errorf("extracted = %q", got)
	}

	if _, err := extractBinary(archive, "missing"); err == nil {
		t.Errorf("expected an error for a missing binary")
	}
	if _, err := extractBinary([]byte("not gzip"), "deadletter"); err == nil {
		t.Errorf("expected an error for a non gzip archive")
	}
}

func TestReplaceBinaryIsAtomicAndExecutable(t *testing.T) {
	dir := t.TempDir()
	target := filepath.Join(dir, "deadletter")
	if err := os.WriteFile(target, []byte("old"), 0o600); err != nil {
		t.Fatalf("seed target: %v", err)
	}

	if err := replaceBinary(target, []byte("new")); err != nil {
		t.Fatalf("replaceBinary: %v", err)
	}

	data, err := os.ReadFile(target)
	if err != nil {
		t.Fatalf("read target: %v", err)
	}
	if string(data) != "new" {
		t.Errorf("target content = %q, want new", data)
	}
	info, err := os.Stat(target)
	if err != nil {
		t.Fatalf("stat: %v", err)
	}
	if perm := info.Mode().Perm(); perm != 0o755 {
		t.Errorf("perm = %o, want 755", perm)
	}

	entries, err := os.ReadDir(dir)
	if err != nil {
		t.Fatalf("ReadDir: %v", err)
	}
	if len(entries) != 1 {
		t.Errorf("temp file left behind: %d entries in %s", len(entries), dir)
	}
}

func TestReplaceBinaryFailsOnMissingDirectory(t *testing.T) {
	target := filepath.Join(t.TempDir(), "no-such-dir", "deadletter")
	if err := replaceBinary(target, []byte("x")); err == nil {
		t.Fatalf("expected an error when the target directory does not exist")
	}
}
