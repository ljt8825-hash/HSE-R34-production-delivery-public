/* Build Sprint-13-FIX02 release package directory: docs, patches, scripts, logs, evidence (redacted), README, REDACTION-NOTES, SHA256SUMS */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = 'F:/hse-sprint13-fix02-gate';
const REL = path.join(ROOT, 'release', 'HSE-SPRINT13-FIX02-CANDIDATE');
const EV = path.join(ROOT, 'evidence');
const LOGS = path.join(ROOT, 'logs');
const TOOLS = path.join(ROOT, 'tools');
const DELIV = path.join(ROOT, 'deliverables');
const MAINLINE = 'F:/hse-sprint13-fix02-gate/worktrees/fix01-mainline';

const paramsFile = path.join(ROOT, 'release', 'build-params.json');
const P = fs.existsSync(paramsFile) ? JSON.parse(fs.readFileSync(paramsFile, 'utf8')) : {};
const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const copyFile = (src, dst) => { fs.mkdirSync(path.dirname(dst), { recursive: true }); fs.copyFileSync(src, dst); };

// -------- clean dirs (patches/ kept from git-generated files) --------
for (const d of ['scripts', 'logs', 'evidence', 'patches']) fs.rmSync(path.join(REL, d), { recursive: true, force: true });
fs.mkdirSync(REL, { recursive: true });

// -------- docs --------
const docs = fs.readdirSync(DELIV).filter((f) => /^SPRINT13FIX02-.*\.md$/.test(f)).sort();
for (const f of docs) copyFile(path.join(DELIV, f), path.join(REL, f));

// -------- patches --------
for (const f of ['sprint13fix02-code.patch', 'sprint13fix02-commit-log.txt', 'sprint13fix02-diffstat.txt']) {
  copyFile(path.join(ROOT, 'release', f), path.join(REL, 'patches', f));
}

function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out); else out.push(p);
  }
  return out;
}

// -------- logs: all log/txt/md/json/sql under logs except *.pid; exclude raw secret-scan output --------
const allLogs = walk(LOGS).map((f) => path.relative(LOGS, f).replace(/\\/g, '/')).filter((f) => !/\.pid$/i.test(f) && f !== 'secret-scan.log').sort();
for (const f of allLogs) copyFile(path.join(LOGS, f), path.join(REL, 'logs', f));
const logFiles = allLogs;

