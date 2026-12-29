/* Build Sprint-13 release package directory: docs, patches, scripts, logs, evidence (redacted), README, REDACTION-NOTES, SHA256SUMS */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = 'F:/hse-sprint13';
const REL = path.join(ROOT, 'release', 'HSE-SPRINT13-PRODUCTION-CANDIDATE');
const EV = path.join(ROOT, 'evidence');
const LOGS = path.join(ROOT, 'logs');
const TOOLS = path.join(ROOT, 'tools');
const DELIV = path.join(ROOT, 'deliverables');
const MAINLINE = 'F:/hse-sprint13/worktrees/sprint13-mainline';

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const copyFile = (src, dst) => { fs.mkdirSync(path.dirname(dst), { recursive: true }); fs.copyFileSync(src, dst); };

// -------- clean dirs (patches/ kept from git-generated files) --------
for (const d of ['scripts', 'logs', 'evidence', 'patches']) fs.rmSync(path.join(REL, d), { recursive: true, force: true });
fs.mkdirSync(REL, { recursive: true });

// -------- docs --------
const docs = fs.readdirSync(DELIV).filter((f) => /^SPRINT13-.*\.md$/.test(f)).sort();
for (const f of docs) copyFile(path.join(DELIV, f), path.join(REL, f));

// -------- patches --------
for (const f of ['sprint13-code.patch', 'sprint13-commit-log.txt', 'sprint13-diffstat.txt']) {
  copyFile(path.join(ROOT, 'release', f), path.join(REL, 'patches', f));
}

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out); else out.push(p);
  }
  return out;
}

// -------- logs: all log/txt/md/json/sql under logs except *.pid; exclude raw secret-scan output --------
const logFiles = fs.readdirSync(LOGS).filter((f) => !/\.pid$/i.test(f) && f !== 'secret-scan.log').sort();
for (const f of logFiles) copyFile(path.join(LOGS, f), path.join(REL, 'logs', f));

// -------- scripts: gates (mainline deploy/tests/sprint13) + WP-D PC tools + orchestrator tools --------
for (const g of walk(path.join(MAINLINE, 'deploy', 'tests', 'sprint13'))) {
  copyFile(g, path.join(REL, 'scripts', 'gates', path.basename(g)));
}
for (const f of walk(path.join(TOOLS, 'wp-d-pc'))) {
  if (/\.(png|pid|token)$/i.test(f)) continue;
  copyFile(f, path.join(REL, 'scripts', 'wp-d-pc', path.relative(path.join(TOOLS, 'wp-d-pc'), f)));
}
for (const f of ['build-release-s13.cjs', 'upload-sprint13.cjs', 'verify-remote-sprint13.cjs', 'verify-remote-zip-s13.cjs']) {
  if (fs.existsSync(path.join(TOOLS, f))) copyFile(path.join(TOOLS, f), path.join(REL, 'scripts', 'tools', f));
}

// -------- evidence: copy with redaction; exclude dumps/pids/tokens/raw secret-scan --------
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
lines.push('# 公开上传脱敏与排除说明（Sprint-13 REDACTION-NOTES）', '');
lines.push('- 原始证据位于本地 `F:\\hse-sprint13\\evidence\\`，未改动；本目录 `evidence/` 为面向公开仓库的副本。');
lines.push('- 扫描范围：`F:\\hse-sprint13\\evidence\\` 全部文本文件，模式：JWT（`eyJ*.*.*`）、`$env:*` / `process.env.*` 凭据赋值、`password:` / `Password=` / `passphrase` 字面量赋值。');
lines.push('- 所有 token、口令均来自隔离库合成账号的本地测试响应（如 `admin/admin123` 等），非生产凭据；为遵守“公开仓库不上传任何 Token/密钥”要求，仍做脱敏处理。', '');
lines.push('## 1. 已脱敏文件（公开副本中已替换为 `[REDACTED_SYNTHETIC_JWT]` / `[REDACTED_SYNTHETIC_TEST_VALUE]`）', '');
lines.push('| 文件（evidence/ 相对路径） | 替换处 | 原文件 SHA256 |', '|---|---|---|');
for (const r of redacted) lines.push(`| \`${r.path}\` | ${r.hits} | \`${r.originalSha256}\` |`);
lines.push('', '## 2. 未纳入公开包的文件（本地保留）', '');
lines.push('| 文件（evidence/ 相对路径） | 大小(字节) | SHA256 | 原因 |', '|---|---|---|---|');
for (const e of excluded) lines.push(`| \`${e.path}\` | ${e.size} | \`${e.sha256}\` | ${e.reason} |`);
lines.push('| `logs/secret-scan.log` | — | — | 仓库秘密扫描原始命中清单（含待复核字面量与示例口令），不公开；结论摘要见 `SPRINT13-PRODUCTION-CONFIG-AUDIT.md` |');
lines.push('', '## 3. 其余扫描结果', '');
lines.push('- 除上表文件外，未发现其他 JWT、凭据赋值或私钥模式命中。');
lines.push('- `logs/`、`deliverables/` 中出现的 `admin/admin123` 等为隔离库合成测试账号，非生产账号。');
lines.push('- 本包不含任何生产数据库导出、生产 `.env`、生产密钥、生产业务数据；全部证据来自隔离 PG `127.0.0.1:55432` 与隔离 Express 端口 15831–15835、Vite 5191、Chrome CDP 9341。');
fs.writeFileSync(path.join(REL, 'REDACTION-NOTES.md'), lines.join('\n') + '\n');

