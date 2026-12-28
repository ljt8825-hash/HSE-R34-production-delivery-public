#!/usr/bin/env bash
# R35-FIX04 WP-B: delimiter-boundary closure tests for complete generic prefixes in credential assignments.
# Fixtures are built dynamically so this test source stays scanner-clean and never prints fixture literals.
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
SCAN="$ROOT/scripts/ci/secret-scan.mjs"
TMP="$(mktemp -d "${TMPDIR:-/tmp}/r35-fix04-tests.XXXXXX")"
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

# Required named positives: separator immediately after generic close, followed by credential content.
run_case "md Array comma suffix credential" "md" "$K_PW=$T_ARRAY,${V_GEN}" 1 "$V_GEN"
run_case "md Array semicolon suffix credential" "md" "$K_PW=$T_ARRAY;${V_GEN}" 1 "$V_GEN"
run_case "md Array pipe suffix credential" "md" "$K_PW=$T_ARRAY|${V_GEN}" 1 "$V_GEN"
run_case "md Array ampersand suffix credential" "md" "$K_PW=$T_ARRAY&${V_GEN}" 1 "$V_GEN"
run_case "md Array equals suffix credential" "md" "$K_PW=$T_ARRAY=${V_GEN}" 1 "$V_GEN"
run_case "md Array space paren suffix credential" "md" "$K_PW=$T_ARRAY )${V_GEN}" 1 "$V_GEN"

# Ref / Promise / Record across all separator characters.
for sep in ',' ';' '|' '&' '=' ')'; do
  run_case "md Ref sep[$sep] suffix credential" "md" "$K_PW=$T_REF${sep}${V_GEN}" 1 "$V_GEN"
  run_case "md Promise sep[$sep] suffix credential" "md" "$K_API=$T_PROMISE${sep}${V_KEY}" 1 "$V_KEY"
  run_case "md Record sep[$sep] suffix credential" "md" "$K_JWT=$T_RECORD${sep}${V_GEN}" 1 "$V_GEN"
done

# All 15 existing generic heads with each of the six separator forms.
for head in ref shallowRef reactive computed readonly Readonly Ref Array Map Set Promise Record Partial Pick Omit; do
  T_HEAD="$(printf '%s<T>' "$head")"
  for sep in ',' ';' '|' '&' '=' ')'; do
    run_case "md 15head $head sep[$sep] suffix credential" "md" "$K_PW=$T_HEAD${sep}${V_GEN}" 1 "$V_GEN"
  done
done

# Whitespace and Tab combinations around separators.
for sep in ',' ';' '|' '&' '=' ')'; do
  run_case "md sep[$sep] space suffix credential" "md" "$K_PW=$T_ARRAY${sep} ${V_GEN}" 1 "$V_GEN"
  run_case "md sep[$sep] tab suffix credential" "md" "$K_PW=$T_ARRAY${sep}${TAB}${V_GEN}" 1 "$V_GEN"
  run_case "md space sep[$sep] no-space suffix credential" "md" "$K_PW=$T_ARRAY ${sep}${V_GEN}" 1 "$V_GEN"
  run_case "md space sep[$sep] space suffix credential" "md" "$K_PW=$T_ARRAY ${sep} ${V_GEN}" 1 "$V_GEN"
  run_case "md tab sep[$sep] tab suffix credential" "md" "$K_PW=$T_ARRAY${TAB}${sep}${TAB}${V_GEN}" 1 "$V_GEN"
done

# Cross-file types: Markdown, TXT, JS, TS.
for ext in md txt js ts; do
  for sep in ',' ';' '|' '&' '=' ')'; do
    run_case "$ext Array sep[$sep] suffix credential" "$ext" "$K_JWT=$T_ARRAY${sep}${V_GEN}" 1 "$V_GEN"
  done
done
run_case "ts Ref space paren space suffix credential" "ts" "$K_PW=$T_REF ) ${V_GEN}" 1 "$V_GEN"
run_case "js Promise tab bang suffix credential" "js" "$K_API=$T_PROMISE${TAB}!${V_KEY}" 1 "$V_KEY"
run_case "txt Record space colon suffix credential" "txt" "$K_JWT=$T_RECORD :${V_GEN}" 1 "$V_GEN"

# Special-character suffixes after closure and a separator.
for sep in ',' ';' '|' '&' '=' ')'; do
  for punct in '.' '/' '?' ':'; do
    run_case "md sep[$sep] punct[$punct] suffix credential" "md" "$K_PW=$T_ARRAY${sep}${punct}${V_GEN}" 1 "$V_GEN"
    run_case "ts sep[$sep] space punct[$punct] suffix credential" "ts" "$K_PW=$T_ARRAY${sep} ${punct}${V_GEN}" 1 "$V_GEN"
  done
