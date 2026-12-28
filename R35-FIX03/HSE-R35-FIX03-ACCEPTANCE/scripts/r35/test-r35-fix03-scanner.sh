#!/usr/bin/env bash
# R35-FIX03 WP-B: dedicated regression tests for generic whitespace boundary closure.
# Fixtures are assembled dynamically so this test source itself remains scanner-clean.
# Note: secret-scan.mjs scans line by line; a newline between a generic prefix and the credential
# (value on the next line without a credential key) is a documented architectural limitation.
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
SCAN="$ROOT/scripts/ci/secret-scan.mjs"
TMP="$(mktemp -d "${TMPDIR:-/tmp}/r35-fix03-tests.XXXXXX")"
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
TAB="$(printf '\t')"
T_ARRAY="$(printf 'Array<%s>' 'T')"
T_REF="$(printf 'Ref<%s>' 'T')"
T_PROMISE="$(printf 'Promise<%s>' 'T')"
T_RECORD="$(printf 'Record<%s>' 'T')"

# Required named positive cases: generic close + space + credential suffix.
run_case "md Array space suffix credential" "md" "$K_PW=$T_ARRAY $V_GEN" 1 "$V_GEN"
run_case "md Ref space suffix credential" "md" "$K_PW=$T_REF $V_GEN" 1 "$V_GEN"
run_case "md Promise space suffix credential" "md" "$K_API=$T_PROMISE $V_KEY" 1 "$V_KEY"
run_case "md Record space suffix credential" "md" "$K_JWT=$T_RECORD $V_GEN" 1 "$V_GEN"

# All 15 existing generic heads with one space and with one Tab.
for head in ref shallowRef reactive computed readonly Readonly Ref Array Map Set Promise Record Partial Pick Omit; do
  T_HEAD="$(printf '%s<T>' "$head")"
  run_case "md generic $head space suffix credential" "md" "$K_PW=$T_HEAD $V_GEN" 1 "$V_GEN"
  run_case "md generic $head tab suffix credential" "md" "$K_PW=$T_HEAD${TAB}$V_GEN" 1 "$V_GEN"
done

# Multiple spaces and mixed spaces/Tabs.
run_case "md multiple spaces before credential" "md" "$K_PW=$T_ARRAY   $V_GEN" 1 "$V_GEN"
run_case "md mixed spaces and tab before credential" "md" "$K_PW=$T_REF ${TAB}  $V_GEN" 1 "$V_GEN"
run_case "md multiple tabs before credential" "md" "$K_API=$T_PROMISE${TAB}${TAB}$V_KEY" 1 "$V_KEY"

# Whitespace followed by punctuation (. / ? :) then credential.
run_case "md space dot suffix credential" "md" "$K_PW=$T_ARRAY .$V_GEN" 1 "$V_GEN"
run_case "md space slash suffix credential" "md" "$K_API=$T_REF /$V_KEY" 1 "$V_KEY"
run_case "md space question suffix credential" "md" "$K_JWT=$T_PROMISE ?$V_GEN" 1 "$V_GEN"
run_case "md space colon suffix credential" "md" "$K_PW=$T_RECORD :$V_GEN" 1 "$V_GEN"
run_case "md tab dot suffix credential" "md" "$K_PW=$T_ARRAY${TAB}.$V_GEN" 1 "$V_GEN"

# Cross-file types: Markdown, TXT, JS, TS.
run_case "txt generic space suffix credential" "txt" "$K_PW=$T_ARRAY $V_GEN" 1 "$V_GEN"
run_case "js generic space suffix credential" "js" "$K_PW=$T_ARRAY $V_GEN" 1 "$V_GEN"
run_case "ts generic space suffix credential" "ts" "$K_JWT=$T_RECORD $V_GEN" 1 "$V_GEN"
run_case "js generic tab slash suffix credential" "js" "$K_API=$T_REF${TAB}/$V_KEY" 1 "$V_KEY"
run_case "ts generic multiple spaces question suffix credential" "ts" "$K_JWT=$T_PROMISE   ?$V_GEN" 1 "$V_GEN"

# Reverse: legitimate complete generic expressions/calls must stay clean in MD and TS.
run_case "md complete Array generic" "md" "const accessToken: Array<T>" 0
run_case "ts complete Array generic" "ts" "const accessToken: Array<T>" 0
run_case "md complete Ref generic" "md" "const accessToken: Ref<string | null>" 0
run_case "md complete Readonly Record generic" "md" "const jwtSecret: Readonly<Record<string, string>>" 0
run_case "ts complete Readonly Record generic" "ts" "const jwtSecret: Readonly<Record<string, string>>" 0
run_case "md generic ref call" "md" "const accessToken = ref<string | null>(getAccessToken())" 0
run_case "ts generic ref call" "ts" "const accessToken = ref<string | null>(getAccessToken())" 0
run_case "md function call chain" "md" "const apiKey = config.getApiKey().trim()" 0
run_case "ts function call chain" "ts" "const apiKey = config.getApiKey().trim()" 0
run_case "ts generic declaration then assignment" "ts" "const accessToken: Array<T> = []" 0
run_case "ts generic declaration then type union" "ts" "const accessToken: Array<T> | null" 0
run_case "ts generic declaration then comment" "ts" "const accessToken: Array<T> // expected type" 0

# Existing R34 placeholder/URL rules remain intact.
run_case "md whole placeholder" "md" "$K_PW=CHANGE_ME" 0
URI_SCHEME="$(printf 'postgres%s' '://')"
run_case "md postgres uri password" "md" "$K_PW=${URI_SCHEME}user:$V_GEN@db.example.invalid/app" 1 "$V_GEN"
run_case "md url userinfo" "md" "https://user:$V_GEN@example.invalid/path" 1 "$V_GEN"

echo "----"
echo "tests: $((PASS+FAIL)), passed: $PASS, failed: $FAIL"
[ "$FAIL" = "0" ]