#!/usr/bin/env bash
# Repeatable tests for CI security scan shell logic and audit gate.
# R30 WP-B: full-workspace scanner tests (positive / reverse / missing root / execution failure / result write failure / docs-tests-acceptance coverage).
set -uo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
SCAN="$ROOT/scripts/ci/security-scan.sh"
AUDIT="$ROOT/scripts/ci/audit-gate.mjs"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

PASS=0
FAIL=0
check() {
  local name="$1" expected="$2" actual="$3"
  if [ "$expected" = "$actual" ]; then
    echo "ok - $name (exit=$actual)"
    PASS=$((PASS + 1))
  else
    echo "not ok - $name (expected=$expected actual=$actual)"
    FAIL=$((FAIL + 1))
  fi
}

# 动态生成高熵假值用于正向测试；测试脚本源码本身不包含完整凭据字面量。
fake_secret() {
  printf 'K9zA%s' "$(printf 'Q7mX%.0s' {1..3})"
}
fake_token() {
  printf 'ghp_%s' "$(printf 'Q%.0s' {1..36})"
}

REQUIRED_ROOTS=(
  "server"
  "安全看板vben/apps/web-naive/src"
  "grid-mobile-cloudflare/worker"
  "grid-mobile-cloudflare/frontend"
  "grid-mobile-cloudflare/_pages_deploy"
  "grid-mobile-cloudflare/pages"
  "miniprogram"
)

new_ws() {
  local ws="$TMP/$1"
  rm -rf "$ws"
  for r in "${REQUIRED_ROOTS[@]}"; do
    mkdir -p "$ws/$r"
    printf '%s\n' 'console.log("R30 benign fixture");' > "$ws/$r/__r30_clean__.js"
  done
  echo "$ws"
}

plant_assign() {
  local file="$1" key="${2:-api_key}" val="${3:-$(fake_secret)}"
  mkdir -p "$(dirname "$file")"
  printf 'const %s = "%s";\n' "$key" "$val" > "$file"
}

# 1. no findings, command succeeds
ws=$(new_ws clean)
bash "$SCAN" secret-scan "$ws" >/dev/null 2>&1; rc=$?
check "secret-scan: no findings" 0 "$rc"
[ -f "$ws/security/scans/secret-scan-results.txt" ] && grep -q 'No findings' "$ws/security/scans/secret-scan-results.txt" && check "secret-scan: clean output file" 0 0 || check "secret-scan: clean output file" 0 1

# 2. findings detected in server
ws=$(new_ws hit); plant_assign "$ws/server/app.js" api_key
bash "$SCAN" secret-scan "$ws" >/dev/null 2>&1; rc=$?
check "secret-scan: findings" 1 "$rc"
grep -q 'server/app.js' "$ws/security/scans/secret-scan-results.txt" && check "secret-scan: records finding path" 0 0 || check "secret-scan: records finding path" 0 1

# 3. coverage: each of the seven required roots must be scanned and report a finding
for r in "${REQUIRED_ROOTS[@]}"; do
  ws=$(new_ws "cov_$(echo "$r" | tr '/ ' '__')")
  probe="$ws/$r/__r30_probe__.js"
  plant_assign "$probe" api_key
  bash "$SCAN" secret-scan "$ws" >/dev/null 2>&1; rc=$?
  check "secret-scan coverage root=$r" 1 "$rc"
  if grep -qF "$r/__r30_probe__.js" "$ws/security/scans/secret-scan-results.txt"; then
    echo "coverage-ok root=$r file=$r/__r30_probe__.js exit=1"
    PASS=$((PASS + 1))
  else
    echo "coverage-fail root=$r file=$r/__r30_probe__.js not reported"
    FAIL=$((FAIL + 1))
  fi
done

# 4. required scan root missing -> execution failure (must never be clean)
ws=$(new_ws broken_server); rm -rf "$ws/server"
bash "$SCAN" secret-scan "$ws" >/dev/null 2>&1; rc=$?
check "secret-scan: missing required server root" 2 "$rc"
ws=$(new_ws broken_h5); rm -rf "$ws/grid-mobile-cloudflare/_pages_deploy"
bash "$SCAN" secret-scan "$ws" >/dev/null 2>&1; rc=$?
check "secret-scan: missing required H5 _pages_deploy root" 2 "$rc"
ws=$(new_ws broken_mp); rm -rf "$ws/miniprogram"
bash "$SCAN" secret-scan "$ws" >/dev/null 2>&1; rc=$?
check "secret-scan: missing required miniprogram root" 2 "$rc"

# 5. generated directories are excluded
ws=$(new_ws generated); mkdir -p "$ws/server/node_modules" "$ws/grid-mobile-cloudflare/frontend/dist" "$ws/miniprogram/miniprogram_npm" "$ws/server/coverage" "$ws/server/build"
plant_assign "$ws/server/node_modules/gen.js"
plant_assign "$ws/grid-mobile-cloudflare/frontend/dist/gen.js"
plant_assign "$ws/miniprogram/miniprogram_npm/gen.js"
plant_assign "$ws/server/coverage/gen.js"
plant_assign "$ws/server/build/gen.js"
bash "$SCAN" secret-scan "$ws" >/dev/null 2>&1; rc=$?
check "secret-scan: excludes node_modules/dist/miniprogram_npm/coverage/build" 0 "$rc"

# 6. result directory absent -> created inside workspace
ws=$(new_ws nodir); rm -rf "$ws/security"
bash "$SCAN" secret-scan "$ws" >/dev/null 2>&1; rc=$?
check "secret-scan: creates missing result directory" 0 "$rc"
[ -d "$ws/security/scans" ] && check "secret-scan: result directory exists" 0 0 || check "secret-scan: result directory exists" 0 1

# 7. result directory cannot be created (security is a file)
ws=$(new_ws nodirfail); echo x > "$ws/security"
bash "$SCAN" secret-scan "$ws" >/dev/null 2>&1; rc=$?
check "secret-scan: result directory creation failure" 2 "$rc"

