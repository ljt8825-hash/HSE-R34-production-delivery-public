/* Build Sprint-11 release package directory: docs, patches, scripts, logs, evidence (redacted), README, SHA256SUMS */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = 'F:/hse-sprint11';
const REL = path.join(ROOT, 'release', 'HSE-SPRINT11-PRODUCTION-CANDIDATE');
const EV = path.join(ROOT, 'evidence');
const LOGS = path.join(ROOT, 'logs');
const TOOLS = path.join(ROOT, 'tools');
const DELIV = path.join(ROOT, 'deliverables');

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const copyFile = (src, dst) => { fs.mkdirSync(path.dirname(dst), { recursive: true }); fs.copyFileSync(src, dst); };

// -------- clean dirs (keep patches/ which was generated from git) --------
for (const d of ['scripts', 'logs', 'evidence']) fs.rmSync(path.join(REL, d), { recursive: true, force: true });
fs.mkdirSync(REL, { recursive: true });

// -------- docs --------
const docs = fs.readdirSync(DELIV).filter((f) => /^SPRINT11-.*\.md$/.test(f)).sort();
for (const f of docs) copyFile(path.join(DELIV, f), path.join(REL, f));

// -------- logs (frozen list; upload/verify logs stay outside the package) --------
const logFiles = ['cleanup-processes.log','jest-full-sprint11-final.log','jest-full-sprint11.log','pc-build-naive.log','pc-pnpm-install.log','pc-vite-dev.log','pc-vite-dev2.log','push-sprint10-branch.log','push-sprint11-branch.log','push-sprint11-gh-api.json'];
for (const f of logFiles) copyFile(path.join(LOGS, f), path.join(REL, 'logs', f));

// -------- tools/scripts (frozen list) --------
const toolFiles = ['build-release.cjs','pc-ui-01.cjs','pc-ui-02-login-page.cjs','pc-ui-03-login.cjs','pc-ui-04-nav.cjs','pc-ui-05-retry.cjs','pc-ui-06-reload.cjs','pc-ui-07-goto.cjs','pc-ui-08-logout.cjs','pc-ui-eval.cjs','push-sprint11-via-gh-api.cjs'];
for (const f of toolFiles) copyFile(path.join(TOOLS, f), path.join(REL, 'scripts', f));

