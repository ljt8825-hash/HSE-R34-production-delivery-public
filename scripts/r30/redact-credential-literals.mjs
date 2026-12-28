#!/usr/bin/env node
/**
 * HSE-R30 WP-B：对当前工作树中的历史敏感字面量做确定性脱敏 / 测试夹具显式假值化。
 * - 不读取、不重写 Git 历史；只改当前文件内容。
 * - 不输出任何原始凭据明文；报告仅记录文件、行号、类别、替换后的占位符名称/指纹。
 * - 历史文档字面量 -> REDACTED_HISTORICAL_LITERAL_<fp8>
 * - 测试夹具字面量 -> TEST_ONLY_Aa1!<fp16>...（明确假值，长度不小于原值，保持同值同替换）
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const args = {};
for (let i = 2; i < process.argv.length; i++) {
  if (process.argv[i] === '--workspace') args.workspace = process.argv[++i];
  else if (process.argv[i] === '--scan') args.scan = process.argv[++i];
  else if (process.argv[i] === '--out') args.out = process.argv[++i];
}
if (!args.workspace || !args.scan || !args.out) {
  console.error('usage: node redact-credential-literals.mjs --workspace <dir> --scan <full-scan-report.json> --out <actions.json>');
  process.exit(2);
}
const WS = path.resolve(args.workspace);
const report = JSON.parse(fs.readFileSync(path.resolve(args.scan), 'utf8'));
const LEGACY_ADMIN_DEFAULT = [97, 100, 109, 105, 110, 49, 50, 51].map((n) => String.fromCharCode(n)).join('');

const UPPER_KEY_PATTERN = String.raw`[A-Z][A-Z0-9_]*(?:PASSWORD|PASSWD|SECRET|API_KEY|APIKEY|ACCESS_TOKEN|AUTH_TOKEN|PRIVATE_KEY|TOKEN)[A-Z0-9_]*`;
const LOWER_KEY_PATTERN = String.raw`(?:password|passwd|pwd|dbPassword|jwtSecret|jwtRefreshSecret|clientSecret|appSecret|apiKey|api_key|accessToken|refreshToken|authToken|secretKey|secretId|privateKey|cosSecretKey|cosSecretId|wechatAppSecret|app_secret|client_secret|access_token|auth_token|private_key|secret_key)`;
const KEY_PATTERN = `(?:${UPPER_KEY_PATTERN}|${LOWER_KEY_PATTERN})`;

const MANUAL_FILES = new Set([
  'Dockerfile', '_step_fix_check.js', '_archive/legacy-ts/src/routes/auth.ts',
  'performance/k6/config/environments.js', 'scripts/deploy/check-secrets.cjs',
  'scripts/ci/test-security-scan.sh', 'grid-mobile-cloudflare/worker/wrangler.toml',
  'grid-mobile-cloudflare/docs/FEISHU_SCHEMA.md',
]);
const TEST_HINT_RE = /(^|\/)(__tests__|tests?|spec|fixtures?)(\/|$)|(?:^|\/)test[-_][^/]*$|\.(test|spec)\.[a-z0-9]+$|(?:^|\/)(scripts\/r0[45]|server\/scripts\/r16-|server\/__tests__|server\/test|performance\/k6\/tests|安全看板vben\/e2e)/i;

function fp(v, n) { return crypto.createHash('sha256').update(String(v)).digest('hex').slice(0, n); }
function isAlreadyPlaceholder(v) {
  return /PLACEHOLDER|REDACTED|TEST_ONLY|please[_-]?change|请填写|你的(?:强|真实|Se|AP)|至少\d+位|任意值即可|process\.env|\$\{/i.test(String(v));
}
function makeTestValue(v) {
  const base = `TEST_ONLY_Aa1!${fp(v, 16)}`;
  let out = base;
  const targetLen = Math.max(base.length, String(v).length);
  let i = 0;
  while (out.length < targetLen) out += fp(`${v}:${i++}`, 16);
  return out.slice(0, Math.max(base.length, targetLen));
}
function makeDocValue(v) { return `REDACTED_HISTORICAL_LITERAL_${fp(v, 8)}`; }

const actions = { generatedAt: new Date().toISOString(), adminDefaultFiles: [], files: [], totals: { adminFiles: 0, adminReplacements: 0, docLiterals: 0, testLiterals: 0, filesChanged: 0 } };
const fileCache = new Map();
function loadFile(rel) {
  if (!fileCache.has(rel)) {
    const full = path.join(WS, rel);
    let text = fs.readFileSync(full, 'utf8');
    const eol = text.includes('\r\n') ? '\r\n' : '\n';
    fileCache.set(rel, { full, text, eol, original: text });
  }
  return fileCache.get(rel);
}

// Step 1：全当前工作树（扫描到的文件）替换旧管理员默认口令字面量
const weakFiles = new Set(report.findings.filter((f) => f.rule === 'known_weak_default_password').map((f) => f.file));
for (const rel of [...weakFiles].sort()) {
  const f = loadFile(rel);
  const count = f.text.split(LEGACY_ADMIN_DEFAULT).length - 1;
  if (count > 0) {
    f.text = f.text.split(LEGACY_ADMIN_DEFAULT).join('REDACTED_ADMIN_DEFAULT');
    actions.adminDefaultFiles.push({ file: rel, replacements: count });
    actions.totals.adminFiles++;
    actions.totals.adminReplacements += count;
  }
}

// 按文件/行号处理剩余 finding 中的引号/兜底/无引号凭据赋值
const targets = new Map();
for (const f of report.findings) {
  if (f.rule === 'known_weak_default_password') continue;
  if (MANUAL_FILES.has(f.file)) continue;
  if (f.rule === 'private_key_block' || f.rule === 'provider_token_pattern') continue;
  const isDoc = f.category === 'documentation' || /(^|\/)docs?\//.test(f.file);
  const isTest = f.category === 'test_fixture' || TEST_HINT_RE.test(f.file);
  if (!isDoc && !isTest) continue; // 运行时源码/配置仅按人工最小修复处理
  const kind = isDoc && !isTest ? 'doc' : 'test';
  if (!targets.has(f.file)) targets.set(f.file, { kind, lines: new Set() });
  targets.get(f.file).lines.add(f.line);
}

function replaceLine(line, kind) {
  let count = 0;
  const repl = (v) => {
    if (isAlreadyPlaceholder(v)) return v;
    count++;
    return kind === 'doc' ? makeDocValue(v) : makeTestValue(v);
  };
  // 5a) process.env.X || 'literal' / ?? 'literal'
  const fallbackRe = new RegExp(String.raw`((?:^|[^A-Za-z0-9_$])['"]?${KEY_PATTERN}['"]?\s*[:=][^;\n]*?(?:\|\||\?\?)\s*)(['"\x60])([^'"\x60\n]{8,})\2`, 'g');
  let out = line.replace(fallbackRe, (m, pre, q, v) => `${pre}${q}${repl(v)}${q}`);
  // 5b) quoted assignment
  const quotedRe = new RegExp(String.raw`((?:^|[^A-Za-z0-9_$])['"]?${KEY_PATTERN}['"]?\s*[:=]\s*)(['"\x60])([^'"\x60\n]{8,})\2`, 'g');
  out = out.replace(quotedRe, (m, pre, q, v) => `${pre}${q}${repl(v)}${q}`);
  // 6) bare assignment
  const bareRe = new RegExp(String.raw`((?:^|[\s{,(])['"]?${KEY_PATTERN}['"]?\s*[:=]\s*)([^\s,#'"\x60]{6,})`, 'g');
  out = out.replace(bareRe, (m, pre, v) => {
    const s = String(v).replace(/[;)]+$/, '');
    if (!/[A-Za-z0-9]/.test(s) || /^\$/.test(s)) return m;
    return `${pre}${repl(s)}`;
  });
  return { out, count };
}

for (const [rel, t] of [...targets.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
  const f = loadFile(rel);
  const lines = f.text.split(/\r?\n/);
  let fileCount = 0;
  for (const ln of [...t.lines].sort((a, b) => a - b)) {
    if (ln < 1 || ln > lines.length) continue;
    const r = replaceLine(lines[ln - 1], t.kind);
    if (r.count > 0) {
      lines[ln - 1] = r.out;
      fileCount += r.count;
      actions.files.push({ file: rel, line: ln, kind: t.kind, replacements: r.count });
      if (t.kind === 'doc') actions.totals.docLiterals += r.count;
      else actions.totals.testLiterals += r.count;
    }
  }
  if (fileCount > 0) f.text = lines.join(f.eol);
}

for (const [rel, f] of fileCache) {
  if (f.text !== f.original) {
    fs.writeFileSync(f.full, f.text, 'utf8');
    actions.totals.filesChanged++;
  }
}
fs.writeFileSync(path.resolve(args.out), JSON.stringify(actions, null, 2) + '\n', 'utf8');
console.log(JSON.stringify(actions.totals));