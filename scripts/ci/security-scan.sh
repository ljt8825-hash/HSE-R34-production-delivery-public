#!/usr/bin/env bash
# HSE CI security scan helpers.
#
# Contract for `secret-scan <workspace>`:
#   exit 0 = scan executed and no findings
#   exit 1 = scan executed and security findings detected (blocking)
#   exit 2 = scan failed to execute or failed to write results (blocking)
#
# R30 WP-B: secret-scan now scans the ENTIRE workspace text tree (not only the
# legacy seven directories), including docs / acceptance / tests / root configs
# and shell / PowerShell / SQL / YAML / JSON / JS / TS / Vue / WXML files.
# Generated directories (node_modules/dist/coverage/build/...), binary files,
# lock/minified files, scanner self implementation and the security/ output dir
# are the only exclusions. The legacy seven required roots are still checked
# fail-closed (exit 2 if any is missing) to preserve the R26 contract.
#
# Results are always written below "$workspace/security/scans". The workspace is
# passed explicitly by workflows as "$GITHUB_WORKSPACE"; nothing is written
# outside the repository workspace.
set -euo pipefail

usage() {
  echo "usage: $0 secret-scan <workspace>" >&2
}

secret_scan() {
  local workspace="${1:?workspace is required}"
  local outdir="${workspace}/security/scans"
  local out="${outdir}/secret-scan-results.txt"
  local report="${outdir}/secret-scan-report.json"
  local tmp="${out}.tmp"
  local err="${out}.err"
  local script_dir
  script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
  local scanner="${script_dir}/secret-scan.mjs"

  # R26 必扫范围（七目录）：兼容契约与 fail-closed 根目录存在性检查，不能因目录缺失被静默忽略。
  local -a paths=(
    "server"
    "安全看板vben/apps/web-naive/src"
    "grid-mobile-cloudflare/worker"
    "grid-mobile-cloudflare/frontend"
    "grid-mobile-cloudflare/_pages_deploy"
    "grid-mobile-cloudflare/pages"
    "miniprogram"
  )

  if ! mkdir -p "$outdir" 2>/dev/null; then
    echo "SCAN_EXEC_ERROR: unable to create result directory: $outdir" >&2
    return 2
  fi
  if [ ! -d "$outdir" ] || [ ! -w "$outdir" ]; then
    echo "SCAN_EXEC_ERROR: result directory is not writable: $outdir" >&2
    return 2
  fi
  if [ -d "$out" ]; then
    echo "SCAN_EXEC_ERROR: result path is a directory: $out" >&2
    return 2
  fi
  for scan_root in "${paths[@]}"; do
    if [ ! -d "$workspace/$scan_root" ]; then
      echo "SCAN_EXEC_ERROR: required scan root missing or not a directory: $scan_root" >&2
      return 2
    fi
  done
  if [ ! -f "$scanner" ]; then
    echo "SCAN_EXEC_ERROR: scanner implementation missing: $scanner" >&2
    return 2
  fi
  if ! command -v node >/dev/null 2>&1; then
    echo "SCAN_EXEC_ERROR: node runtime not found" >&2
    return 2
  fi

  local rc=0
  set +e
  node "$scanner" --workspace "$workspace" --out "$tmp" --report "$report" >"$err" 2>&1
  rc=$?
  set -e

  if [ "$rc" -gt 1 ]; then
    echo "SCAN_EXEC_ERROR: scanner failed with exit code $rc" >&2
    cat "$err" >&2
    set +e
    rm -f "$tmp" "$err" 2>/dev/null
    set -e
    return 2
  fi

  if [ ! -f "$tmp" ]; then
    echo "SCAN_EXEC_ERROR: scanner did not produce result file" >&2
    cat "$err" >&2
    set +e
    rm -f "$tmp" "$err" 2>/dev/null
    set -e
    return 2
  fi

  if ! mv -f "$tmp" "$out" 2>/dev/null; then
    echo "SCAN_EXEC_ERROR: unable to write result file: $out" >&2
    set +e
    rm -f "$tmp" "$err" 2>/dev/null
    set -e
    return 2
  fi
  set +e
  rm -f "$err" 2>/dev/null
  set -e

  if [ "$rc" -eq 1 ]; then
    echo "FINDINGS: potential hardcoded secrets detected:"
    cat "$out"
    return 1
  fi
  echo "OK: no hardcoded secrets detected (full workspace text scan)"
  return 0
}

main() {
  local cmd="${1:-}"
  case "$cmd" in
    secret-scan)
      shift
      secret_scan "$@"
      ;;
    *)
      usage
      return 2
      ;;
  esac
}

main "$@"