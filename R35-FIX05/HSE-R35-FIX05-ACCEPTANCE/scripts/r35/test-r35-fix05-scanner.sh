#!/usr/bin/env bash
# R35-FIX05 WP-B: TypeScript declaration-context delimiter boundary regression tests.
# Positive and negative groups are separated. Fixtures are assembled dynamically so this test source
# remains scanner-clean and no fixture credential literal is embedded as a real assignment here.
# Boundary: secret-scan.mjs scans line by line; a newline between the generic close and a bare credential
# on the next line (without a key) cannot be associated and is explicitly tested as a documented limitation.
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
SCAN="$ROOT/scripts/ci/secret-scan.mjs"
TMP="$(mktemp -d "${TMPDIR:-/tmp}/r35-fix05-tests.XXXXXX")"
trap 'rm -rf "$TMP"' EXIT
PASS=0; FAIL=0
ok() { PASS=$((PASS+1)); echo "ok - $1"; }
bad() { FAIL=$((FAIL+1)); echo "not ok - $1"; }

run_pos() {
  local name="$1" ext="$2" content="$3" want_line="$4" secret="$5" want_var="${6:-}" want_rule="${7:-hardcoded_credential_assignment}"
  local d="$TMP/pos-$PASS-$FAIL"; rm -rf "$d"; mkdir -p "$d"
  printf '%s\n' "$content" > "$d/fixture.$ext"
  node "$SCAN" --workspace "$d" --out "$d/out.txt" --report "$d/out.json" >/dev/null 2>&1
  local rc=$?
  if [ "$rc" = "1" ]; then ok "$name: exit=1"; else bad "$name: exit expected=1 actual=$rc"; fi
  if grep -q 'FINDINGS_COUNT=[1-9]' "$d/out.txt" 2>/dev/null; then ok "$name: finding recorded"; else bad "$name: finding missing"; fi
  if [ -n "$secret" ] && grep -qF "$secret" "$d/out.txt" 2>/dev/null; then bad "$name: plaintext leaked in text output"; else ok "$name: text output redacted"; fi
  if node -e '
    const fs=require("fs"); const [p,file,line,secret,variable,wantRule]=process.argv.slice(1);
    const j=JSON.parse(fs.readFileSync(p,"utf8")); const f=(j.findings||[]).find(x=>x.file===file && x.line===Number(line) && x.rule===wantRule);
    if(!f){console.error("no finding at file/line");process.exit(1)}
    if(f.rule!==wantRule){console.error("rule",f.rule);process.exit(2)}
    if(!f.category){console.error("category missing");process.exit(3)}
    if(typeof f.preview!=="string" || !f.preview.length || (secret && f.preview.includes(secret))){console.error("preview invalid/leaked");process.exit(4)}
    if(variable && f.variable!==variable){console.error("variable",f.variable,"expected",variable);process.exit(5)}
    if(f.severity!=="high" && f.severity!=="medium"){console.error("severity",f.severity);process.exit(6)}
  ' "$d/out.json" "fixture.$ext" "$want_line" "$secret" "$want_var" "$want_rule" 2>/dev/null; then ok "$name: file line rule category preview redacted"; else bad "$name: finding metadata/redaction check failed"; fi
}

