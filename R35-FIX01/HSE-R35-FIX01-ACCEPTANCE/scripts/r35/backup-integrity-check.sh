#!/usr/bin/env bash
# R35 backup integrity verifier: existence, non-empty size, SHA256, gzip/archive structure.
# File existence or matching SHA256 alone is NOT proof of database recoverability.
set -uo pipefail
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
# shellcheck source=./r35-common.sh
source "$SCRIPT_DIR/r35-common.sh"

MANIFEST=""
FILE=""
OUT=""
PG_RESTORE_CHECK=0
for arg in "$@"; do
  case "$arg" in
    --manifest=*) MANIFEST="${arg#--manifest=}" ;;
    --file=*) FILE="${arg#--file=}" ;;
    --output=*) OUT="${arg#--output=}" ;;
    --require-pg-restore) PG_RESTORE_CHECK=1 ;;
    --help|-h) sed -n '2,6p' "$0"; exit 0 ;;
    *) r35_die "$R35_EXIT_USAGE" "unknown argument: $arg" ;;
  esac
done
[ -n "$MANIFEST" ] || [ -n "$FILE" ] || r35_die "$R35_EXIT_USAGE" "provide --manifest=FILE or --file=FILE"
[ -n "$OUT" ] || OUT="${TMPDIR:-/tmp}/r35-backup-integrity-$$.json"

verify_one() {
  local expected="$1" path="$2" ok=1
  if [ ! -f "$path" ]; then r35_err "missing: $path"; return 1; fi
  local size sha
  size="$(wc -c < "$path" | tr -d ' ')"
  if [ "$size" -le 0 ]; then r35_err "empty: $path"; return 1; fi
  sha="$(r35_sha256 "$path")"
  if [ "$sha" != "$expected" ]; then r35_err "sha256 mismatch: $path expected=$expected actual=$sha"; ok=0; fi
  case "$path" in
    *.tar.gz)
      if command -v tar >/dev/null 2>&1 && tar -tzf "$path" >/dev/null 2>&1; then r35_log "tar_gzip_ok $path bytes=$size sha256=$sha";
      else r35_err "tar.gz structure failed: $path"; ok=0; fi ;;
    *.gz)
      if command -v gzip >/dev/null 2>&1 && gzip -t "$path" >/dev/null 2>&1; then r35_log "gzip_ok $path bytes=$size sha256=$sha";
      else r35_err "gzip integrity failed: $path"; ok=0; fi ;;
    *.dump)
      if command -v pg_restore >/dev/null 2>&1 && pg_restore --list "$path" >/dev/null 2>&1; then r35_log "pg_restore_list_ok $path bytes=$size sha256=$sha";
      else r35_err "pg_restore --list failed: $path"; ok=0; fi ;;
    *.sql)
      if [ -s "$path" ]; then r35_log "sql_nonempty $path bytes=$size sha256=$sha"; fi ;;
    *) r35_warn "unknown backup extension, size+sha only: $path" ;;
  esac
  if [ "$PG_RESTORE_CHECK" = "1" ] && [[ "$path" != *.dump ]]; then r35_err "--require-pg-restore requested but not a .dump archive: $path"; ok=0; fi
  [ "$ok" = "1" ]
}

RESULT=0
if [ -n "$MANIFEST" ]; then
  [ -f "$MANIFEST" ] || r35_die "$R35_EXIT_FAIL" "manifest not found: $MANIFEST"
  COUNT=0; BAD=0
  BASE="$(cd "$(dirname "$MANIFEST")" && pwd)"
  while IFS= read -r line; do
    [ -n "$line" ] || continue
    expected="${line%%  *}"; rel="${line#*  }"
    case "$rel" in /*|[A-Za-z]:*) path="$rel";; *) path="$BASE/$rel";; esac
    COUNT=$((COUNT+1))
    verify_one "$expected" "$path" || BAD=$((BAD+1))
  done < "$MANIFEST"
  if [ "$COUNT" = "0" ]; then r35_die "$R35_EXIT_FAIL" "manifest empty: $MANIFEST"; fi
  [ "$BAD" = "0" ] || RESULT=1
  r35_log "manifest_files=$COUNT failures=$BAD"
else
  # Single file without manifest: require a sibling .sha256 sidecar; never assume integrity.
  sidecar="${FILE}.sha256"
  [ -f "$sidecar" ] || r35_die "$R35_EXIT_FAIL" "sha256 sidecar not found for single file: $sidecar"
  expected="$(awk '{print $1}' "$sidecar" | head -1)"
  verify_one "$expected" "$FILE" || RESULT=1
fi
cat > "$OUT" <<EOF
{"task":"HSE-R35-BACKUP-INTEGRITY","generatedAt":"$(r35_now)","manifest":"${MANIFEST//\\/\\\\}","file":"${FILE//\\/\\\\}","result":"$([ "$RESULT" = "0" ] && echo PASS || echo FAIL)","note":"integrity != restore validity; execute isolated restore drill separately"}
EOF
r35_log "report=$OUT result=$([ "$RESULT" = "0" ] && echo PASS || echo FAIL)"
exit "$RESULT"