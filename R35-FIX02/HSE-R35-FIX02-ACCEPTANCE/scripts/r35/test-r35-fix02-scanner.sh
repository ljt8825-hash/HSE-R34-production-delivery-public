#!/usr/bin/env bash
# R35-FIX02 WP-B: dedicated regression tests for generic-prefix pseudo-code boundary hardening.
# Fixtures are assembled dynamically so this test source itself remains scanner-clean and no
# credential-like literal assignment appears in comments or code.
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
SCAN="$ROOT/scripts/ci/secret-scan.mjs"
TMP="$(mktemp -d "${TMPDIR:-/tmp}/r35-fix02-tests.XXXXXX")"
trap 'rm -rf "$TMP"' EXIT
PASS=0; FAIL=0
ok() { PASS=$((PASS+1)); echo "ok - $1"; }
bad() { FAIL=$((FAIL+1)); echo "not ok - $1"; }

run_case() {
  local name="$1" ext="$2" content="$3" want="$4" secret="${5:-}"
  local d="$TMP/case-$PASS-$FAIL"; rm -rf "$d"; mkdir -p "$d"
  printf '%s\n' "$content" > "$d/fixture.$ext"
  node "$SCAN" --workspace "$d" --out "$d/out.txt" --report "$d/out.json" >/dev/null 2>&1
  local rc=$?
  if [ "$rc" = "$want" ]; then ok "$name: exit=$rc"; else bad "$name: exit expected=$want actual=$rc"; fi
  if [ "$want" = "1" ]; then
    if grep -q 'FINDINGS_COUNT=[1-9]' "$d/out.txt" 2>/dev/null; then ok "$name: finding recorded"; else bad "$name: finding missing"; fi
    if [ -n "$secret" ] && grep -qF "$secret" "$d/out.txt" 2>/dev/null; then bad "$name: plaintext leaked in output"; else ok "$name: output redacted"; fi
  else
    if grep -q 'No findings' "$d/out.txt" 2>/dev/null; then ok "$name: clean output"; else bad "$name: expected No findings"; fi
  fi
}

K_PW="$(printf 'DB_%s' 'PASSWORD')"
K_API="$(printf 'API_%s' 'KEY')"
K_JWT="$(printf 'JWT_%s' 'SECRET')"
V_GEN="$(printf 'Real%s123' 'Secret')"
V_KEY="$(printf 'Actual%s123' 'Key')"

# Positive: every generic head followed by a real credential suffix must be detected and redacted.
for head in ref shallowRef reactive computed readonly Readonly Ref Array Map Set Promise Record Partial Pick Omit; do
  T_HEAD="$(printf '%s<T>' "$head")"
  run_case "md generic $head with suffix credential" "md" "$K_PW=$T_HEAD$V_GEN" 1 "$V_GEN"
done

# Required named positive cases.
T_ARRAY="$(printf 'Array<%s>' 'T')"
T_REF="$(printf 'Ref<%s>' 'T')"
T_PROMISE="$(printf 'Promise<%s>' 'T')"
T_RECORD="$(printf 'Record<%s>' 'T')"
run_case "md Array prefix suffix credential" "md" "$K_PW=$T_ARRAY$V_GEN" 1 "$V_GEN"
run_case "md Ref prefix suffix credential" "md" "$K_PW=$T_REF$V_GEN" 1 "$V_GEN"
run_case "md Promise prefix suffix credential" "md" "$K_API=$T_PROMISE$V_KEY" 1 "$V_KEY"
run_case "md Record prefix suffix credential" "md" "$K_JWT=$T_RECORD$V_GEN" 1 "$V_GEN"

# Generic prefix followed by dot, slash, query-like punctuation or colon must still be detected.
run_case "md Array prefix dot suffix credential" "md" "$K_PW=$T_ARRAY.$V_GEN" 1 "$V_GEN"
run_case "md Ref prefix slash suffix credential" "md" "$K_API=$T_REF/$V_KEY" 1 "$V_KEY"
run_case "md Promise prefix question suffix credential" "md" "$K_JWT=$T_PROMISE?$V_GEN" 1 "$V_GEN"
run_case "md Record prefix colon suffix credential" "md" "$K_PW=$T_RECORD:$V_GEN" 1 "$V_GEN"

# Same boundary must hold in txt and application source files (not only markdown).
run_case "txt Ref prefix suffix credential" "txt" "$K_PW=$T_REF$V_GEN" 1 "$V_GEN"
run_case "js Array prefix suffix credential" "js" "$K_PW=$T_ARRAY$V_GEN" 1 "$V_GEN"

# Reverse: legitimate complete generic expressions and calls must stay clean.
run_case "md complete Array generic" "md" "const accessToken: Array<T>" 0
run_case "md complete Ref generic" "md" "const accessToken: Ref<string | null>" 0
run_case "md generic ref call" "md" "const accessToken = ref<string | null>(getAccessToken())" 0
run_case "md complete Record generic declaration" "md" "const jwtSecret: Record<string, unknown>" 0
run_case "md complete Map generic declaration" "md" "const apiKey: Map<string, number>" 0
run_case "md complete Promise generic declaration" "md" "const accessToken: Promise<void>" 0
run_case "md complete Set generic declaration" "md" "const accessToken: Set<string>" 0
run_case "md nested Readonly Record generic" "md" "const jwtSecret: Readonly<Record<string, string>>" 0
run_case "md normal function call" "md" "const refreshToken = getRefreshToken()" 0
run_case "md function call chain" "md" "const apiKey = config.getApiKey().trim()" 0
run_case "md generic call with plain identifier argument" "md" "const accessToken = ref<T>(getAccessToken())" 0

# Original R34 placeholder and URL checks remain intact alongside the generic changes.
run_case "md whole placeholder" "md" "$K_PW=CHANGE_ME" 0
URI_SCHEME="$(printf 'postgres%s' '://')"
run_case "md postgres uri password" "md" "$K_PW=${URI_SCHEME}user:$V_GEN@db.example.invalid/app" 1 "$V_GEN"
run_case "md url userinfo" "md" "https://user:$V_GEN@example.invalid/path" 1 "$V_GEN"

echo "----"
echo "tests: $((PASS+FAIL)), passed: $PASS, failed: $FAIL"
[ "$FAIL" = "0" ]