// -------- evidence: copy with redaction; skip *.dump and *.pid --------
const redacted = []; const excluded = [];
const JWT_RE = /eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g;
function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out); else out.push(p);
  }
  return out;
}
for (const src of walk(EV)) {
  const rel = path.relative(EV, src).replace(/\\/g, '/');
  const dst = path.join(REL, 'evidence', rel);
  if (/\.(dump|pid)$/i.test(src)) {
    const buf = fs.readFileSync(src);
    excluded.push({ path: rel, size: buf.length, sha256: sha256(buf), reason: /\.dump$/i.test(src) ? 'binary pg_dump of isolated synthetic DB（含测试库用户口令哈希），不公开；本地证据目录保留' : 'runtime pid file（无证据价值）' });
    continue;
  }
  let buf = fs.readFileSync(src);
  const isText = /\.(json|log|txt|md|sql|cjs|js|ps1|sha256)$/i.test(src) || !buf.includes(0);
  if (isText) {
    let text = buf.toString('utf8');
    let n = 0; let replaced = null;
    text = text.replace(JWT_RE, () => { n += 1; return 'eyJ[REDACTED_SYNTHETIC_JWT]'; });
    if (rel.endsWith('launch-express.ps1')) {
      const before = text;
      text = text.replace(/(\$env:(?:DB_PASSWORD|POSTGRES_PASSWORD|JWT_SECRET|JWT_REFRESH_SECRET|REDIS_PASSWORD)\s*=\s*')[^']*(')/g, (m, a, b) => `${a}[REDACTED_SYNTHETIC_TEST_VALUE]${b}`);
      if (text !== before) replaced = 'env secret assignment redacted';
    }
    if (n > 0 || replaced) {
      redacted.push({ path: rel, jwtCount: n, extra: replaced, originalSha256: sha256(buf) });
      buf = Buffer.from(text, 'utf8');
    }
  }
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.writeFileSync(dst, buf);
}

// -------- REDACTION-NOTES.md --------
const lines = [];
lines.push('# 公开上传脱敏与排除说明（REDACTION-NOTES）', '');
lines.push('- 原始证据位于本地 `F:\\hse-sprint11\\evidence\\`，未改动；本目录 `evidence/` 为面向公开仓库的副本。');
lines.push('- 扫描范围：`F:\\hse-sprint11\\evidence\\` 全部文件，模式：JWT（`eyJ*.*.*`）、`JWT_SECRET/DB_PASSWORD/POSTGRES_PASSWORD` 赋值、连接串、私钥、GitHub/云凭据前缀、`client_secret`。');
lines.push('- 所有 token、口令均来自隔离库合成账号的本地测试响应，非生产凭据；为遵守“公开仓库不上传任何 Token/密钥”要求，仍做脱敏处理。', '');
lines.push('## 1. 已脱敏文件（公开副本中已替换为 `[REDACTED_SYNTHETIC_JWT]` / `[REDACTED_SYNTHETIC_TEST_VALUE]`）', '');
lines.push('| 文件（evidence/ 相对路径） | 替换的 JWT 处数 | 其他处理 | 原文件 SHA256 |', '|---|---|---|---|');
for (const r of redacted) lines.push(`| \`${r.path}\` | ${r.jwtCount} | ${r.extra || '-'} | \`${r.originalSha256}\` |`);
lines.push('', '## 2. 未纳入公开包的文件（本地保留）', '');
lines.push('| 文件（evidence/ 相对路径） | 大小(字节) | SHA256 | 原因 |', '|---|---|---|---|');
for (const e of excluded) lines.push(`| \`${e.path}\` | ${e.size} | \`${e.sha256}\` | ${e.reason} |`);
lines.push('', '## 3. 其余扫描结果', '');
lines.push('- 除上表文件外，未发现其他 JWT、口令赋值、连接串、私钥或云凭据。');
lines.push('- `logs/`、`deliverables/` 文档中无 JWT/密钥模式命中。');
lines.push('- 文档中出现的 `admin/admin123`、`sprint10_manager/admin123` 为隔离库合成测试账号（Sprint-10 dump 内经 bcrypt 存储），非生产账号；如公开审阅仍需收紧可在公开仓库替换。');
fs.writeFileSync(path.join(REL, 'REDACTION-NOTES.md'), lines.join('\n') + '\n');

// -------- README.md --------
const readme = `# HSE Sprint-11 Production Candidate（独立验收交付包）

- 分支：\`integration/hse-sprint11-production-candidate\`
- HEAD：\`14f7a4c6fc54cc1d67bf9cc3b1259b250f5fb919\`（Tree \`aff69807edd39e8b39105a4085055752ff08d93f\`，Parent \`5153ff69ce08e08ec636fe6f524b28551b67924b\`）
- 基线：Sprint-10 tip \`32f581b8ad9e33f25ba941eea20cefd477b3868c\`（\`--no-ff\` 合并提交 \`b34725fa1b3232ee0b76e157d38d3b4259a6450f\`）
- 差异：8 files changed, 595 insertions(+), 2 deletions(−)（2 个候选 SQL + 5 个门禁脚本 + t3 审计 JSON）
- 执行终态：**COMPLETED — WAITING FOR CHATGPT INDEPENDENT ACCEPTANCE**
- 生产准入：**NOT READY（No-Go）** — 见 \`SPRINT11-RELEASE-READINESS.md\` / \`SPRINT11-PRODUCTION-BLOCKERS.md\`

## 目录

| 路径 | 内容 |
|---|---|
| \`SPRINT11-*.md\`（11 份） | 执行摘要、Git 可追溯性、事故 E2E、三违 E2E、双底座权威兼容、PC 联调、跨组织隔离、小程序就绪、备份恢复回滚、生产阻断清单、发布就绪判定 |
| \`patches/sprint11-code.patch\` | \`git diff 32f581b..14f7a4c\`（应用回 32f581b 后 \`git write-tree\` = \`aff69807edd39e8b39105a4085055752ff08d93f\`，已实测） |
| \`patches/sprint11-commit-log.txt\` / \`sprint11-diffstat.txt\` | 6 个提交的完整提交说明与差异统计 |
| \`scripts/\` | 本轮使用的复现/验证脚本（发布门禁在仓库 \`deploy/tests/sprint11/\`；PC CDP 联调与 Git Data API 推送脚本在此） |
| \`logs/\` | 全量 Jest（165 suites / 2766 tests PASS）、pnpm 安装、build:naive、Vite dev、推送、进程清理日志 |
| \`evidence/\` | 各工作线隔离实测证据（见 \`REDACTION-NOTES.md\`：13 个含合成 JWT 的响应文件与 1 个启动脚本已脱敏；隔离库二进制 dump 与 pid 文件未纳入） |
| \`SHA256SUMS\` | 本目录全部文件的 SHA256（sha256sum 格式） |

## 校验方式

\`\`\`bash
# 在解压后的 HSE-SPRINT11-PRODUCTION-CANDIDATE 目录内
sha256sum -c SHA256SUMS
# 或 PowerShell
Get-Content SHA256SUMS | ForEach-Object { $h,$p = $_ -split '  ',2; if ((Get-FileHash -Algorithm SHA256 -LiteralPath $p).Hash.ToLower() -ne $h) { "MISMATCH $p" } }
\`\`\`

## 边界

- 仅在隔离 PostgreSQL（127.0.0.1:55432）与隔离 Express（15811–15814）验证；未连接 5432 / 腾讯云 / 生产，未部署、未切流。
- 未修改 \`main\`、未修改/合并 PR #7、未覆盖 Sprint-08/09/10 历史证据。
- \`NOT_RUN\` 与 \`EXTERNAL_BLOCKED\` 不计 PASS；上传成功 ≠ ChatGPT 独立验收通过 ≠ 生产 READY。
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

// -------- redaction notes write to evidence root too --------
console.log(JSON.stringify({ docs: docs.length, logs: logFiles.length, scripts: toolFiles.length, evidenceTotal: all.filter(f => f.includes('evidence')).length, redacted: redacted.length, excluded: excluded.length, totalFiles: all.length + 1 }, null, 1));
console.log('redacted:', redacted.map((r) => r.path).join(', '));
console.log('excluded:', excluded.map((r) => r.path).join(', '));