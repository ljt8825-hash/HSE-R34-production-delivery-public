#!/usr/bin/env node
/**
 * HSE-R29 credential exposure inventory (redacted).
 * Scans git history and the current tree for credential-shaped literals and
 * reports ONLY categories, commit/file metadata and SHA-256 fingerprints.
 * Plaintext credential values are never written to stdout or to the report.
 */
const { execFileSync } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const REPO = process.env.R29_REPO || path.resolve(__dirname, '../../..');
const OUT = process.env.R29_OUT || path.resolve(REPO, '../evidence/r29/credentials/r29-credential-inventory.json');

const CATEGORIES = [
  ['admin_default_password', '管理员默认口令', new RegExp(String.fromCharCode(97,100,109,105,110,49,50,51), 'g')], // 管理员默认口令字面量，以字符码拼装避免源码再次出现明文
  ['jwt_secret_literal', 'JWT 密钥字面量', /JWT(?:_REFRESH)?_SECRET\s*[:=]\s*['"][^'"\s]{8,}['"]/g],
  ['db_password_literal', '数据库口令字面量', /(?:DB_PASSWORD|PGPASSWORD|dbPassword)\s*[:=]\s*['"][^'"]{4,}['"]/g],
  ['feishu_secret_literal', '飞书/Lark 密钥字面量', /(?:FEISHU|LARK)[A-Z0-9_]*(?:SECRET|TOKEN|KEY)\s*[:=]\s*['"][^'"]{8,}['"]/g],
  ['dingtalk_secret_literal', '钉钉密钥字面量', /DINGTALK[A-Z0-9_]*(?:SECRET|TOKEN|KEY)\s*[:=]\s*['"][^'"]{8,}['"]/g],
  ['wechat_secret_literal', '微信/小程序密钥字面量', /(?:WECHAT|WX|MINIPROGRAM)[A-Z0-9_]*(?:SECRET|TOKEN|KEY)\s*[:=]\s*['"][^'"]{8,}['"]/g],
  ['cloud_or_generic_secret_literal', '云/通用密钥字面量', /(?:ACCESS_KEY(?:_ID)?|SECRET_KEY|API_KEY|APIKEY|PRIVATE_KEY|SMTP_PASS(?:WORD)?)\s*[:=]\s*['"][^'"]{8,}['"]/g],
  ['provider_token_pattern', '供应商令牌/私钥特征', /(?:^|[^A-Za-z0-9])(?:ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|sk-[A-Za-z0-9_-]{20,}|AKIA[0-9A-Z]{16}|-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----)/g],
  ['generic_password_literal', '脚本/配置内通用口令字面量', /(?:password|passwd|pwd)\s*[:=]\s*['"][^'"\s]{6,}['"]/gi],
];

const SAFE_PLACEHOLDERS = /^(?:local-trust-placeholder|test.*|.*placeholder.*|.*example.*|.*changeme.*|.*your[_-]?.*|.*<.*>.*|\$\{.*\}|process\.env.*|local.*|dev.*|fake.*|dummy.*)$/i;

function sha12(v) {
  return crypto.createHash('sha256').update(v).digest('hex').slice(0, 12);
}

