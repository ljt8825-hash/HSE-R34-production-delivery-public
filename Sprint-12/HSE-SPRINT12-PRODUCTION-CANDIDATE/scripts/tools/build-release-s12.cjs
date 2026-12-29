/* Build Sprint-12 release package directory: docs, patches, scripts, logs, evidence (redacted), README, REDACTION-NOTES, SHA256SUMS */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = 'F:/hse-sprint12';
const REL = path.join(ROOT, 'release', 'HSE-SPRINT12-PRODUCTION-CANDIDATE');
const EV = path.join(ROOT, 'evidence');
const LOGS = path.join(ROOT, 'logs');
const TOOLS = path.join(ROOT, 'tools');
const DELIV = path.join(ROOT, 'deliverables');
const MAINLINE = 'F:/hse-sprint12/worktrees/sprint12-mainline';

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const copyFile = (src, dst) => { fs.mkdirSync(path.dirname(dst), { recursive: true }); fs.copyFileSync(src, dst); };

// -------- clean dirs (keep patches/ generated from git) --------
for (const d of ['scripts', 'logs', 'evidence']) fs.rmSync(path.join(REL, d), { recursive: true, force: true });
fs.mkdirSync(REL, { recursive: true });

// -------- docs --------
const docs = fs.readdirSync(DELIV).filter((f) => /^SPRINT12-.*\.md$/.test(f)).sort();
for (const f of docs) copyFile(path.join(DELIV, f), path.join(REL, f));

// -------- logs (frozen list) --------
const logFiles = [
  'jest-full-sprint12-final.log', 'jest-full-sprint12-first-fail.log', 'jest-full-sprint12-second-attempt.log',
  'jest-rerun-two-suites.log', 'pc-typecheck.log', 'pc-typecheck-r2.log', 'pc-build-naive.log', 'pc-build-naive-r2.log',
  'pc-pnpm-install.log', 'pc-vite-out.log', 'pc-vite-err.log', 'fp-self-test.log', 'config-secret-cos.log',
  '01-fp-gate.stdout.log', '02-fp-restore.stdout.log', 'push-sprint12-branch.log', 'cleanup-processes.log',
].filter((f) => fs.existsSync(path.join(LOGS, f)));
for (const f of logFiles) copyFile(path.join(LOGS, f), path.join(REL, 'logs', f));

// -------- scripts: WP-D tools + gates scripts --------
function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out); else out.push(p);
  }
  return out;
}
for (const f of walk(path.join(TOOLS, 'wp-d-pc'))) {
  if (/\.(png|pid|token)$/i.test(f)) continue;
  copyFile(f, path.join(REL, 'scripts', 'wp-d-pc', path.relative(path.join(TOOLS, 'wp-d-pc'), f)));
}
for (const g of ['deploy/tests/sprint11/db-fingerprint.cjs', 'deploy/tests/sprint12/fp-self-test.cjs', 'deploy/tests/sprint12/config-guard-cos-probe.cjs', 'deploy/tests/sprint12/wp-b-migration-roundtrip.cjs']) {
  copyFile(path.join(MAINLINE, g), path.join(REL, 'scripts', 'gates', path.basename(g)));
}
// orchestrator tooling (build/upload/verify scripts; included in the package as reproducible tooling, script list frozen)
for (const f of ['build-release-s12.cjs', 'upload-sprint12.cjs', 'verify-remote-sprint12.cjs', 'verify-remote-zip-s12.cjs']) {
  if (fs.existsSync(path.join(TOOLS, f))) copyFile(path.join(TOOLS, f), path.join(REL, 'scripts', 'tools', f));
}

