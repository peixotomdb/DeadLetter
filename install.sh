#!/usr/bin/env bash
# deadLetter installer: curl -fsSL https://deadletter.peixotomdb.com/install.sh | bash
#
# Downloads the latest release binary from GitHub for your OS/arch,
# verifies the SHA256, installs to /usr/local/bin (or $DEADLETTER_PREFIX/bin),
# and prints a Homebrew-style confirmation.
#
# Flags (env):
#   DEADLETTER_VERSION=v1.2.0     pin a specific version (default: latest)
#   DEADLETTER_PREFIX=/usr/local  install prefix (binary goes in $PREFIX/bin)
#   DEADLETTER_REPO=peixotomdb/deadletter
#   NO_COLOR=1                    disable ANSI colors
#   DEADLETTER_INSECURE_SKIP_VERIFY=1  install even if checksums.txt cannot be fetched (not recommended)

set -euo pipefail

REPO="${DEADLETTER_REPO:-deadletter-engine/homebrew-deadletter}"
PREFIX="${DEADLETTER_PREFIX:-/usr/local}"
VERSION="${DEADLETTER_VERSION:-latest}"

# -- colors ------------------------------------------------------------------
if [ -t 1 ] && [ -z "${NO_COLOR:-}" ]; then
  C_RESET=$'\033[0m'
  C_BOLD=$'\033[1m'
  C_DIM=$'\033[90m'
  C_GREEN=$'\033[32m'
  C_YELLOW=$'\033[33m'
  C_RED=$'\033[31m'
  C_CYAN=$'\033[36m'
else
  C_RESET='' C_BOLD='' C_DIM='' C_GREEN='' C_YELLOW='' C_RED='' C_CYAN=''
fi

step()  { printf '%s==>%s %s\n' "$C_CYAN" "$C_RESET" "$1"; }
ok()    { printf '%s✓%s  %s\n' "$C_GREEN" "$C_RESET" "$1"; }
warn()  { printf '%s!%s  %s\n' "$C_YELLOW" "$C_RESET" "$1" >&2; }
die()   { printf '%sx%s  %s\n' "$C_RED" "$C_RESET" "$1" >&2; exit 1; }

# -- detect os/arch ----------------------------------------------------------
detect_os() {
  case "$(uname -s)" in
    Darwin) echo darwin ;;
    Linux)  echo linux ;;
    MINGW*|MSYS*|CYGWIN*|Windows_NT)
      die "Windows is not supported by this installer. Download the windows zip from https://github.com/$REPO/releases or use Docker: docker run peixotomdb/deadletter" ;;
    *) die "unsupported OS: $(uname -s). Download a release from https://github.com/$REPO/releases or use Docker: docker run peixotomdb/deadletter" ;;
  esac
}

detect_arch() {
  case "$(uname -m)" in
    x86_64|amd64) echo amd64 ;;
    arm64|aarch64) echo arm64 ;;
    *) die "unsupported arch: $(uname -m)" ;;
  esac
}

# -- resolve version ---------------------------------------------------------
resolve_version() {
  if [ "$VERSION" != "latest" ]; then
    echo "$VERSION"; return
  fi
  curl -fsSL "https://api.github.com/repos/$REPO/releases/latest" \
    | awk -F'"' '/"tag_name":/ {print $4; exit}'
}

# -- human byte size ---------------------------------------------------------
human_size() {
  local bytes="$1"
  awk -v b="$bytes" 'BEGIN {
    split("B KB MB GB", u, " ")
    i = 1
    while (b >= 1024 && i < 4) { b /= 1024; i++ }
    printf (i == 1 ? "%d %s" : "%.1f %s"), b, u[i]
  }'
}

# -- install -----------------------------------------------------------------
main() {
  local os arch version tarball url tmpdir bin bin_dir size

  os="$(detect_os)"
  arch="$(detect_arch)"

  printf '%s🍺%s %sinstalling deadLetter%s %s(%s/%s)%s\n' \
    "$C_YELLOW" "$C_RESET" "$C_BOLD" "$C_RESET" "$C_DIM" "$os" "$arch" "$C_RESET"

  step "resolving version"
  version="$(resolve_version)"
  [ -n "$version" ] || die "could not resolve latest version from $REPO"
  ok "version: $version"

  tarball="deadletter_${version#v}_${os}_${arch}.tar.gz"
  url="https://github.com/$REPO/releases/download/$version/$tarball"

  step "downloading $tarball"
  tmpdir="$(mktemp -d)"
  trap 'rm -rf "${tmpdir:-}"' EXIT
  if ! curl -fsSL --progress-bar -o "$tmpdir/$tarball" "$url"; then
    die "download failed: $url"
  fi

  # SHA256 verification against the checksums.txt that every release ships.
  # Fails closed: no checksums, no install. DEADLETTER_INSECURE_SKIP_VERIFY=1
  # is the only way past this, and it says so loudly.
  if curl -fsSL -o "$tmpdir/checksums.txt" \
       "https://github.com/$REPO/releases/download/$version/checksums.txt" 2>/dev/null; then
    step "verifying checksum"
    expected="$(awk -v f="$tarball" '$2 == f || $2 == "*" f { print $1; exit }' "$tmpdir/checksums.txt")"
    [ -n "$expected" ] || die "checksums.txt has no entry for $tarball; refusing to install"
    actual="$(shasum -a 256 "$tmpdir/$tarball" | awk '{ print $1 }')"
    [ "$expected" = "$actual" ] || die "checksum mismatch for $tarball; refusing to install"
    ok "checksum ok"
  elif [ "${DEADLETTER_INSECURE_SKIP_VERIFY:-}" = "1" ]; then
    warn "DEADLETTER_INSECURE_SKIP_VERIFY=1 set: installing an unverified binary"
  else
    die "could not fetch checksums.txt for $version; refusing to install an unverified binary (set DEADLETTER_INSECURE_SKIP_VERIFY=1 to override)"
  fi

  step "extracting"
  tar -xzf "$tmpdir/$tarball" -C "$tmpdir"
  [ -f "$tmpdir/deadletter" ] || die "archive missing 'deadletter' binary"

  bin_dir="$PREFIX/bin"
  if [ ! -d "$bin_dir" ]; then
    mkdir -p "$bin_dir" 2>/dev/null || sudo mkdir -p "$bin_dir"
  fi
  bin="$bin_dir/deadletter"

  step "installing to $bin"
  if install -m 0755 "$tmpdir/deadletter" "$bin" 2>/dev/null; then :
  else sudo install -m 0755 "$tmpdir/deadletter" "$bin"
  fi

  # size (after install)
  if stat -f%z "$bin" >/dev/null 2>&1; then
    size="$(stat -f%z "$bin")"          # macOS/BSD
  else
    size="$(stat -c%s "$bin")"          # GNU
  fi

  printf '\n%s🍺%s %sdeadLetter installed%s %s· %s%s\n\n' \
    "$C_YELLOW" "$C_RESET" "$C_BOLD" "$C_RESET" "$C_DIM" "$(human_size "$size")" "$C_RESET"

  printf '  %s$%s deadletter up --smtp :1025 --kafka :9092 --redis :6379\n\n' "$C_DIM" "$C_RESET"
  printf '  docs: %shttps://github.com/peixotomdb/DeadLetter%s\n' "$C_CYAN" "$C_RESET"
}

main "$@"