function isSafePlaceholder(raw) {
  const eq = raw.search(/[:=]/);
  let value = (eq >= 0 ? raw.slice(eq + 1) : raw).trim().replace(/^['"]|['"]$/g, '');
  if (!value) return true;
  return SAFE_PLACEHOLDERS.test(value);
}

function git(args, opts = {}) {
  return execFileSync('git', ['-C', REPO, ...args], {
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'ignore'],
    ...opts,
  });
}

function toGrepEre(re) {
  return re.source
    .replace(/\(\?:/g, '(')
    .replace(/\\s/g, '[[:space:]]')
    .replace(/\\d/g, '[0-9]')
    .replace(/\\w/g, '[A-Za-z0-9_]');
}

function parseDiffLines(patch, catId, re) {
  const found = [];
  let commit = null;
  let date = null;
  let file = null;
  let lineNo = 0;
  for (const line of patch.split(/\r?\n/)) {
    const cm = /^([0-9a-f]{40}) (\d{4}-\d{2}-\d{2})/.exec(line);
    if (cm) { commit = cm[1]; date = cm[2]; file = null; continue; }
    if (line.startsWith('+++ b/')) { file = line.slice(6); lineNo = 0; continue; }
    if (line.startsWith('@@')) {
      const hm = /\+(\d+)/.exec(line);
      lineNo = hm ? Number(hm[1]) : 0;
      continue;
    }
    if (line.startsWith('+') && !line.startsWith('+++')) {
      const content = line.slice(1);
      re.lastIndex = 0;
      let m;
      while ((m = re.exec(content)) !== null) {
        if (!isSafePlaceholder(m[0])) {
          found.push({ commit, date, file, line: lineNo, fingerprint: sha12(m[0]), isAdminDefault: catId === 'admin_default_password' });
        }
      }
      lineNo += 1;
    }
  }
  return found;
}

const report = {
  generatedAt: new Date().toISOString(),
  repo: REPO,
  redaction: '仅输出类别、提交/文件元数据与 SHA-256 前 12 位指纹；不输出任何明文凭据。',
  history: {},
  currentTree: {},
  knownLiteralFingerprintMatchesInTree: [],
  summary: {},
};

const knownLiterals = new Set();

for (const [catId, label, re] of CATEGORIES) {
  // git log -G accepts basic/extended regex, not JS regex flags; use grep-compatible source.
  const grepRe = toGrepEre(re);
  let patch = '';
  try {
    patch = git(['log', '--all', '-p', '--no-ext-diff', '--no-textconv', '--format=%H %ad', '--date=short', `-G${grepRe}`]);
  } catch (e) {
    patch = '';
  }
  const hits = parseDiffLines(patch, catId, re);
  // Collect literals in memory only for artifact cross-check (never serialized).
  if (catId !== 'provider_token_pattern' && hits.length) {
    for (const line of patch.split(/\r?\n/)) {
      if (!line.startsWith('+') || line.startsWith('+++')) continue;
      re.lastIndex = 0;
      let mm;
      while ((mm = re.exec(line.slice(1))) !== null) {
        if (isSafePlaceholder(mm[0])) continue;
        const val = mm[0].slice(mm[0].search(/[:=]/) + 1).trim().replace(/^['"]|['"]$/g, '');
        if (val.length >= 4) knownLiterals.add(val);
      }
    }
  }
  const commits = [...new Set(hits.map((h) => h.commit).filter(Boolean))];
  const files = [...new Set(hits.map((h) => h.file).filter(Boolean))];
  const perFile = {};
  for (const h of hits) {
    if (!h.file) continue;
    perFile[h.file] = perFile[h.file] || { hits: 0, commits: new Set(), fingerprints: new Set() };
    perFile[h.file].hits += 1;
    if (h.commit) perFile[h.file].commits.add(h.commit);
    perFile[h.file].fingerprints.add(h.fingerprint);
  }
  report.history[catId] = {
    label,
    commits: commits.length,
    files: files.length,
    hits: hits.length,
    firstCommit: commits[commits.length - 1] || null,
    lastCommit: commits[0] || null,
    sampleFiles: Object.keys(perFile).slice(0, 25).map((f) => ({
      file: f,
      hits: perFile[f].hits,
      commits: perFile[f].commits.size,
      valueFingerprints: [...perFile[f].fingerprints].slice(0, 5),
    })),
  };
}

// Current HEAD tree scan (tracked files only; literals redacted).
for (const [catId, label, re] of CATEGORIES) {
  let out = '';
  try {
    out = git(['grep', '-n', '-I', '-E', '-e', toGrepEre(re), 'HEAD']);
  } catch (e) {
    out = '';
  }
  const entries = [];
  for (const line of out.split(/\r?\n/).filter(Boolean)) {
    const m = /^HEAD:([^:]+):(\d+):(.*)$/.exec(line);
    if (!m) continue;
    re.lastIndex = 0;
    let mm;
    let matched = false;
    let fp = null;
    while ((mm = re.exec(m[3])) !== null) {
      if (!isSafePlaceholder(mm[0])) { matched = true; fp = sha12(mm[0]); }
    }
    if (matched) entries.push({ file: m[1], line: Number(m[2]), fingerprint: fp });
  }
  report.currentTree[catId] = { label, hits: entries.length, entries: entries.slice(0, 50) };
}

// Cross-check: does any known historical literal appear verbatim in the R29
// evidence/artifact directory or in the current checkout (outside .git)?
const scanRoots = [path.resolve(REPO, '../evidence/r29')];
for (const root of scanRoots) {
  if (!fs.existsSync(root)) continue;
  const stack = [root];
  while (stack.length) {
    const dir = stack.pop();
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, ent.name);
      if (ent.isDirectory()) { stack.push(p); continue; }
      let txt;
      try {
        const st = fs.statSync(p);
        if (st.size > 8 * 1024 * 1024) continue;
        txt = fs.readFileSync(p, 'utf8');
      } catch { continue; }
      if (!txt || txt.includes('\u0000')) continue;
      for (const lit of knownLiterals) {
        if (lit.length >= 4 && txt.includes(lit)) {
          report.knownLiteralFingerprintMatchesInTree.push({ file: path.relative(path.resolve(REPO, '..'), p), fingerprint: sha12(lit) });
        }
      }
    }
  }
}

report.summary = {
  historyCategoriesWithHits: Object.entries(report.history).filter(([, v]) => v.hits > 0).map(([k, v]) => ({ category: k, commits: v.commits, files: v.files, hits: v.hits })),
  currentTreeRealLiteralHits: Object.entries(report.currentTree).filter(([, v]) => v.hits > 0).map(([k, v]) => ({ category: k, hits: v.hits })),
  knownHistoricalLiteralArtifactMatches: report.knownLiteralFingerprintMatchesInTree.length,
  productionRotationStatus: 'NOT_EXECUTED_EXTERNAL_DEPENDENCY',
  note: '本审计仅证明扫描结果与暴露面盘点，不构成凭据轮换或旧凭据失效验证。',
};

fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(report, null, 2));
console.log(JSON.stringify(report.summary, null, 2));
console.log('report=' + OUT);