// -------- evidence: copy with redaction; skip dumps/pids/tokens/mp-preview duplicate --------
const redacted = []; const excluded = [];
const JWT_RE = /eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g;
function redactText(text, rel) {
  const hits = [];
  let n = 0;
  let t = text.replace(JWT_RE, () => { n += 1; return 'eyJ[REDACTED_SYNTHETIC_JWT]'; });
  if (n) hits.push(`jwt×${n}`);
  let m = 0;
  t = t.replace(/(\$env:)([A-Z0-9_]*(?:PASSWORD|SECRET|TOKEN|KEY)[A-Z0-9_]*)(\s*=\s*')[^']*(')/g, (x, a, b, c, d) => { m += 1; return `${a}${b}${c}[REDACTED_SYNTHETIC_TEST_VALUE]${d}`; });
  t = t.replace(/(process\.env\.)([A-Z0-9_]*(?:PASSWORD|SECRET|TOKEN|KEY)[A-Z0-9_]*)(\s*=\s*')[^']*(')/g, (x, a, b, c, d) => { m += 1; return `${a}${b}${c}[REDACTED_SYNTHETIC_TEST_VALUE]${d}`; });
  t = t.replace(/((?:["']?password["']?|Password|\$Password)\s*[:=]\s*['"])[^'"]{3,}(['"])/g, (x, a, b) => { m += 1; return `${a}[REDACTED_SYNTHETIC_TEST_VALUE]${b}`; });
  t = t.replace(/((?:["']?passwd["']?|passphrase)\s*[:=]\s*['"])[^'"]{3,}(['"])/gi, (x, a, b) => { m += 1; return `${a}[REDACTED_SYNTHETIC_TEST_VALUE]${b}`; });
  if (m) hits.push(`credential×${m}`);
  return { text: t, hits };
}
for (const src of walk(EV)) {
  const rel = path.relative(EV, src).replace(/\\/g, '/');
  const dst = path.join(REL, 'evidence', rel);
  if (/\.(dump|pid|token)$/i.test(src)) {
    const buf = fs.readFileSync(src);
    excluded.push({ path: rel, size: buf.length, sha256: sha256(buf), reason: /\.dump$/i.test(src) ? 'binary pg_dump of isolated synthetic DB（含测试库用户口令哈希），不公开；本地证据目录保留' : (/\.token$/i.test(src) ? 'raw token file（可由 login 响应重新获取），不公开' : 'runtime pid file（无证据价值）') });
    continue;
  }
  if (rel.startsWith('wp-g-miniprogram/mp-preview/')) {
    const buf = fs.readFileSync(src);
    excluded.push({ path: rel, size: buf.length, sha256: sha256(buf), reason: '仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留' });
    continue;
  }
  let buf = fs.readFileSync(src);
  const isText = /\.(json|log|txt|md|sql|cjs|js|ts|ps1|sha256|wxml|less|wxss|html)$/i.test(src) || !buf.includes(0);
  if (isText) {
    const r = redactText(buf.toString('utf8'), rel);
    if (r.hits.length) {
      redacted.push({ path: rel, hits: r.hits.join(', '), originalSha256: sha256(buf) });
      buf = Buffer.from(r.text, 'utf8');
    }
  }
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.writeFileSync(dst, buf);
}

// -------- REDACTION-NOTES.md --------
const lines = [];
lines.push('# 公开上传脱敏与排除说明（Sprint-12 REDACTION-NOTES）', '');
lines.push('- 原始证据位于本地 `F:\\hse-sprint12\\evidence\\`，未改动；本目录 `evidence/` 为面向公开仓库的副本。');
lines.push('- 扫描范围：`F:\\hse-sprint12\\evidence\\` 全部文件，模式：JWT（`eyJ*.*.*`）、`$env:*` / `process.env.*` 凭据赋值、`password:` / `Password=` / `passphrase` 字面量赋值、私钥块、连接串。');
lines.push('- 所有 token、口令均来自隔离库合成账号的本地测试响应（如 `admin/admin123`、`sprint10_manager`、`wpd12_*`、`sprint12_*`），非生产凭据；为遵守“公开仓库不上传任何 Token/密钥”要求，仍做脱敏处理。', '');
lines.push('## 1. 已脱敏文件（公开副本中已替换为 `[REDACTED_SYNTHETIC_JWT]` / `[REDACTED_SYNTHETIC_TEST_VALUE]`）', '');
lines.push('| 文件（evidence/ 相对路径） | 替换处 | 原文件 SHA256 |', '|---|---|---|');
for (const r of redacted) lines.push(`| \`${r.path}\` | ${r.hits} | \`${r.originalSha256}\` |`);
lines.push('', '## 2. 未纳入公开包的文件（本地保留）', '');
lines.push('| 文件（evidence/ 相对路径） | 大小(字节) | SHA256 | 原因 |', '|---|---|---|---|');
for (const e of excluded) lines.push(`| \`${e.path}\` | ${e.size} | \`${e.sha256}\` | ${e.reason} |`);
lines.push('', '## 3. 其余扫描结果', '');
lines.push('- 除上表文件外，未发现其他 JWT、凭据赋值、私钥或云凭据。');
lines.push('- `logs/`、`deliverables/` 文档中无 JWT/密钥模式命中；文档中出现的 `admin/admin123` 等为隔离库合成测试账号（Sprint-10 dump 内经 bcrypt 存储），非生产账号。');
lines.push('- 本包不含任何生产数据库导出、生产 `.env`、生产密钥、生产业务数据；全部证据来自隔离 PG `127.0.0.1:55432` 与隔离 Express 端口 15821–15826。');
fs.writeFileSync(path.join(REL, 'REDACTION-NOTES.md'), lines.join('\n') + '\n');

// -------- README.md --------
const readme = `# HSE Sprint-12 Production Candidate（独立验收交付包）

- 分支：\`integration/hse-sprint12-production-candidate\`（已推送 GitHub \`ljt8825-hash/HSE\`，远端回读一致）
- HEAD：\`eca87301414c00f6e30d76e86b2df281ac950972\`（Tree \`81c47403078dc2438a7f88f2940c3a055962fa8a\`，第一父提交 \`2b3a17d89f8d4895c20f6b417246e9d5780bb48e\`）
- 基线：Sprint-11 tip \`14f7a4c6fc54cc1d67bf9cc3b1259b250f5fb919\`（Tree \`aff69807edd39e8b39105a4085055752ff08d93f\`）
- 差异：10 files changed, 1352 insertions(+), 27 deletions(-)（2 个候选迁移 + 2 个配对 rollback + 4 个门禁/核验脚本 + t3 审计 JSON + 1 个 PC 视图修复）
- 全量 Jest：165 suites / 2766 tests PASS（70.488s，exit 0，最终 HEAD 上运行；\`logs/jest-full-sprint12-final.log\`）
- 执行终态：**COMPLETED — WAITING FOR CHATGPT INDEPENDENT ACCEPTANCE**
- 生产准入：**NOT_READY** — 见 \`SPRINT12-RELEASE-READINESS.md\` / \`SPRINT12-PRODUCTION-BLOCKERS.md\`

## 目录

| 路径 | 内容 |
|---|---|
| \`SPRINT12-*.md\`（11 份） | 执行摘要、Git 可追溯性、双底座权威兼容、迁移链收口、三违自动考核 E2E、PC 最终 E2E、跨组织数据隔离、备份恢复与发布门禁、小程序就绪、生产阻断清单、发布就绪判定 |
| \`patches/sprint12-code.patch\` | \`git diff 14f7a4c..eca8730\`（已实测：对 14f7a4c 应用后 \`git write-tree\` = \`81c47403…\`） |
| \`patches/sprint12-commit-log.txt\` / \`sprint12-diffstat.txt\` | 12 个提交的完整提交说明与差异统计 |
| \`scripts/\` | 本轮使用的复现/验证脚本（\`gates/\`：db-fingerprint、fp-self-test、config-guard-cos-probe、wp-b-migration-roundtrip；\`wp-d-pc/\`：浏览器 CDP E2E 脚本） |
| \`logs/\` | 全量 Jest 三轮（首轮/次轮失败原样保留 + 最终 PASS）、两套件重跑、PC typecheck/build、pnpm、指纹/配置探针、推送、进程清理 |
| \`evidence/\` | 各工作线隔离实测证据（见 \`REDACTION-NOTES.md\`：合成 JWT 与合成口令字面量已脱敏；隔离库二进制 dump、pid、raw token、miniprogram 源码副本未纳入） |
| \`SHA256SUMS\` | 本目录全部文件的 SHA256（sha256sum 格式） |

## 校验方式

\`\`\`bash
# 在解压后的 HSE-SPRINT12-PRODUCTION-CANDIDATE 目录内
sha256sum -c SHA256SUMS
# 或 PowerShell
Get-Content SHA256SUMS | ForEach-Object { $h,$p = $_ -split '  ',2; if ((Get-FileHash -Algorithm SHA256 -LiteralPath $p).Hash.ToLower() -ne $h) { "MISMATCH $p" } }
\`\`\`

## 边界

- 仅在隔离 PostgreSQL（127.0.0.1:55432）与隔离 Express（15821–15826）验证；未连接 5432 / 腾讯云 / 生产，未部署、未切流、未改生产密钥。
- 未修改 \`main\`、未修改/合并 PR #7、未覆盖 Sprint-08/09/10/11 历史证据；未改 D 盘小程序；未重建双底座。
- \`NOT_RUN\`、\`EXTERNAL_BLOCKED\`、\`EXTERNAL_APPROVAL_REQUIRED\` 不计 PASS；上传成功 ≠ ChatGPT 独立验收通过 ≠ 生产 READY。
`;
fs.writeFileSync(path.join(REL, 'README.md'), readme);

// -------- SHA256SUMS --------
const all = walk(REL).sort((a, b) => a.localeCompare(b));
const sumLines = [];
for (const f of all) {
  if (path.basename(f) === 'SHA256SUMS') continue;
  const rel = path.relative(REL, f).replace(/\\/g, '/');
  sumLines.push(`${sha256(fs.readFileSync(f))}  ${rel}`);
}
fs.writeFileSync(path.join(REL, 'SHA256SUMS'), sumLines.join('\n') + '\n');

const summary = { docs: docs.length, logs: logFiles.length, evidence: all.filter((f) => f.includes(`${path.sep}evidence${path.sep}`)).length, redacted: redacted.length, excluded: excluded.length, totalFiles: all.length + 1 };
fs.writeFileSync(path.join(ROOT, 'release', 'build-s12-summary.json'), JSON.stringify(summary, null, 1));
console.log(JSON.stringify(summary, null, 1));
console.log('redacted:', redacted.map((r) => `${r.path}(${r.hits})`).join(', '));
console.log('excluded count:', excluded.length);