done
run_case "md comma exclamation suffix credential" "md" "$K_PW=$T_ARRAY,!${V_GEN}" 1 "$V_GEN"
run_case "ts semicolon at suffix credential" "ts" "$K_PW=$T_ARRAY;@${V_GEN}" 1 "$V_GEN"
run_case "js pipe percent suffix credential" "js" "$K_PW=$T_ARRAY|%${V_GEN}" 1 "$V_GEN"
run_case "txt ampersand plus suffix credential" "txt" "$K_PW=$T_ARRAY&+${V_GEN}" 1 "$V_GEN"
run_case "md equals tilde suffix credential" "md" "$K_PW=$T_ARRAY=~${V_GEN}" 1 "$V_GEN"
run_case "ts paren star suffix credential" "ts" "$K_PW=$T_ARRAY)*${V_GEN}" 1 "$V_GEN"
run_case "md comma bracket suffix credential" "md" "$K_PW=$T_ARRAY,[${V_GEN}" 1 "$V_GEN"
run_case "md semicolon brace suffix credential" "md" "$K_PW=$T_ARRAY;{${V_GEN}" 1 "$V_GEN"

# Reverse: legitimate complete generic expressions and calls stay clean.
run_case "md complete Array generic" "md" "const accessToken: Array<T>" 0
run_case "ts complete Array generic" "ts" "const accessToken: Array<T>" 0
run_case "md complete Ref generic" "md" "const accessToken: Ref<string | null>" 0
run_case "ts complete Ref generic" "ts" "const accessToken: Ref<string | null>" 0
run_case "md complete Readonly Record generic" "md" "const jwtSecret: Readonly<Record<string, string>>" 0
run_case "ts complete Readonly Record generic" "ts" "const jwtSecret: Readonly<Record<string, string>>" 0
run_case "md generic ref call" "md" "const accessToken = ref<string | null>(getAccessToken())" 0
run_case "ts generic ref call" "ts" "const accessToken = ref<string | null>(getAccessToken())" 0
run_case "md function call chain" "md" "const apiKey = config.getApiKey().trim()" 0
run_case "ts function call chain" "ts" "const apiKey = config.getApiKey().trim()" 0
run_case "ts generic declaration then array initializer" "ts" "const accessToken: Array<T> = []" 0
run_case "ts generic declaration then object initializer" "ts" "const apiKey: Array<T> = {}" 0
run_case "ts generic declaration then call initializer" "ts" "const apiKey: Array<T> = getKeys()" 0
run_case "ts generic declaration then type union null" "ts" "const accessToken: Array<T> | null" 0
run_case "ts generic declaration then type union other name" "ts" "const accessToken: Array<T> | SessionToken" 0
run_case "ts generic declaration then intersection" "ts" "const apiKey: Array<T> & Serializable" 0
run_case "ts generic declaration then comment" "ts" "const accessToken: Array<T> // expected type" 0
run_case "ts generic declaration semicolon end" "ts" "const accessToken: Array<T>;" 0
T_ALIAS="$(printf 'type %s = %s | null;' "$K_API" "$T_ARRAY")"
run_case "ts type alias union using equals" "ts" "$T_ALIAS" 0
run_case "ts exported declaration" "ts" "export const refreshToken: Ref<string | null> = null" 0
run_case "ts class field declaration" "ts" "private jwtSecret: Promise<T> | null" 0
T_PARAM="$(printf 'function useToken(%s: %s) {}' "$K_API" "$T_ARRAY")"
run_case "ts function parameter generic" "ts" "$T_PARAM" 0
run_case "ts readonly Record assignment" "ts" "const jwtSecret: Readonly<Record<string, string>> = {}" 0
run_case "ts generic declaration tab comment" "ts" "const accessToken: Array<T>${TAB}// comment" 0

# Existing R34 placeholder/URL rules remain intact.
run_case "md whole placeholder" "md" "$K_PW=CHANGE_ME" 0
URI_SCHEME="$(printf 'postgres%s' '://')"
run_case "md postgres uri password" "md" "$K_PW=${URI_SCHEME}user:$V_GEN@db.example.invalid/app" 1 "$V_GEN"

echo "tests: $((PASS+FAIL)), passed: $PASS, failed: $FAIL"
[ "$FAIL" = "0" ]