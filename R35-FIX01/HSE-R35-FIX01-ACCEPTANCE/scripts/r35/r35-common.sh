#!/usr/bin/env bash
# R35 shared helpers. Never log secret values; callers pass only status messages.
set -uo pipefail

R35_EXIT_OK=0
R35_EXIT_FAIL=1
R35_EXIT_USAGE=2
R35_EXIT_BLOCKED=3

r35_now() { date -u '+%Y-%m-%dT%H:%M:%SZ'; }
r35_log() { printf '[R35][%s] %s\n' "$(r35_now)" "$*"; }
r35_warn() { printf '[R35][WARN][%s] %s\n' "$(r35_now)" "$*" >&2; }
r35_err() { printf '[R35][ERROR][%s] %s\n' "$(r35_now)" "$*" >&2; }
r35_die() { local code="$1"; shift; r35_err "$*"; exit "$code"; }

r35_sha256() {
  local f="$1"
  if command -v sha256sum >/dev/null 2>&1; then sha256sum "$f" | awk '{print $1}';
  elif command -v shasum >/dev/null 2>&1; then shasum -a 256 "$f" | awk '{print $1}';
  else r35_die 1 "sha256sum/shasum not available"; fi
}

r35_require_cmd() {
  local c="$1"
  command -v "$c" >/dev/null 2>&1 || r35_die "$R35_EXIT_BLOCKED" "required command not found: $c"
}

r35_is_local_host() {
  case "${1:-}" in
    127.0.0.1|localhost|::1) return 0 ;;
    *) return 1 ;;
  esac
}

r35_safe_test_db_name() {
  local name="${1:-}"
  [ -n "$name" ] || return 1
  [ "$name" != "safety_dashboard" ] || return 1
  case "$name" in
    test_*|*_test) return 0 ;;
    *) return 1 ;;
  esac
}