# 8. result file write failure (result path is a directory)
ws=$(new_ws writefail); mkdir -p "$ws/security/scans/secret-scan-results.txt"
bash "$SCAN" secret-scan "$ws" >/dev/null 2>&1; rc=$?
check "secret-scan: output file write failure" 2 "$rc"

# 9. npm audit: no vulnerabilities (exit 0, JSON valid)
echo '{"vulnerabilities":{},"metadata":{"vulnerabilities":{"critical":0,"high":0,"moderate":0,"low":0}}}' > "$TMP/no-vuln.json"
node "$AUDIT" --raw-exit 0 "$TMP/no-vuln.json" >/dev/null 2>&1; rc=$?
check "audit-gate: no vulnerabilities" 0 "$rc"

# 10. npm audit: vulnerabilities found (exit 1, High present)
echo '{"vulnerabilities":{"lodash":{"severity":"high"}},"metadata":{"vulnerabilities":{"critical":0,"high":1,"moderate":0,"low":0}}}' > "$TMP/high-vuln.json"
node "$AUDIT" --raw-exit 1 "$TMP/high-vuln.json" >/dev/null 2>&1; rc=$?
check "audit-gate: high vulnerability blocks" 1 "$rc"

# 11. npm audit: network/config error (raw exit > 1 even if JSON looks clean)
node "$AUDIT" --raw-exit 2 "$TMP/no-vuln.json" >/dev/null 2>&1; rc=$?
check "audit-gate: execution error never treated as clean" 2 "$rc"

# 12. npm audit: invalid/missing JSON
echo 'not-json' > "$TMP/bad.json"
node "$AUDIT" --raw-exit 0 "$TMP/bad.json" >/dev/null 2>&1; rc=$?
check "audit-gate: invalid JSON blocks" 2 "$rc"
node "$AUDIT" --raw-exit 0 "$TMP/missing.json" >/dev/null 2>&1; rc=$?
check "audit-gate: missing JSON blocks" 2 "$rc"

# 13. pnpm audit style metadata/advisories parsing
echo '{"advisories":{"1":{"severity":"critical"}},"metadata":{"vulnerabilities":{"critical":1,"high":0,"moderate":0,"low":0}}}' > "$TMP/pnpm-vuln.json"
node "$AUDIT" --raw-exit 1 "$TMP/pnpm-vuln.json" >/dev/null 2>&1; rc=$?
check "audit-gate: pnpm advisories detected" 1 "$rc"

# 14. R30 正向：provider token / 私钥 / secret 硬编码赋值必须阻断（动态假值，非占位符）
ws=$(new_ws r30_pos_token)
tok="$(fake_token)"
printf 'const k = "%s";\n' "$tok" > "$ws/server/__r30_token__.js"
bash "$SCAN" secret-scan "$ws" >/dev/null 2>&1; rc=$?
check "secret-scan R30 positive: provider token pattern" 1 "$rc"
grep -q 'server/__r30_token__.js' "$ws/security/scans/secret-scan-results.txt" && check "secret-scan R30 positive: token path reported" 0 0 || check "secret-scan R30 positive: token path reported" 0 1
grep -q "$tok" "$ws/security/scans/secret-scan-results.txt" && check "secret-scan R30 positive: token plaintext redacted" 0 1 || check "secret-scan R30 positive: token plaintext redacted" 0 0

ws=$(new_ws r30_pos_assign)
wsf="$(fake_secret)"
printf 'const JWT_SECRET = "%s";\n' "$wsf" > "$ws/server/__r30_assign__.js"
bash "$SCAN" secret-scan "$ws" >/dev/null 2>&1; rc=$?
check "secret-scan R30 positive: hardcoded secret assignment" 1 "$rc"
grep -q "$wsf" "$ws/security/scans/secret-scan-results.txt" && check "secret-scan R30 positive: assignment plaintext redacted" 0 1 || check "secret-scan R30 positive: assignment plaintext redacted" 0 0

ws=$(new_ws r30_pos_key)
printf '%s%s%s\n' '-----BEGIN RSA ' 'PRIVATE KEY' '-----' > "$ws/server/__r30_key__.js"
bash "$SCAN" secret-scan "$ws" >/dev/null 2>&1; rc=$?
check "secret-scan R30 positive: private key header" 1 "$rc"

# 15. R30 反向误报：普通变量名、注释、配置键、环境变量读取、测试占位词不得触发
ws=$(new_ws r30_neg)
cat > "$ws/server/__r30_benign__.js" <<'EOF'
// change-password / user_reset_password / passwordPolicy / password_hash
const password = process.env.DB_PASSWORD;
const jwtSecret = process.env.JWT_SECRET;
const cfg = { passwordPolicy: { minLength: 8 }, password_hash: 'x' };
const url = postgres://user:${DB_PASSWORD}@localhost/db
module.exports = { changePassword: true, resetPassword: true };
EOF
cat > "$ws/server/__r30_benign__.test.js" <<'EOF'
const password = 'TEST_ONLY_R30_DUMMY_PASSWORD';
const api_key = 'TEST_ONLY_R30_DUMMY_VALUE';
EOF
mkdir -p "$ws/docs"
cat > "$ws/docs/__r30_benign__.md" <<'EOF'
示例：JWT_SECRET=please_change_this_to_a_strong_random_secret
数据库：DB_PASSWORD=your_strong_password_here
EOF
bash "$SCAN" secret-scan "$ws" >/dev/null 2>&1; rc=$?
check "secret-scan R30 reverse: benign names/env/test placeholders/docs placeholders no finding" 0 "$rc"