run_neg() {
  local name="$1" ext="$2" content="$3"
  local d="$TMP/neg-$PASS-$FAIL"; rm -rf "$d"; mkdir -p "$d"
  printf '%s\n' "$content" > "$d/fixture.$ext"
  node "$SCAN" --workspace "$d" --out "$d/out.txt" --report "$d/out.json" >/dev/null 2>&1
  local rc=$?
  if [ "$rc" = "0" ]; then ok "$name: exit=0"; else bad "$name: exit expected=0 actual=$rc"; fi
  if grep -q 'No findings' "$d/out.txt" 2>/dev/null; then ok "$name: No findings"; else bad "$name: expected No findings"; fi
  if node -e 'const fs=require("fs");const j=JSON.parse(fs.readFileSync(process.argv[1],"utf8"));process.exit((j.findings||[]).length===0?0:1)' "$d/out.json" 2>/dev/null; then ok "$name: JSON findings=0"; else bad "$name: JSON findings not zero"; fi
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
T_RECORD_ST="$(printf 'Record<string, %s>' 'T')"
T_REF_NULL="$(printf 'Ref<string | null>')"

echo "# POSITIVE GROUP: TypeScript declaration-context generic + delimiter + credential suffix"

# Required named adversarial patterns.
run_pos "ts const DB_PASSWORD colon Array comma suffix" "ts" "const $K_PW: $T_ARRAY,${V_GEN}" 1 "$V_GEN" "$K_PW"
run_pos "ts const DB_PASSWORD colon Array semicolon suffix" "ts" "const $K_PW: $T_ARRAY;${V_GEN}" 1 "$V_GEN" "$K_PW"
run_pos "ts const DB_PASSWORD colon Array pipe suffix" "ts" "const $K_PW: $T_ARRAY|${V_GEN}" 1 "$V_GEN" "$K_PW"
run_pos "ts const DB_PASSWORD colon Array amp suffix" "ts" "const $K_PW: $T_ARRAY&${V_GEN}" 1 "$V_GEN" "$K_PW"
run_pos "ts const DB_PASSWORD colon Array equals suffix" "ts" "const $K_PW: $T_ARRAY=${V_GEN}" 1 "$V_GEN" "$K_PW"

# Required additional declaration patterns.
run_pos "ts let DB_PASSWORD colon Promise comma suffix" "ts" "let $K_PW: $T_PROMISE,${V_GEN}" 1 "$V_GEN" "$K_PW"
run_pos "ts var API_KEY colon Record semicolon suffix" "ts" "var $K_API: $T_RECORD_ST;${V_GEN}" 1 "$V_GEN" "$K_API"
run_pos "ts const JWT_SECRET colon Ref union amp suffix" "ts" "const $K_JWT: $T_REF_NULL&${V_GEN}" 1 "$V_GEN" "$K_JWT"

# All separators with const/let/var and Ref/Promise/Record.
for kw in const let var; do
  for sep in ',' ';' '|' '&' '='; do
    run_pos "ts $kw DB_PASSWORD Array sep[$sep]" "ts" "$kw $K_PW: $T_ARRAY${sep}${V_GEN}" 1 "$V_GEN" "$K_PW"
  done
done
for sep in ',' ';' '|' '&' '='; do
  run_pos "ts const JWT_SECRET Promise sep[$sep]" "ts" "const $K_JWT: $T_PROMISE${sep}${V_GEN}" 1 "$V_GEN" "$K_JWT"
  run_pos "ts const API_KEY Record sep[$sep]" "ts" "const $K_API: $T_RECORD${sep}${V_KEY}" 1 "$V_KEY" "$K_API"
done

# All 15 generic heads in const colon declaration context, each separator.
for head in ref shallowRef reactive computed readonly Readonly Ref Array Map Set Promise Record Partial Pick Omit; do
  T_HEAD="$(printf '%s<T>' "$head")"
  for sep in ',' ';' '|' '&' '='; do
    run_pos "ts 15head $head sep[$sep] suffix" "ts" "const $K_PW: $T_HEAD${sep}${V_GEN}" 1 "$V_GEN" "$K_PW"
  done
done

# Whitespace / Tab combinations around separators.
for sep in ',' ';' '|' '&' '='; do
  run_pos "ts const sep[$sep] space suffix" "ts" "const $K_PW: $T_ARRAY${sep} ${V_GEN}" 1 "$V_GEN" "$K_PW"
  run_pos "ts const sep[$sep] tab suffix" "ts" "const $K_PW: $T_ARRAY${sep}${TAB}${V_GEN}" 1 "$V_GEN" "$K_PW"
  run_pos "ts const space sep[$sep] space suffix" "ts" "const $K_PW: $T_ARRAY ${sep} ${V_GEN}" 1 "$V_GEN" "$K_PW"
  run_pos "ts const tab sep[$sep] tab suffix" "ts" "const $K_PW: $T_ARRAY${TAB}${sep}${TAB}${V_GEN}" 1 "$V_GEN" "$K_PW"
done

# Special-character suffixes after delimiter.
for sep in ',' ';' '|' '&' '='; do
  for punct in '.' '/' '?' ':'; do
    run_pos "ts const sep[$sep] punct[$punct] suffix" "ts" "const $K_PW: $T_ARRAY${sep}${punct}${V_GEN}" 1 "$V_GEN" "$K_PW"
    run_pos "ts const sep[$sep] space punct[$punct] suffix" "ts" "const $K_PW: $T_ARRAY${sep} ${punct}${V_GEN}" 1 "$V_GEN" "$K_PW"
  done
done
run_pos "ts const comma exclamation suffix" "ts" "const $K_PW: $T_ARRAY,!${V_GEN}" 1 "$V_GEN" "$K_PW"
run_pos "ts const semicolon at suffix" "ts" "const $K_PW: $T_ARRAY;@${V_GEN}" 1 "$V_GEN" "$K_PW"
run_pos "ts const pipe percent suffix" "ts" "const $K_PW: $T_ARRAY|%${V_GEN}" 1 "$V_GEN" "$K_PW"
run_pos "ts const amp plus suffix" "ts" "const $K_PW: $T_ARRAY&+${V_GEN}" 1 "$V_GEN" "$K_PW"
run_pos "ts const equals tilde suffix" "ts" "const $K_PW: $T_ARRAY=~${V_GEN}" 1 "$V_GEN" "$K_PW"

# File types and contexts: MD, TXT, JS, TS; comment and fenced code block.
for ext in md txt js ts; do
  for sep in ',' ';' '|' '&' '='; do
    run_pos "$ext const DB_PASSWORD colon sep[$sep]" "$ext" "const $K_PW: $T_ARRAY${sep}${V_GEN}" 1 "$V_GEN" "$K_PW"
  done
done
run_pos "ts comment line declaration suffix" "ts" "// const $K_PW: $T_ARRAY,${V_GEN}" 1 "$V_GEN" "$K_PW"
run_pos "js block comment declaration suffix" "js" "/* const $K_PW: $T_ARRAY;${V_GEN} */" 1 "$V_GEN" "$K_PW"
run_pos "md paragraph declaration suffix" "md" "说明 const $K_PW: $T_ARRAY|${V_GEN}" 1 "$V_GEN" "$K_PW"
FENCE='```'
run_pos "md fenced code block declaration suffix" "md" "$(printf '%s\n%s\n%s' "$FENCE" "const $K_PW: $T_ARRAY,${V_GEN}" "$FENCE")" 2 "$V_GEN" "$K_PW"
run_pos "txt code block declaration suffix" "txt" "$(printf '%s\n%s\n%s' "--- code ---" "const $K_PW: $T_ARRAY&${V_GEN}" "--- end ---")" 2 "$V_GEN" "$K_PW"

# Correct line number with preceding content.
run_pos "ts line number three" "ts" "$(printf '// first\n// second\nconst %s: %s,%s' "$K_PW" "$T_ARRAY" "$V_GEN")" 3 "$V_GEN" "$K_PW"

echo "# NEGATIVE GROUP: legitimate TypeScript declarations, calls, env refs and documented newline boundary"

# Required reverse list.
run_neg "ts type PasswordValue Array string" "ts" "type PasswordValue = Array<string>"
run_neg "ts type TokenValue Ref string null" "ts" "type TokenValue = Ref<string | null>"
run_neg "ts interface Config password string" "ts" "interface Config { password: string }"
ENV_EXPR="$(printf 'process.env.%s' "$K_PW")"
run_neg "ts const password string env ref" "ts" "const password: string = $ENV_EXPR"
run_neg "ts const token ref call" "ts" "const token = ref<string | null>(getAccessToken())"
run_neg "ts const config Readonly Record empty object" "ts" "const config: Readonly<Record<string, string>> = {}"
run_neg "md const config Readonly Record empty object" "md" "const config: Readonly<Record<string, string>> = {}"

# Complete generic declarations.
for head in Array Ref Promise Record Partial Pick Omit Readonly Map Set; do
  if [ "$head" = "Record" ]; then T_GEN="$T_RECORD_ST"; else T_GEN="$(printf '%s<T>' "$head")"; fi
  run_neg "ts complete $head generic declaration" "ts" "const accessToken: $T_GEN"
  run_neg "md complete $head generic declaration" "md" "const accessToken: $T_GEN"
done
run_neg "ts complete Readonly Record generic" "ts" "const config: Readonly<Record<K, V>>"
run_neg "ts complete Array T" "ts" "const accessToken: Array<T>"
run_neg "ts complete Ref T" "ts" "const accessToken: Ref<T>"
run_neg "ts complete Promise T" "ts" "const apiKey: Promise<T>"
run_neg "ts complete Record K V" "ts" "const apiKey: Record<K, V>"
run_neg "ts complete Readonly Record K V" "ts" "const apiKey: Readonly<Record<K, V>>"

# Type unions / intersections and legal assignment expressions.
run_neg "ts Array union null" "ts" "const accessToken: Array<T> | null"
run_neg "ts Array union string" "ts" "const accessToken: Array<T> | string"
run_neg "ts Array intersection Serializable" "ts" "const accessToken: Array<T> & Serializable"
run_neg "ts Promise union undefined" "ts" "const apiKey: Promise<T> | undefined"
run_neg "ts Array empty array initializer" "ts" "const accessToken: Array<T> = []"
run_neg "ts Array object initializer" "ts" "const config: Array<T> = {}"
run_neg "ts Array call initializer" "ts" "const accessToken: Array<T> = getTokens()"
run_neg "ts Array null initializer" "ts" "const accessToken: Array<T> = null"
run_neg "ts Array comment" "ts" "const accessToken: Array<T> // expected type"
run_neg "ts Array semicolon end" "ts" "const accessToken: Array<T>;"
run_neg "ts Array trailing tab comment" "ts" "const accessToken: Array<T>${TAB}// comment"

# Function call chains and env references.
run_neg "ts config getApiKey trim" "ts" "const apiKey = config.getApiKey().trim()"
run_neg "md config getApiKey trim" "md" "const apiKey = config.getApiKey().trim()"
run_neg "ts ref call chain value" "ts" "const accessToken = ref<string | null>(getAccessToken()).value"
run_neg "ts password env process" "ts" "const password = process.env.DB_PASSWORD"
run_neg "md password env process" "md" "const password = process.env.DB_PASSWORD"
run_neg "js token env import meta" "js" "const token = import.meta.env.VITE_TOKEN"
run_neg "txt password env ref" "txt" "const password = process.env.DB_PASSWORD"

# Function parameters and class fields with legitimate generic types.
T_PARAM="$(printf 'function useToken(%s: %s) {}' "$K_API" "$T_ARRAY")"
run_neg "ts function parameter generic" "ts" "$T_PARAM"
run_neg "ts class field generic union" "ts" "private jwtSecret: Promise<T> | null"
run_neg "ts exported const generic initializer" "ts" "export const refreshToken: Ref<string | null> = null"
run_neg "js JSDoc comment generic type" "js" "/** @type {Array<T>} */"

# Whole placeholders and URL rules still behave.
run_neg "md whole placeholder" "md" "$K_PW=CHANGE_ME"
run_pos "md postgres uri password" "md" "$K_PW=$(printf 'postgres%s' '://')user:$V_GEN@db.example.invalid/app" 1 "$V_GEN" "" "postgres_uri_password"

# Documented line-oriented limitation: generic close at EOL then bare credential on next line without key.
run_neg "ts newline split generic-only line is clean" "ts" "const $K_PW: $T_ARRAY"
run_neg "ts newline split bare credential line is clean (documented limit)" "ts" "$V_GEN"

echo "tests: $((PASS+FAIL)), passed: $PASS, failed: $FAIL"
[ "$FAIL" = "0" ]