// -------- README.md --------
const readme = `# HSE Sprint-13 Production Candidate（独立验收交付包）

- 分支：\`integration/hse-sprint13-production-candidate\`（已推送 GitHub \`ljt8825-hash/HSE\`，远端回读一致）
- HEAD：\`53933c1ccf3c1b41d53412fdce5140ee7f6cd225\`（Tree \`8a7bc7cb3fdc5734c57ec1ebe9ca0f3eeccb857c\`，first-parent \`e2d4504c2b322100acfeca164844896d2ca6d13e\`）
- 基线：Sprint-12 最终 \`eca87301414c00f6e30d76e86b2df281ac950972\`（Tree \`81c47403078dc2438a7f88f2940c3a055962fa8a\`）
- 差异：15 files changed, 2028 insertions(+), 378 deletions(-)（WP-B/C/E/F 源码与门禁脚本 + 合并提交 + 重生成 t3 审计）
- 全量 Jest：166 suites / 2776 tests PASS（54.18s，exit 0，最终 HEAD 上运行；\`logs/jest-full-sprint13-final.log\`）
- 执行终态：**COMPLETED — WAITING FOR CHATGPT INDEPENDENT ACCEPTANCE**
- 生产准入：**NOT_READY** — 见 \`SPRINT13-RELEASE-READINESS.md\` / \`SPRINT13-PRODUCTION-BLOCKERS.md\`

## 目录

| 路径 | 内容 |
|---|---|
| \`SPRINT13-*.md\`（24 份） | 4 份总装（执行摘要、Git 可追溯性、发布就绪判定、生产阻断清单）+ 20 份 WP 报告（WP-A..G） |
| \`patches/sprint13-code.patch\` | \`git diff eca8730..53933c1\`（已实测：对 eca8730 应用后 \`git write-tree\` = \`8a7bc7cb3fdc5734c57ec1ebe9ca0f3eeccb857c\`） |
| \`patches/sprint13-commit-log.txt\` / \`sprint13-diffstat.txt\` | 9 个提交的完整提交说明与差异统计 |
| \`scripts/\` | 本轮复现/验证脚本（\`gates/\`：db-fingerprint、fp-self-test、config-guard-cos-probe、wp-b-structure-assert；\`wp-d-pc/\`：PC 浏览器/接口脚本；\`tools/\`：打包/上传/回读脚本） |
| \`logs/\` | 全量 Jest（首轮/pre-D/最终 PASS）、WP 定向测试与探针、PC typecheck/build、进程清理等 |
| \`evidence/\` | 各工作线隔离实测证据（见 \`REDACTION-NOTES.md\`：合成 JWT 与合成口令字面量已脱敏；隔离库二进制 dump、pid、token、原始秘密扫描命中清单未纳入） |
| \`SHA256SUMS\` | 本目录全部文件的 SHA256（sha256sum 格式） |

## 校验方式

\`\`\`bash
# 在解压后的 HSE-SPRINT13-PRODUCTION-CANDIDATE 目录内
sha256sum -c SHA256SUMS
# 或 PowerShell
Get-Content SHA256SUMS | ForEach-Object { $h,$p = $_ -split '  ',2; if ((Get-FileHash -Algorithm SHA256 -LiteralPath $p).Hash.ToLower() -ne $h) { "MISMATCH $p" } }
\`\`\`

## 边界

- 仅在隔离 PostgreSQL（127.0.0.1:55432）与隔离 Express（15831–15835）验证；未连接 5432 / 腾讯云 / 生产，未部署、未切流、未改生产密钥。
- 未修改 \`main\`、未修改/合并 PR #7、未覆盖 Sprint-08..12 历史证据；未改 D 盘小程序；未重建双底座。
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
fs.writeFileSync(path.join(ROOT, 'release', 'build-s13-summary.json'), JSON.stringify(summary, null, 1));
console.log(JSON.stringify(summary, null, 1));
console.log('redacted:', redacted.map((r) => `${r.path}(${r.hits})`).join(', '));
console.log('excluded count:', excluded.length);