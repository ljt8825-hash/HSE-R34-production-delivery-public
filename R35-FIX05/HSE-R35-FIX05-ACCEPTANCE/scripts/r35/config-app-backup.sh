#!/usr/bin/env bash
# R35 non-database backup packager: deployment config snapshot, app version metadata, and deployment scripts.
# This creates an integrity-verifiable archive of files; it does NOT prove database restorability.
# Secrets are not printed. If an env file is included via --env-file it is copied with mode 600 into the backup root.
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"
# shellcheck source=./r35-common.sh
source "$SCRIPT_DIR/r35-common.sh"

BACKUP_ROOT=""
ENV_FILE=""
LABEL="manual"
for arg in "$@"; do
  case "$arg" in
    --backup-root=*) BACKUP_ROOT="${arg#--backup-root=}" ;;
    --env-file=*) ENV_FILE="${arg#--env-file=}" ;;
    --label=*) LABEL="${arg#--label=}" ;;
    --help|-h) sed -n '2,6p' "$0"; exit 0 ;;
    *) r35_die "$R35_EXIT_USAGE" "unknown argument: $arg" ;;
  esac
done
[ -n "$BACKUP_ROOT" ] || r35_die "$R35_EXIT_USAGE" "--backup-root=DIR is required"
command -v tar >/dev/null 2>&1 || r35_die "$R35_EXIT_FAIL" "tar not available"
command -v sha256sum >/dev/null 2>&1 || command -v shasum >/dev/null 2>&1 || r35_die "$R35_EXIT_FAIL" "sha256 tool not available"

STAMP="$(date -u '+%Y%m%dT%H%M%SZ')"
PACK_DIR="$BACKUP_ROOT/config-app-$STAMP-$LABEL"
STAGE="$PACK_DIR/stage"
mkdir -p "$STAGE"
cleanup() { rm -rf "$STAGE"; }
trap cleanup EXIT

# 1. Application version metadata (never secrets).
if command -v git >/dev/null 2>&1 && git -C "$ROOT" rev-parse --git-dir >/dev/null 2>&1; then
  {
    echo "generated_at=$(r35_now)"
    echo "git_commit=$(git -C "$ROOT" rev-parse HEAD 2>/dev/null || echo unknown)"
    echo "git_tree=$(git -C "$ROOT" rev-parse HEAD^{tree} 2>/dev/null || echo unknown)"
    echo "git_branch=$(git -C "$ROOT" rev-parse --abbrev-ref HEAD 2>/dev/null || echo unknown)"
    echo "git_status_porcelain_lines=$(git -C "$ROOT" status --porcelain 2>/dev/null | wc -l | tr -d ' ')"
  } > "$STAGE/app-version.txt"
else
  echo "generated_at=$(r35_now) git_commit=unknown git_tree=unknown git_branch=unknown" > "$STAGE/app-version.txt"
fi

# 2. Deployment configuration / scripts snapshot.
cp -a "$ROOT/deploy" "$STAGE/deploy"
if [ -d "$ROOT/scripts/deploy" ]; then cp -a "$ROOT/scripts/deploy" "$STAGE/scripts-deploy"; fi
if [ -d "$ROOT/server/db/migrations" ]; then
  cp -a "$ROOT/server/db/migrations" "$STAGE/migrations"
fi
for f in docker-compose.yml docker-compose.prod.yml docker-compose.production.yml package.json server/package.json; do
  [ -f "$ROOT/$f" ] || continue
  mkdir -p "$STAGE/$(dirname "$f")"
  cp -a "$ROOT/$f" "$STAGE/$f"
done

# 3. Optional env file snapshot. Copied only; never echoed/logged.
if [ -n "$ENV_FILE" ]; then
  [ -f "$ENV_FILE" ] || r35_die "$R35_EXIT_FAIL" "--env-file not found: $ENV_FILE"
  mkdir -p "$STAGE/env"
  cp "$ENV_FILE" "$STAGE/env/$(basename "$ENV_FILE")"
  chmod 600 "$STAGE/env/$(basename "$ENV_FILE")" 2>/dev/null || true
fi

# 4. Per-file SHA256 manifest inside archive, then archive + sidecar.
( cd "$STAGE" && find . -type f ! -name 'MANIFEST.sha256' -print0 | sort -z | xargs -0 sha256sum > MANIFEST.sha256 )
ARCHIVE="$PACK_DIR/config-app-$STAMP-$LABEL.tar.gz"
tar -czf "$ARCHIVE" -C "$STAGE" .
ARCHIVE_SHA="$(r35_sha256 "$ARCHIVE")"
printf '%s  %s\n' "$ARCHIVE_SHA" "$(basename "$ARCHIVE")" > "$ARCHIVE.sha256"
ARCHIVE_BYTES="$(wc -c < "$ARCHIVE" | tr -d ' ')"
cat > "$PACK_DIR/backup-report.json" <<EOF
{"task":"HSE-R35-CONFIG-APP-BACKUP","generatedAt":"$(r35_now)","label":"$LABEL","archive":"$(basename "$ARCHIVE")","bytes":$ARCHIVE_BYTES,"sha256":"$ARCHIVE_SHA","includesEnvFile":$([ -n "$ENV_FILE" ] && echo true || echo false),"note":"non-database backup; verify with backup-integrity-check.sh; restore drill is separate"}
EOF
r35_log "backup_archive=$ARCHIVE bytes=$ARCHIVE_BYTES sha256=$ARCHIVE_SHA"
r35_log "backup_report=$PACK_DIR/backup-report.json"