# 16. R30 全仓库范围：docs / acceptance / tests / __tests__ / 根配置 / shell / sql / yaml / vue / wxml / ps1 必须扫描（不得因目录/类型跳过）
ws=$(new_ws r30_full)
plant_assign "$ws/docs/__r30_doc__.md" JWT_SECRET
plant_assign "$ws/acceptance/__r30_acceptance__.txt" api_key
plant_assign "$ws/server/__tests__/__r30_test__.js" api_key
plant_assign "$ws/server/tests/__r30_case__.ts" api_key
plant_assign "$ws/tools/__r30_tool__.mjs" api_key
plant_assign "$ws/sql/__r30_seed__.sql" DB_PASSWORD
plant_assign "$ws/deploy/__r30_deploy__.yaml" DB_PASSWORD
plant_assign "$ws/scripts/__r30_script__.ps1" DB_PASSWORD
plant_assign "$ws/scripts/__r30_script__.sh" DB_PASSWORD
plant_assign "$ws/performance/__r30_perf__.js" api_key
plant_assign "$ws/__r30_root_config__.json" api_key
plant_assign "$ws/安全看板vben/__r30_view__.vue" api_key
plant_assign "$ws/miniprogram/__r30_view__.wxml" api_key
bash "$SCAN" secret-scan "$ws" >/dev/null 2>&1; rc=$?
check "secret-scan R30 full workspace: findings across docs/acceptance/tests/config/scripts" 1 "$rc"
for expected in \
  "docs/__r30_doc__.md" "acceptance/__r30_acceptance__.txt" "server/__tests__/__r30_test__.js" \
  "server/tests/__r30_case__.ts" "tools/__r30_tool__.mjs" "sql/__r30_seed__.sql" \
  "deploy/__r30_deploy__.yaml" "scripts/__r30_script__.ps1" "scripts/__r30_script__.sh" \
  "performance/__r30_perf__.js" "__r30_root_config__.json" \
  "安全看板vben/__r30_view__.vue" "miniprogram/__r30_view__.wxml"; do
  if grep -qF "$expected" "$ws/security/scans/secret-scan-results.txt"; then
    echo "scope-ok file=$expected"
    PASS=$((PASS + 1))
  else
    echo "scope-fail file=$expected not reported"
    FAIL=$((FAIL + 1))
  fi
done

# 17. 扫描执行失败：缺少 scanner 实现文件必须 exit 2（不得报告干净）
ws=$(new_ws r30_execfail)
mkdir -p "$TMP/r30_broken_ci"
cp "$SCAN" "$TMP/r30_broken_ci/security-scan.sh"
bash "$TMP/r30_broken_ci/security-scan.sh" secret-scan "$ws" >/dev/null 2>&1; rc=$?
check "secret-scan R30 execution failure: scanner missing -> exit 2" 2 "$rc"

# 18. 根配置/文本类型全覆盖：.env / .example / .md / .json / .vue / .wxml 各一个正向命中均报告
ws=$(new_ws r30_types)
for f in ".env.production:DB_PASSWORD" "deploy/config/app.env.example:DB_PASSWORD" "docs/__r30_type__.md:api_key" "config/__r30_type__.json:api_key" "安全看板vben/src/__r30_type__.vue:api_key" "miniprogram/pages/__r30_type__.wxml:api_key"; do
  file="${f%%:*}"; key="${f##*:}"
  val="$(fake_secret)"
  mkdir -p "$(dirname "$ws/$file")"
  printf '%s="%s"\n' "$key" "$val" > "$ws/$file"
done
bash "$SCAN" secret-scan "$ws" >/dev/null 2>&1; rc=$?
check "secret-scan R30 extension coverage: env/example/md/json/vue/wxml" 1 "$rc"
for expected in ".env.production" "deploy/config/app.env.example" "docs/__r30_type__.md" "config/__r30_type__.json" "安全看板vben/src/__r30_type__.vue" "miniprogram/pages/__r30_type__.wxml"; do
  grep -qF "$expected" "$ws/security/scans/secret-scan-results.txt" && { echo "extension-ok file=$expected"; PASS=$((PASS + 1)); } || { echo "extension-fail file=$expected"; FAIL=$((FAIL + 1)); }
done

# 19. 结果文件权限/写入失败已有第 7/8 项；补：无参数/未知命令必须 exit 2
bash "$SCAN" >/dev/null 2>&1; rc=$?
check "secret-scan R30 usage error -> exit 2" 2 "$rc"

# 20. R31 WP-A：注释/纯字母密码/Markdown/YAML 漏报修复正向测试（动态生成假值）
r31_alpha_secret() {
  printf 'Zxcvbnm%s' "$(printf 'Qwerty%.0s' {1..2})"
}
r31_pos_case() {
  local name="$1" ws_name="$2" rel="$3" content="$4" secret="$5"
  local ws; ws=$(new_ws "$ws_name")
  mkdir -p "$(dirname "$ws/$rel")"
  printf '%s\n' "$content" > "$ws/$rel"
  bash "$SCAN" secret-scan "$ws" >/dev/null 2>&1; local rc=$?
  check "secret-scan R31 positive: $name" 1 "$rc"
  grep -qF "$rel" "$ws/security/scans/secret-scan-results.txt" && check "secret-scan R31 positive: $name path" 0 0 || check "secret-scan R31 positive: $name path" 0 1
  grep -qF "$secret" "$ws/security/scans/secret-scan-results.txt" && check "secret-scan R31 positive: $name plaintext redacted" 0 1 || check "secret-scan R31 positive: $name plaintext redacted" 0 0
}

alpha="$(r31_alpha_secret)"
tok="$(fake_token)"
r31_pos_case "DB_PASSWORD pure alpha password" r31_pos_db "server/r31_db.env" "DB_PASSWORD=$alpha" "$alpha"
r31_pos_case "API_KEY quoted pure alpha key" r31_pos_api "server/r31_api.env" "API_KEY=\"$alpha\"" "$alpha"
r31_pos_case "JWT_SECRET quoted pure alpha secret" r31_pos_jwt "server/r31_jwt.env" "JWT_SECRET=\"$alpha\"" "$alpha"
r31_pos_case "shell comment API_TOKEN" r31_pos_sh_comment "scripts/r31_comment.sh" "# API_TOKEN=$tok" "$tok"
r31_pos_case "JS comment password assignment" r31_pos_js_comment "server/r31_comment.js" "// password = \"$alpha\"" "$alpha"
r31_pos_case "shell comment postgres URI" r31_pos_pg_comment "scripts/r31_pg_comment.sh" "# postgres://user:$alpha@db.example.com:5432/hse" "$alpha"
r31_pos_case "YAML comment provider token" r31_pos_yaml_comment "deploy/r31_comment.yaml" "# OPENAI_API_KEY: \"$tok\"" "$tok"