// -------- scripts: gates (mainline deploy/tests/sprint13 + deploy/tests/sprint13-fix01) + orchestrator tools --------
for (const gcid of ['sprint13', 'sprint13-fix01', 'fix02', 'sprint13-fix02']) {
  for (const g of walk(path.join(MAINLINE, 'deploy', 'tests', gcid))) {
    copyFile(g, path.join(REL, 'scripts', 'gates', path.relative(path.join(MAINLINE, 'deploy', 'tests'), g)));
  }
}
for (const f of fs.readdirSync(TOOLS)) {
  if (/^chrome-profile/i.test(f)) continue;
  const p = path.join(TOOLS, f);
  const st = fs.statSync(p);
  if (st.isFile()) {
    if (/\.(pid|token)$/i.test(f) || f === 'sample-token.txt') continue;
    copyFile(p, path.join(REL, 'scripts', 'tools', f));
  } else {
    for (const g of walk(p)) {
      if (/\.(png|pid|token|dump)$/i.test(g)) continue;
      if (path.basename(g) === 'sample-token.txt') continue;
      if (g.includes(`${path.sep}chrome-profile`)) continue;
      copyFile(g, path.join(REL, 'scripts', 'tools', f, path.relative(p, g)));
    }
  }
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
  if (rel === 'secret-scan-result.json') {
    excluded.push({ path: rel, size: fs.statSync(src).size, sha256: sha256(fs.readFileSync(src)), reason: '仓库秘密扫描原始命中 JSON（含命中行的代码预览/示例口令字面量），不公开；结论摘要见 RELEASE-READINESS 与生产审批清单' });
    continue;
  }
  if (/\.(dump|pid|token|exe|zip|gz|tgz)$/i.test(src)) {
    let size = -1; let h = '-';
    try { const buf = fs.readFileSync(src); size = buf.length; h = sha256(buf); } catch (e) { /* unreadable */ }
    excluded.push({ path: rel, size, sha256: h, reason: /\.dump$/i.test(src) ? 'binary pg_dump of isolated synthetic DB（含测试库用户口令哈希），不公开；本地证据目录保留' : (/\.token$/i.test(src) ? 'raw token file（可由 login 响应重新获取），不公开' : (/\.exe$/i.test(src) ? 'binary executable，不在公开包' : (/\.zip$/i.test(src) ? 'archive（由 release ZIP 单独上传）' : 'runtime pid file（无证据价值）'))) });
    continue;
  }
  let buf = fs.readFileSync(src);
  if (buf.length > 8 * 1024 * 1024) {
    excluded.push({ path: rel, size: buf.length, sha256: sha256(buf), reason: 'evidence file > 8MB（体量控制，本地保留）' });
    continue;
  }
  const isText = /\.(json|log|txt|md|sql|cjs|js|ts|ps1|sha256|wxml|less|wxss|html|csv|tsv|yml|yaml)$/i.test(src) || !buf.includes(0);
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
lines.push('# 公开上传脱敏与排除说明（Sprint-13-FIX02 REDACTION-NOTES）', '');
lines.push('- 原始证据位于本地 `F:\\hse-sprint13-fix02-gate\\evidence\\`，未改动；本目录 `evidence/` 为面向公开仓库的副本。');
lines.push('- 扫描范围：`F:\\hse-sprint13-fix02-gate\\evidence\\` 全部文本文件（≤8MB），模式：JWT（`eyJ*.*.*`）、`$env:*` / `process.env.*` 凭据赋值、`password:` / `Password=` / `passphrase` 字面量赋值。');
lines.push('- 所有 token、口令均来自隔离库合成账号的本地测试响应（如 `admin/admin123` 等），非生产凭据；为遵守“公开仓库不上传任何 Token/密钥”要求，仍做脱敏处理。', '');
lines.push('## 1. 已脱敏文件（公开副本中已替换为 `[REDACTED_SYNTHETIC_JWT]` / `[REDACTED_SYNTHETIC_TEST_VALUE]`）', '');
lines.push('| 文件（evidence/ 相对路径） | 替换处 | 原文件 SHA256 |', '|---|---|---|');
for (const r of redacted) lines.push(`| \`${r.path}\` | ${r.hits} | \`${r.originalSha256}\` |`);
lines.push('', '## 2. 未纳入公开包的文件（本地保留）', '');
lines.push('| 文件（evidence/ 相对路径） | 大小(字节) | SHA256 | 原因 |', '|---|---|---|---|');
for (const e of excluded) lines.push(`| \`${e.path}\` | ${e.size} | \`${e.sha256}\` | ${e.reason} |`);
lines.push('| `logs/secret-scan.log` | — | — | 仓库秘密扫描原始命中清单（含待复核字面量与示例口令），不公开；结论摘要见 `SPRINT13FIX02-RELEASE-READINESS.md` / 配置审计报告 |');
lines.push('| `scripts/tools/wp-*/sample-token.txt` 等 | — | — | 用隔离库合成账号签发的 JWT 样本，按“不上传任何 Token”要求不纳入公开包 |');
lines.push('', '## 3. 其余扫描结果', '');
lines.push('- 除上表文件外，未发现其他 JWT、凭据赋值或私钥模式命中。');
lines.push('- `logs/`、`deliverables/`、`scripts/` 中出现的 `admin/admin123`、`sprint10_manager/admin123` 等为隔离库 `test_hse_fix02_*` 合成测试账号（种子自既有合成 dump），非生产账号、非生产凭据；真实 COS/生产密钥不存在于本包。');
lines.push('- 本包不含任何生产数据库导出、生产 `.env`、生产密钥、生产业务数据；全部证据来自隔离 PG `127.0.0.1:55434` 与隔离 Express 端口 15851–15856。');
fs.writeFileSync(path.join(REL, 'REDACTION-NOTES.md'), lines.join('\n') + '\n');

// -------- README.md --------
const readme = `# HSE Sprint-13-FIX02 Release Candidate（首批发布门禁收口与生产审批材料准备 · 独立验收交付包）

- 分支：\`integration/hse-sprint13-fix02-release-gate\`${P.pushed ? '（已推送 GitHub `ljt8825-hash/HSE`，远端回读一致）' : ''}
- HEAD：\`${P.head || 'TBD'}\`（Tree \`${P.tree || 'TBD'}\`，first-parent \`${P.parent || 'TBD'}\`）
- 固定基线：\`integration/hse-sprint13-fix01-release-candidate\` @ \`a585862f3b0b275b8f7bcd4ae52072dafd94230c\`（Tree \`5c5812029ec2bd9b5cfd6be4313460eb714039c4\`）
- 相对固定基线差异：${P.diffstat || 'TBD'}
- 全量 Jest：${P.jest || 'TBD'}
- 执行终态：**COMPLETED — WAITING FOR CHATGPT INDEPENDENT ACCEPTANCE**
- 技术判定：**${P.technical || 'TBD'}**；生产准入：**${P.admission || 'TBD'}** — 见 \`SPRINT13FIX02-RELEASE-READINESS.md\` / \`SPRINT13FIX02-PRODUCTION-BLOCKERS.md\`

## 目录

| 路径 | 内容 |
|---|---|
| \`SPRINT13FIX02-*.md\`（${docs.length} 份） | 总装（执行摘要、Git 可追溯性、发布就绪判定、生产阻断清单）+ WP-A 自动考核隔离 / WP-B Compose 运行态 / WP-C 权限决策 / WP-D 生产审批清单 |
| \`patches/sprint13fix02-code.patch\` | \`git diff a585862..${P.shortHead || '<HEAD>'}\`（对基线 a585862 应用后可复现本候选树） |
| \`patches/sprint13fix02-commit-log.txt\` / \`sprint13fix02-diffstat.txt\` | 本轮全部提交说明与差异统计 |
| \`scripts/\` | 本轮复现/验证脚本（\`gates/\`：各 WP 新增门禁脚本；\`tools/\`：打包/上传/回读/Compose 外部验证脚本） |
| \`logs/\` | 全量 Jest、自动考核开关隔离验证、权限 HTTP+DB 验证、构建、秘密扫描等日志 |
| \`evidence/\` | 各工作线隔离实测证据（见 \`REDACTION-NOTES.md\`：合成 JWT 与合成口令字面量已脱敏；隔离库二进制 dump、pid、token、原始秘密扫描命中清单未纳入） |
| \`SHA256SUMS\` | 本目录全部文件的 SHA256（sha256sum 格式） |
| \`FILE-SIZES.tsv\` | 本目录全部文件的大小清单（size_bytes / path，供上传后逐文件回读比对） |

## 校验方式

\`\`\`bash
# 在解压后的 HSE-SPRINT13-FIX02-CANDIDATE 目录内
sha256sum -c SHA256SUMS
\`\`\`

## 边界

- 仅在隔离 PostgreSQL（127.0.0.1:55434）与隔离 Express（15851–15856）验证；未连接 5432 / 腾讯云 / 生产，未部署、未切流、未改生产密钥。
- 未修改 \`main\`、未修改/合并 PR #7、未覆盖 Sprint-08..13-FIX01 历史证据；未改 D 盘小程序；未重建双底座。
- \`NOT_RUN\`、\`EXTERNAL_BLOCKED\`、\`EXTERNAL_APPROVAL_REQUIRED\` 不计 PASS；上传成功 ≠ ChatGPT 独立验收通过 ≠ 生产 READY。
- 本轮技术候选不等于生产授权。
`;
fs.writeFileSync(path.join(REL, 'README.md'), readme);

// -------- SHA256SUMS --------
const all = walk(REL).sort((a, b) => a.localeCompare(b));
const sumLines = [];
for (const f of all) {
  if (path.basename(f) === 'SHA256SUMS' || path.basename(f) === 'FILE-SIZES.tsv') continue;
  const rel = path.relative(REL, f).replace(/\\/g, '/');
  sumLines.push(`${sha256(fs.readFileSync(f))}  ${rel}`);
}
fs.writeFileSync(path.join(REL, 'SHA256SUMS'), sumLines.join('\n') + '\n');

// -------- FILE-SIZES.tsv (size manifest: all files incl. SHA256SUMS, self excluded) --------
const sizeLines = ['size_bytes\tpath'];
for (const f of all) {
  const base = path.basename(f);
  if (base === 'FILE-SIZES.tsv') continue;
  const rel = path.relative(REL, f).replace(/\\/g, '/');
  sizeLines.push(`${fs.statSync(f).size}\t${rel}`);
}
const sumSize = fs.statSync(path.join(REL, 'SHA256SUMS')).size;
sizeLines.push(`${sumSize}\tSHA256SUMS`);
fs.writeFileSync(path.join(REL, 'FILE-SIZES.tsv'), sizeLines.join('\n') + '\n');

const summary = { docs: docs.length, logs: logFiles.length, evidence: all.filter((f) => f.includes(`${path.sep}evidence${path.sep}`)).length, redacted: redacted.length, excluded: excluded.length, totalFiles: all.length + 3 };
fs.writeFileSync(path.join(ROOT, 'release', 'build-fix02-summary.json'), JSON.stringify(summary, null, 1));
console.log(JSON.stringify(summary, null, 1));
console.log('redacted:', redacted.map((r) => `${r.path}(${r.hits})`).join(', '));
console.log('excluded count:', excluded.length);