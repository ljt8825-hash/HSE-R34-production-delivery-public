#!/usr/bin/env bash
# R35-FIX01 WP-B: dedicated regression tests for documentation unquoted credential scanning + precise pseudo-code handling.
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
SCAN="$ROOT/scripts/ci/secret-scan.mjs"
TMP="$(mktemp -d "${TMPDIR:-/tmp}/r35-fix01-tests.XXXXXX")"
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

# Dynamic fixture pieces so this test source itself stays scanner-clean.
K_PW="$(printf 'DB_%s' 'PASSWORD')"
K_API="$(printf 'API_%s' 'KEY')"
K_JWT="$(printf 'JWT_%s' 'SECRET')"
K_DB="$(printf 'DATABASE_%s' 'PASSWORD')"
V_REAL="$(printf 'Real%s%s123' 'Secret' 'Value')"
V_DOT="$(printf 'Real.%s.%s123' 'Secret' 'Password')"
V_SLASH="$(printf 'Abc/%s+%s123' 'Def' 'RealKey')"
V_QUERY="$(printf 'Real%s?next=%s123' 'Secret' 'Value')"
V_URL="$(printf 'https://example.invalid/cb?%s=%s' "$(printf 'access_%s' 'token')" "$V_REAL")"
URI_SCHEME="$(printf 'postgres%s' '://')"
V_URI="$(printf '%suser:%s@db.example.invalid/app' "$URI_SCHEME" "$V_REAL")"
Q_TOKEN="$(printf 'to%s' 'ken')"

# Positive: real unquoted credentials in docs/comments/code blocks must be detected.
run_case "md dotted credential" "md" "$K_PW=$V_DOT" 1 "$V_DOT"
run_case "md slash credential" "md" "$K_API=$V_SLASH" 1 "$V_SLASH"
run_case "md query-param credential value" "md" "$K_JWT=$V_QUERY" 1 "$V_QUERY"
run_case "md url with sensitive query" "md" "$K_PW=$V_URL" 1 "$V_REAL"
run_case "txt unquoted assignment" "txt" "$K_PW=$V_REAL" 1 "$V_REAL"
run_case "rst unquoted assignment" "rst" "$K_DB=$V_REAL" 1 "$V_REAL"
BASH_FENCE="$(printf '%s' '```bash')"
run_case "md fenced code block credential" "md" "$(printf '%s\n%s\n%s' "$BASH_FENCE" "$K_PW=$V_REAL" '```')" 1 "$V_REAL"
run_case "js comment credential" "js" "$(printf '%s %s=%s' '//' "$K_PW" "$V_DOT")" 1 "$V_DOT"
run_case "py comment credential" "py" "$(printf '%s %s=%s' '#' "$K_API" "$V_SLASH")" 1 "$V_SLASH"
run_case "md comment credential" "md" "$(printf '%s %s=%s' '#' "$K_JWT" "$V_REAL")" 1 "$V_REAL"

# Reverse: precise pseudo-code / type declarations / variable references must not false-positive.
run_case "md normal function call" "md" "const refreshToken = getRefreshToken()" 0
run_case "md generic ref type declaration" "md" "const accessToken = ref<string | null>(getAccessToken())" 0
run_case "md member property reference" "md" "const password = pwdEl.value" 0
run_case "md zod type schema" "md" "password: z.string().min(8).max(128)" 0
run_case "md request variable reference" "md" "const token = req.body.token" 0
run_case "md local variable reference" "md" "const password = userPassword" 0
run_case "md template query components" "md" "client_secret=<APPKEY>&code=<code>" 0
run_case "md function call no credential key" "md" "getRefreshToken()" 0

# Original R34 placeholder rules remain intact in documentation.
run_case "md whole placeholder" "md" "$K_PW=CHANGE_ME" 0
run_case "md TEST_ONLY prefix fixture" "md" "$K_PW=TEST_ONLY_local_fixture" 0
run_case "md env reference" "md" "$K_PW=\${$K_PW}" 0
run_case "md embedded TEST_ONLY real credential" "md" "$K_PW=REAL_DB_PASSWORD_TEST_ONLY_SUFFIX" 1
run_case "md embedded CHANGE_ME real credential" "md" "$K_JWT=MY_REAL_SECRET_CHANGE_ME_ABCDEF" 1

# Original URL userinfo/query checks remain intact.
run_case "md postgres uri password" "md" "$K_PW=$V_URI" 1 "$V_REAL"
run_case "md url userinfo" "md" "https://user:$V_REAL@example.invalid/path" 1 "$V_REAL"
run_case "md url sensitive query param" "md" "$V_URL" 1 "$V_REAL"
run_case "md reverse url template variable" "md" "https://example.invalid/cb?access_token=\${ACCESS_TOKEN}" 0
run_case "md reverse url env var" "md" "https://example.invalid/cb?${Q_TOKEN}=\$APP_TOKEN" 0
run_case "md reverse ordinary api base url" "md" "API_BASE_URL=https://example.invalid/api" 0

echo "----"
echo "tests: $((PASS+FAIL)), passed: $PASS, failed: $FAIL"
[ "$FAIL" = "0" ]