ws=$(new_ws r31_pos_markdown)
mkdir -p "$ws/docs"
cat > "$ws/docs/r31_markdown.md" <<EOF
\`\`\`bash
API_KEY="$alpha"
\`\`\`
EOF
bash "$SCAN" secret-scan "$ws" >/dev/null 2>&1; rc=$?
check "secret-scan R31 positive: Markdown code block hardcoded credential" 1 "$rc"
grep -qF "docs/r31_markdown.md" "$ws/security/scans/secret-scan-results.txt" && check "secret-scan R31 positive: Markdown path" 0 0 || check "secret-scan R31 positive: Markdown path" 0 1
grep -qF "$alpha" "$ws/security/scans/secret-scan-results.txt" && check "secret-scan R31 positive: Markdown plaintext redacted" 0 1 || check "secret-scan R31 positive: Markdown plaintext redacted" 0 0

# 21. R31 WP-A 反向误报：环境变量引用、明确 TEST_ONLY 假值、占位符、普通变量名/字段名不得触发
ws=$(new_ws r31_neg)
mkdir -p "$ws/deploy" "$ws/docs"
cat > "$ws/server/r31_benign.js" <<'EOF'
const fromEnv = process.env.DB_PASSWORD;
const viaTemplate = `${DB_PASSWORD}`;
const viaShellRef = "$DB_PASSWORD";
const fields = {
  password: 'CHANGE_ME',
  api_key: 'REDACTED',
  jwt_secret: 'PLACEHOLDER',
  passwordPolicy: { minLength: 8 },
  password_hash: 'x',
};
const testOnlyPassword = 'TEST_ONLY_R31_DUMMY_PASSWORD';
const testOnlyApiKey = 'TEST_ONLY_R31_DUMMY_API_KEY';
const userPassword = 'not-a-credential';
module.exports = { fromEnv, viaTemplate, viaShellRef, fields, testOnlyPassword, testOnlyApiKey };
EOF
cat > "$ws/deploy/r31_benign.env" <<'EOF'
DB_PASSWORD=${DB_PASSWORD}
API_KEY=$API_KEY
JWT_SECRET=CHANGE_ME
EOF
cat > "$ws/docs/r31_benign.md" <<'EOF'
示例：JWT_SECRET=CHANGE_ME
占位：DB_PASSWORD=REDACTED
测试：API_KEY=PLACEHOLDER
EOF
bash "$SCAN" secret-scan "$ws" >/dev/null 2>&1; rc=$?
check "secret-scan R31 reverse: env refs/TEST_ONLY/placeholders/benign fields no finding" 0 "$rc"
if [ -f "$ws/security/scans/secret-scan-results.txt" ] && grep -q 'No findings' "$ws/security/scans/secret-scan-results.txt"; then
  check "secret-scan R31 reverse: clean output recorded" 0 0
else
  check "secret-scan R31 reverse: clean output recorded" 0 1
fi

# 22. R31 公开交付兼容：map 到 ci-workflows-reference 的 workflow 仍按 CI 测试夹具规则处理；扫描器自身副本按相对路径排除
ws=$(new_ws r31_mapped_workflow)
mkdir -p "$ws/ci-workflows-reference/.github/workflows"
ci_pw_case="postgres"
ci_db_case="hse_test_pw"
ci_jwt_case="test-secret"
cat > "$ws/ci-workflows-reference/.github/workflows/ci.yml" <<EOF
env:
  POSTGRES_PASSWORD: $ci_pw_case
  DB_PASSWORD: $ci_db_case
  JWT_SECRET: $ci_jwt_case
EOF
bash "$SCAN" secret-scan "$ws" >/dev/null 2>&1; rc=$?
check "secret-scan R31 mapped ci-workflows-reference uses CI fixture rules" 0 "$rc"

ws=$(new_ws r31_self_copy)
mkdir -p "$ws/scripts/ci"
cp "$ROOT/scripts/ci/secret-scan.mjs" "$ws/scripts/ci/secret-scan.mjs"
bash "$SCAN" secret-scan "$ws" >/dev/null 2>&1; rc=$?
check "secret-scan R31 scanner self copy excluded by relative path" 0 "$rc"

# 23. R32 WP-A 正向：大写下划线格式的引号字面量/注释/Markdown/YAML 密钥必须检出（不再当环境变量名豁免）
r32_pos_case() { r31_pos_case "$@"; }
r32_u1="THIS_IS_A_REAL_SECRET"
r32_u2="SUPER_SECRET_VALUE"
r32_u3="JWT_SECRET_VALUE"
r32_pos_case "API_KEY quoted uppercase-underscore literal" r32_pos_api "server/r32_api.env" "API_KEY=\"$r32_u1\"" "$r32_u1"
r32_pos_case "DB_PASSWORD quoted uppercase-underscore literal" r32_pos_db "server/r32_db.env" "DB_PASSWORD=\"$r32_u2\"" "$r32_u2"
r32_pos_case "JWT_SECRET quoted uppercase-underscore literal" r32_pos_jwt "server/r32_jwt.env" "JWT_SECRET=\"$r32_u3\"" "$r32_u3"
r32_pos_case "YAML quoted uppercase-underscore secret" r32_pos_yaml "deploy/r32_secret.yaml" "api_key: \"$r32_u1\"" "$r32_u1"
r32_pos_case "JS comment uppercase-underscore secret" r32_pos_comment "server/r32_comment.js" "// JWT_SECRET = \"$r32_u3\"" "$r32_u3"

ws=$(new_ws r32_pos_markdown)
mkdir -p "$ws/docs"
cat > "$ws/docs/r32_markdown.md" <<EOF
\`\`\`yaml
API_KEY: "$r32_u1"
\`\`\`
EOF
bash "$SCAN" secret-scan "$ws" >/dev/null 2>&1; rc=$?
check "secret-scan R32 positive: Markdown code block uppercase-underscore secret" 1 "$rc"
grep -qF "docs/r32_markdown.md" "$ws/security/scans/secret-scan-results.txt" && check "secret-scan R32 positive: Markdown uppercase path" 0 0 || check "secret-scan R32 positive: Markdown uppercase path" 0 1
grep -qF "$r32_u1" "$ws/security/scans/secret-scan-results.txt" && check "secret-scan R32 positive: Markdown uppercase plaintext redacted" 0 1 || check "secret-scan R32 positive: Markdown uppercase plaintext redacted" 0 0

# 24. R32 WP-A 反向：仅明确环境变量引用/合法占位符/普通变量与字段名放行
ws=$(new_ws r32_neg)
mkdir -p "$ws/deploy" "$ws/docs"
r32_neg_user_pw="userPassword"
r32_neg_req_val="reqValue"
cat > "$ws/server/r32_benign.js" <<EOF
const fromEnv = process.env.DB_PASSWORD;
const viaTemplate = \`\${DB_PASSWORD}\`;
const viaShellRef = "\$DB_PASSWORD";
const userPassword = 'TEST_ONLY_R32_DUMMY_PASSWORD';
const password = $r32_neg_user_pw;
const payload = { password: $r32_neg_req_val };
const fields = {
  password: 'CHANGE_ME',
  api_key: 'REDACTED',
  jwt_secret: 'PLACEHOLDER',
  passwordPolicy: { minLength: 8 },
  password_hash: 'x',
};
module.exports = { fromEnv, viaTemplate, viaShellRef, userPassword, password, payload, fields };
EOF
cat > "$ws/deploy/r32_benign.env" <<'EOF'
DB_PASSWORD=${DB_PASSWORD}
API_KEY=$DB_PASSWORD
JWT_SECRET=CHANGE_ME
EOF
cat > "$ws/docs/r32_benign.md" <<'EOF'
示例：JWT_SECRET=CHANGE_ME
占位：DB_PASSWORD=REDACTED
测试：API_KEY=PLACEHOLDER
EOF
bash "$SCAN" secret-scan "$ws" >/dev/null 2>&1; rc=$?
check "secret-scan R32 reverse: env refs/valid placeholders/ordinary variable and field names no finding" 0 "$rc"
if [ -f "$ws/security/scans/secret-scan-results.txt" ] && grep -q 'No findings' "$ws/security/scans/secret-scan-results.txt"; then
  check "secret-scan R32 reverse: clean output recorded" 0 0
else
  check "secret-scan R32 reverse: clean output recorded" 0 1
fi

# 25. R33 WP-A 正向：敏感字段的 Unicode/中文/日文密钥必须检出（不再对非 ASCII 值整类放行）
r33_pos_case() {
  local name="$1" ws_name="$2" rel="$3" content="$4" secret="$5"
  local ws; ws=$(new_ws "$ws_name")
  mkdir -p "$(dirname "$ws/$rel")"
  printf '%s\n' "$content" > "$ws/$rel"
  bash "$SCAN" secret-scan "$ws" >/dev/null 2>&1; local rc=$?
  check "secret-scan R33 positive: $name" 1 "$rc"
  grep -qF "$rel" "$ws/security/scans/secret-scan-results.txt" && check "secret-scan R33 positive: $name path" 0 0 || check "secret-scan R33 positive: $name path" 0 1
  grep -qF "$secret" "$ws/security/scans/secret-scan-results.txt" && check "secret-scan R33 positive: $name plaintext redacted" 0 1 || check "secret-scan R33 positive: $name plaintext redacted" 0 0
}

r33_cn_pw="宁津环卫数据库测试口令甲乙丙丁"
r33_mixed="宁津Jwt密钥Ab12Cd34"
r33_uni="密钥Key日本語テスト🔐"
r33_access="访问令牌中文Token甲乙丙丁"
r33_private="私钥中文内容甲乙丙丁"
r33_pos_case "DB_PASSWORD Chinese literal" r33_pos_db_cn "server/r33_db_cn.env" "DB_PASSWORD=\"$r33_cn_pw\"" "$r33_cn_pw"
r33_pos_case "JWT_SECRET Chinese+ASCII mixed literal" r33_pos_jwt_mixed "server/r33_jwt_mixed.env" "JWT_SECRET=\"$r33_mixed\"" "$r33_mixed"
r33_pos_case "API_KEY Unicode literal" r33_pos_api_uni "server/r33_api_uni.js" "const API_KEY = \"$r33_uni\";" "$r33_uni"
r33_pos_case "ACCESS_TOKEN Unicode literal" r33_pos_access_uni "server/r33_access_uni.env" "ACCESS_TOKEN=\"$r33_access\"" "$r33_access"
r33_pos_case "PRIVATE_KEY Chinese literal" r33_pos_private_cn "server/r33_private_cn.env" "PRIVATE_KEY=\"$r33_private\"" "$r33_private"
r33_pos_case "YAML Unicode credential assignment" r33_pos_yaml_uni "deploy/r33_unicode.yaml" "api_key: \"$r33_cn_pw\"" "$r33_cn_pw"
r33_pos_case "JS comment Unicode credential assignment" r33_pos_comment_uni "server/r33_comment_uni.js" "// JWT_SECRET = \"$r33_cn_pw\"" "$r33_cn_pw"
r33_pos_case "Shell comment Unicode credential assignment" r33_pos_shell_comment_uni "scripts/r33_comment_uni.sh" "# API_KEY=\"$r33_uni\"" "$r33_uni"

ws=$(new_ws r33_pos_markdown_unicode)
mkdir -p "$ws/docs"
cat > "$ws/docs/r33_unicode.md" <<EOF
\`\`\`yaml
DB_PASSWORD: "$r33_mixed"
\`\`\`
EOF
bash "$SCAN" secret-scan "$ws" >/dev/null 2>&1; rc=$?
check "secret-scan R33 positive: Markdown code block Unicode credential" 1 "$rc"
grep -qF "docs/r33_unicode.md" "$ws/security/scans/secret-scan-results.txt" && check "secret-scan R33 positive: Markdown Unicode path" 0 0 || check "secret-scan R33 positive: Markdown Unicode path" 0 1
grep -qF "$r33_mixed" "$ws/security/scans/secret-scan-results.txt" && check "secret-scan R33 positive: Markdown Unicode plaintext redacted" 0 1 || check "secret-scan R33 positive: Markdown Unicode plaintext redacted" 0 0

# 26. R33 WP-A 反向：普通中文 UI 文案、说明文字、中文字段名、环境变量引用与严格占位符不误报
ws=$(new_ws r33_neg)
mkdir -p "$ws/deploy" "$ws/docs"
cat > "$ws/server/r33_benign_zh.js" <<'EOF'
const pageTitle = "安全管理系统";
const emptyText = "暂无隐患记录";
const description = "请输入正确的用户名和密码后重试";
const fields = {
  姓名: "张三",
  部门: "环卫所",
  密码字段: "请输入密码",
};
const fromEnv = process.env.DB_PASSWORD;
const viaTemplate = `${DB_PASSWORD}`;
const viaShellRef = "$DB_PASSWORD";
const placeholders = {
  DB_PASSWORD: "TEST_ONLY_中文测试假值",
  JWT_SECRET: "CHANGE_ME",
  API_KEY: "REDACTED",
  ACCESS_TOKEN: "PLACEHOLDER",
};
module.exports = { pageTitle, emptyText, description, fields, fromEnv, viaTemplate, viaShellRef, placeholders };
EOF
cat > "$ws/docs/r33_benign_zh.md" <<'EOF'
# 安全看板使用说明
请在系统设置中修改密码，确保账户安全。
普通说明文字不包含任何凭据赋值。
EOF
cat > "$ws/deploy/r33_benign.env" <<'EOF'
DB_PASSWORD=${DB_PASSWORD}
API_KEY=$DB_PASSWORD
JWT_SECRET=CHANGE_ME
ACCESS_TOKEN=PLACEHOLDER
EOF
bash "$SCAN" secret-scan "$ws" >/dev/null 2>&1; rc=$?
check "secret-scan R33 reverse: Chinese UI copy/normal Chinese fields/env refs/placeholders no finding" 0 "$rc"
if [ -f "$ws/security/scans/secret-scan-results.txt" ] && grep -q 'No findings' "$ws/security/scans/secret-scan-results.txt"; then
  check "secret-scan R33 reverse: clean output recorded" 0 0
else
  check "secret-scan R33 reverse: clean output recorded" 0 1
fi

# 27. R34 WP-A 正向：SAMPLE/FAKE/MOCK/DUMMY/EXAMPLE 词段不得整体豁免真实凭据
r34_pos_case() {
  local name="$1" ws_name="$2" rel="$3" content="$4" secret="$5"
  local ws; ws=$(new_ws "$ws_name")
  mkdir -p "$(dirname "$ws/$rel")"
  printf '%s\n' "$content" > "$ws/$rel"
  bash "$SCAN" secret-scan "$ws" >/dev/null 2>&1; local rc=$?
  check "secret-scan R34 positive: $name" 1 "$rc"
  grep -qF "$rel" "$ws/security/scans/secret-scan-results.txt" && check "secret-scan R34 positive: $name path" 0 0 || check "secret-scan R34 positive: $name path" 0 1
  grep -qF "$secret" "$ws/security/scans/secret-scan-results.txt" && check "secret-scan R34 positive: $name plaintext redacted" 0 1 || check "secret-scan R34 positive: $name plaintext redacted" 0 0
}

r34_sample="MY_REAL_SECRET_SAMPLE_ABCDEF"
r34_mock="REAL_API_KEY_MOCK_2026"
r34_fake="THIS_IS_A_REAL_FAKE_SECRET_123"
r34_unicode_mock="真实密钥MOCK_日本語Ab12"
r34_unicode_example="密钥EXAMPLE_値Ab12"
r34_pos_case "DB_PASSWORD with SAMPLE word" r34_pos_sample "server/r34_sample.env" "DB_PASSWORD=\"$r34_sample\"" "$r34_sample"
r34_pos_case "API_KEY with MOCK word" r34_pos_mock "server/r34_mock.js" "const API_KEY = \"$r34_mock\";" "$r34_mock"
r34_pos_case "JWT_SECRET with FAKE word" r34_pos_fake "server/r34_fake.env" "JWT_SECRET=\"$r34_fake\"" "$r34_fake"
r34_pos_case "Unicode mixed credential with MOCK word" r34_pos_uni_mock "deploy/r34_uni_mock.yaml" "api_key: \"$r34_unicode_mock\"" "$r34_unicode_mock"
r34_pos_case "Unicode mixed credential with EXAMPLE word" r34_pos_uni_example "docs/r34_uni_example.md" "JWT_SECRET=\"$r34_unicode_example\"" "$r34_unicode_example"

# 28. R34 WP-A 正向：URL 形式敏感凭据、PostgreSQL URI、URL userinfo、敏感 query 参数必须检出
r34_pgpass="RealPgPass123"
r34_urlpass="UrlPass12345"
r34_querypass="QuerySecret98765"
r34_urlkey="UrlKeySecret12345"
r34_pos_case "PostgreSQL URI password" r34_pos_pg_uri "server/r34_pg_uri.env" "DATABASE_URL=\"postgresql://hse_app:$r34_pgpass@db.example.com:5432/safety_dashboard\"" "$r34_pgpass"
r34_pos_case "HTTP URL userinfo password" r34_pos_url_userinfo "server/r34_url_userinfo.js" "const SERVICE_URL = \"https://hse_user:$r34_urlpass@example.com/api\";" "$r34_urlpass"
r34_pos_case "URL sensitive query parameter" r34_pos_url_query "server/r34_url_query.env" "API_BASE_URL=\"https://example.com/api?token=$r34_querypass\"" "$r34_querypass"
r34_pos_case "Sensitive field with URL value" r34_pos_url_field "server/r34_url_field.env" "API_KEY=\"https://example.com/secret/$r34_urlkey\"" "$r34_urlkey"

# 29. R34 WP-A 反向：合法占位符、TEST_ONLY 夹具、环境变量引用、普通中文文案与普通 URL 字段不得误报
ws=$(new_ws r34_neg)
mkdir -p "$ws/deploy" "$ws/docs"
cat > "$ws/server/r34_benign_zh.js" <<'EOF'
const pageTitle = "安全管理系统";
const description = "普通说明文字：请在系统设置中修改密码后重试";
const fields = { 姓名: "张三", 密码字段: "请输入密码" };
const apiBaseUrl = "https://api.example.com/v1";
const serviceUrl = "https://service.example.com/api";
const placeholders = {
  DB_PASSWORD: "CHANGE_ME",
  API_KEY: "REDACTED",
  JWT_SECRET: "PLACEHOLDER",
  ACCESS_TOKEN: "TEST_ONLY_R34_FIXTURE",
};
const fromEnv = process.env.DB_PASSWORD;
const viaTemplate = `${DB_PASSWORD}`;
const viaShellRef = "$DB_PASSWORD";
module.exports = { pageTitle, description, fields, apiBaseUrl, serviceUrl, placeholders, fromEnv, viaTemplate, viaShellRef };
EOF
cat > "$ws/deploy/r34_benign.env" <<'EOF'
API_BASE_URL="https://api.example.com/v1"
SERVICE_URL="https://service.example.com/api"
DB_PASSWORD=${DB_PASSWORD}
JWT_SECRET=CHANGE_ME
API_KEY=TEST_ONLY_R34_FIXTURE
ACCESS_TOKEN=PLACEHOLDER
EOF
cat > "$ws/docs/r34_benign_zh.md" <<'EOF'
# 安全看板使用说明
普通中文 UI 文案、说明文字和中文字段名不包含任何凭据赋值。
请在系统设置中修改密码，确保账号安全。
EOF
bash "$SCAN" secret-scan "$ws" >/dev/null 2>&1; rc=$?
check "secret-scan R34 reverse: placeholders/TEST_ONLY/env refs/Chinese copy/non-credential URLs no finding" 0 "$rc"
if [ -f "$ws/security/scans/secret-scan-results.txt" ] && grep -q 'No findings' "$ws/security/scans/secret-scan-results.txt"; then
  check "secret-scan R34 reverse: clean output recorded" 0 0
else
  check "secret-scan R34 reverse: clean output recorded" 0 1
fi


# 30. R34-FIX01 WP-A 正向：内嵌 TEST_ONLY/CHANGE_ME/PLACEHOLDER/REDACTED/DO_NOT_USE 不得自动豁免
fix01_pos_case() {
  local name="$1" ws_name="$2" rel="$3" content="$4" secret="$5"
  local ws; ws=$(new_ws "$ws_name")
  mkdir -p "$(dirname "$ws/$rel")"
  printf '%s\n' "$content" > "$ws/$rel"
  bash "$SCAN" secret-scan "$ws" >/dev/null 2>&1; local rc=$?
  check "secret-scan R34-FIX01 positive: $name" 1 "$rc"
  grep -qF "$rel" "$ws/security/scans/secret-scan-results.txt" && check "secret-scan R34-FIX01 positive: $name path" 0 0 || check "secret-scan R34-FIX01 positive: $name path" 0 1
  grep -qF "$secret" "$ws/security/scans/secret-scan-results.txt" && check "secret-scan R34-FIX01 positive: $name plaintext redacted" 0 1 || check "secret-scan R34-FIX01 positive: $name plaintext redacted" 0 0
}

f01_db_testonly="REAL_DB_PASSWORD_""TEST_ONLY_SUFFIX"
f01_jwt_changeme="MY_REAL_SECRET_""CHANGE_ME_ABCDEF"
f01_api_placeholder="REAL_KEY_""PLACEHOLDER_SUFFIX"
f01_unicode_testonly="真实密码""TEST_ONLY""_日本語Ab12"
f01_db_redacted="REAL_DB_SECRET_""REDACTED""_9xQ"
f01_jwt_donotuse="REAL_JWT_SECRET_""DO_NOT_USE""_7kM"
f01_url_dbpass="RealFix01DbPassUrlSecret123"
f01_url_apikey="RealFix01ApiKeyUriSecret123"
f01_url_jwt="RealFix01JwtEndpointSecret123"
f01_query_secret="RealFix01QuerySecret98765"
f01_userinfo_pass="RealFix01UserInfoPass987"

fix01_pos_case "DB_PASSWORD embedded TEST_ONLY" f01_pos_db_testonly "server/f01_db_testonly.env" "DB_PASSWORD=\"$f01_db_testonly\"" "$f01_db_testonly"
fix01_pos_case "JWT_SECRET embedded CHANGE_ME" f01_pos_jwt_changeme "server/f01_jwt_changeme.env" "JWT_SECRET=\"$f01_jwt_changeme\"" "$f01_jwt_changeme"
fix01_pos_case "API_KEY embedded PLACEHOLDER" f01_pos_api_placeholder "server/f01_api_placeholder.env" "API_KEY=\"$f01_api_placeholder\"" "$f01_api_placeholder"
fix01_pos_case "Unicode mixed credential embedded TEST_ONLY" f01_pos_unicode_testonly "deploy/f01_unicode_testonly.yaml" "api_key: \"$f01_unicode_testonly\"" "$f01_unicode_testonly"
fix01_pos_case "DB_PASSWORD embedded REDACTED" f01_pos_db_redacted "server/f01_db_redacted.env" "DB_PASSWORD=\"$f01_db_redacted\"" "$f01_db_redacted"
fix01_pos_case "JWT_SECRET embedded DO_NOT_USE" f01_pos_jwt_donotuse "server/f01_jwt_donotuse.env" "JWT_SECRET=\"$f01_jwt_donotuse\"" "$f01_jwt_donotuse"

# 31. R34-FIX01 WP-B 正向：敏感字段带 _URL/_URI/_ENDPOINT 后缀不得被跳过；URL 敏感 query/userinfo 仍检出
fix01_pos_case "Sensitive DB_PASSWORD_URL field with URL value" f01_pos_dbpass_url "server/f01_dbpass_url.env" "DB_PASSWORD_URL=\"https://example.com/secret/$f01_url_dbpass\"" "$f01_url_dbpass"
fix01_pos_case "Sensitive API_KEY_URI field with URL value" f01_pos_apikey_uri "server/f01_apikey_uri.env" "API_KEY_URI=\"https://example.com/secret/$f01_url_apikey\"" "$f01_url_apikey"
fix01_pos_case "Sensitive JWT_SECRET_ENDPOINT field with URL value" f01_pos_jwt_endpoint "server/f01_jwt_endpoint.env" "JWT_SECRET_ENDPOINT=\"https://example.com/secret/$f01_url_jwt\"" "$f01_url_jwt"
fix01_pos_case "Sensitive URL query parameter" f01_pos_url_query "server/f01_url_query.env" "API_BASE_URL=\"https://example.com/api?token=$f01_query_secret\"" "$f01_query_secret"
fix01_pos_case "URL userinfo password" f01_pos_url_userinfo "server/f01_url_userinfo.env" "SERVICE_URL=\"https://hse_user:$f01_userinfo_pass@example.com/api\"" "$f01_userinfo_pass"

# 32. R34-FIX01 反向：整值占位符、TEST_ONLY_ 前缀夹具、环境变量引用、普通中文文案和普通 URL 字段不得误报
ws=$(new_ws f01_neg_a)
mkdir -p "$ws/deploy" "$ws/docs"
cat > "$ws/server/f01_benign_placeholders.js" <<'EOF'
const placeholders = {
  DB_PASSWORD: "CHANGE_ME",
  JWT_SECRET: "TEST_ONLY",
  API_KEY: "REDACTED",
  ACCESS_TOKEN: "PLACEHOLDER",
  AUTH_TOKEN: "DO_NOT_USE",
  PRIVATE_KEY: "NOT_A_SECRET",
};
const fixture = { API_KEY: "TEST_ONLY_R34_FIX01_FIXTURE", DB_PASSWORD: "TEST_ONLY_中文测试假值", HIST_PASSWORD: "REDACTED_ADMIN_DEFAULT" };
const fromEnv = process.env.DB_PASSWORD;
const fromProcess = process.env.JWT_SECRET;
const viaTemplate = `${DB_PASSWORD}`;
const viaShellRef = "$DB_PASSWORD";
module.exports = { placeholders, fixture, fromEnv, fromProcess, viaTemplate, viaShellRef };
EOF
cat > "$ws/deploy/f01_benign.env" <<'EOF'
DB_PASSWORD=CHANGE_ME
JWT_SECRET=TEST_ONLY
API_KEY=REDACTED
ACCESS_TOKEN=PLACEHOLDER
AUTH_TOKEN=DO_NOT_USE
PRIVATE_KEY=NOT_A_SECRET
DB_PASSWORD_URL=${DB_PASSWORD_URL}
API_KEY_URI=$API_KEY_URI
JWT_SECRET_ENDPOINT={{ JWT_SECRET_ENDPOINT }}
EOF
cat > "$ws/docs/f01_benign_zh.md" <<'EOF'
# 安全看板使用说明
普通中文说明：请在系统设置中修改密码，确保账号安全。
界面文案：密码输入框、保存按钮、返回按钮。
EOF
bash "$SCAN" secret-scan "$ws" >/dev/null 2>&1; rc=$?
check "secret-scan R34-FIX01 reverse WP-A: whole placeholders/TEST_ONLY_ prefix/env refs/Chinese copy no finding" 0 "$rc"
if [ -f "$ws/security/scans/secret-scan-results.txt" ] && grep -q 'No findings' "$ws/security/scans/secret-scan-results.txt"; then
  check "secret-scan R34-FIX01 reverse WP-A: clean output recorded" 0 0
else
  check "secret-scan R34-FIX01 reverse WP-A: clean output recorded" 0 1
fi

ws=$(new_ws f01_neg_b)
mkdir -p "$ws/deploy"
cat > "$ws/server/f01_benign_urls.js" <<'EOF'
const API_BASE_URL = "https://api.example.com/v1";
const SERVICE_URL = "https://service.example.com/api";
const API_BASE_URL_WITH_REF = "https://api.example.com/v1?token=${API_TOKEN}";
const DB_PASSWORD_URL = "${DB_PASSWORD_URL}";
const API_KEY_URI = "$API_KEY_URI";
const JWT_SECRET_ENDPOINT = "{{ JWT_SECRET_ENDPOINT }}";
module.exports = { API_BASE_URL, SERVICE_URL, API_BASE_URL_WITH_REF, DB_PASSWORD_URL, API_KEY_URI, JWT_SECRET_ENDPOINT };
EOF
cat > "$ws/deploy/f01_benign_urls.env" <<'EOF'
API_BASE_URL="https://api.example.com/v1"
SERVICE_URL="https://service.example.com/api"
API_BASE_URL_WITH_REF="https://api.example.com/v1?token=${API_TOKEN}"
DB_PASSWORD_URL="${DB_PASSWORD_URL}"
API_KEY_URI="$API_KEY_URI"
JWT_SECRET_ENDPOINT="{{ JWT_SECRET_ENDPOINT }}"
EOF
bash "$SCAN" secret-scan "$ws" >/dev/null 2>&1; rc=$?
check "secret-scan R34-FIX01 reverse WP-B: ordinary URL fields/template variables/env refs no finding" 0 "$rc"
if [ -f "$ws/security/scans/secret-scan-results.txt" ] && grep -q 'No findings' "$ws/security/scans/secret-scan-results.txt"; then
  check "secret-scan R34-FIX01 reverse WP-B: clean output recorded" 0 0
else
  check "secret-scan R34-FIX01 reverse WP-B: clean output recorded" 0 1
fi
echo "----"
echo "coverage_roots=${#REQUIRED_ROOTS[@]}"
echo "tests: $((PASS + FAIL)), passed: $PASS, failed: $FAIL"
[ "$FAIL" -eq 0 ]