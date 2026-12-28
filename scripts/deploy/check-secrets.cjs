#!/usr/bin/env node
'use strict';

/**
 * R05 WP-C 历史定向密钥扫描器（保留 --files 与 checkEnvTemplate 契约；不再是全仓安全门禁）。
 * R30 WP-B 起，全仓库/全文本安全门禁统一使用：
 *   scripts/ci/security-scan.sh secret-scan <workspace>
 *   -> scripts/ci/secret-scan.mjs（覆盖 docs/tests/acceptance/根配置/多语言文本，输出脱敏且不跳过测试目录）
 *
 * 用法：
 *   node scripts/deploy/check-secrets.cjs                                  # 默认 4 个根目录（带排除规则与 targeted 规则）
 *   node scripts/deploy/check-secrets.cjs --files a.cjs,b.js               # 仅扫描显式文件（仍检查 .gitignore 与模板）
 *   node scripts/deploy/check-secrets.cjs --files <plant> --skip-env-template
 *
 * 输出：JSON 报告到 stdout，ok=true 退出 0，否则退出 1。命中项只打印脱敏预览，不打印完整密钥值。
 */

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '../..');
const SELF_PATH = path.resolve(__filename);

const DEFAULT_ROOTS = ['server', 'scripts/deploy', 'deploy', 'grid-mobile-cloudflare/worker'];
const EXCLUDED_DIR_NAMES = new Set([
  'node_modules', '.git', 'docs', 'dist', 'build', 'coverage', '__tests__', 'test', 'tests',
  '_archive', '_scratch', '.dev-runtime', 'uploads', '.wrangler', 'security',
]);
// 在默认根目录扫描下额外排除的非运行时目录（测试夹具/SQL 种子/临时调试脚本集中地）
const EXCLUDED_REL_PREFIXES = [
  'server/sql', 'server/scripts', 'grid-mobile-cloudflare/worker/test',
];
const EXCLUDED_FILE_RE = /(?:^package-lock\.json$|\.min\.js$|\.map$|(?:^|[-_.])test(?:[-_.]|$)|^test-|_tests\.|\.bak|check-secrets\.cjs$|^tmp_|^_[^.])/i;
const SCAN_EXTENSIONS = new Set(['.js', '.cjs', '.mjs', '.json', '.sh', '.yml', '.yaml', '.example', '.env']);

const RULES = {
  PRIVATE_KEY: ['private', 'key', 'block'].join('_'),
  CREDENTIAL_ASSIGN: 'hardcoded_credential_assignment',
  PG_URI_RULE: 'postgres_uri_rule',
};

function isEnvExampleName(filePath) {
  const b = path.basename(filePath).toLowerCase();
  return b.endsWith('.env.example') || b === '.env.example' || b.endsWith('.env.sample');
}

function shannonEntropy(s) {
  if (!s) return 0;
  const freq = new Map();
  for (const ch of s) freq.set(ch, (freq.get(ch) || 0) + 1);
  let h = 0;
  for (const n of freq.values()) {
    const p = n / s.length;
    h -= p * Math.log2(p);
  }
  return h;
}

function maskPreview(v) {
  const s = String(v);
  if (s.length <= 4) return `*** (len=${s.length})`;
  return `${s.slice(0, 4)}*** (len=${s.length})`;
}

function isSafePlaceholderValue(raw) {
  const v = String(raw || '').trim();
  if (!v) return true;
  if (/CHANGE[_-]?ME/i.test(v)) return true;
  if (/placeholder|example|redacted|dummy|your[_-]|<[a-z0-9_]+>|\$\{?[A-Za-z_][A-Za-z0-9_]*\}?/i.test(v)) return true;
  if (/process\.env|os\.getenv|getenv\(|env\.[A-Z_]/i.test(v)) return true;
  // 本任务指定且仅用于本机隔离库的测试口令字面量（非生产口令）
  if (v === 'test-only') return true;
  if (/^test[-_](?:only|secret|pass|jwt|key)/i.test(v)) return true;
  if (v === 'password') return true;
  // 变量引用而非字符串值（如配置对象引用）已由外层引号捕获过滤，此处处理常见无引号形式
  if (/^[A-Za-z_$][A-Za-z0-9_$.[\]]*$/.test(v) && /^(process|env|config|opts|options|db|pg|default)/i.test(v)) return true;
  return false;
}

function extractCandidateLiterals(rawToken) {
  const out = [];
  const t = String(rawToken || '').trim();
  // 去掉首尾引号但记录纯变量引用
  const unquoted = t.replace(/^['"]|['"]$/g, '').trim();
  if (!unquoted) return out;
  // 纯变量插值且无默认回退值（如 ${DB_PASSWORD} 或 $DB_PASSWORD 或 process.env.DB_PASSWORD）不算硬编码
  if (/^\$\{?[A-Za-z_][A-Za-z0-9_]*\}?$/.test(unquoted)) {
    return [];
  }
  // docker-compose / shell 默认回退写法 ${VAR:-literal} 中的 literal 需要单独检查
  const defaultRe = /\$\{[^:{}]+:-([^}]+)\}/g;
  let m;
  let hadDefault = false;
  while ((m = defaultRe.exec(unquoted)) !== null) {
    hadDefault = true;
    out.push(m[1]);
  }
  if (!hadDefault) {
    if (unquoted.includes('${') || unquoted.startsWith('$')) {
      // 含变量拼接但带额外固定后缀时，去掉变量部分看剩余字面量
      const stripped = unquoted.replace(/\$\{[^}]+\}/g, '').replace(/\$[A-Za-z_][A-Za-z0-9_]*/g, '').replace(/["'`]/g, '').trim();
      if (stripped.length >= 8 && !/^[;,&|()$]+$/.test(stripped)) out.push(stripped);
      return out;
    }
    out.push(unquoted);
  }
  return out;
}

function looksLikePasswordLiteral(v, isSecretKey) {
  if (isSafePlaceholderValue(v)) return false;
  const minLen = isSecretKey ? 12 : 8;
  if (v.length < minLen) return false;
  // 排除常见占位/注释词与测试夹具名
  if (/^(example|sample|changeme|change_me|secret|password123!?)$/i.test(v) && v.length < 12) return false;
  if (/password|passwd|pwd/i.test(v) && !/^(process\.env)/i.test(v)) {
    // 名字里带 password 的硬编码字符串（如 hse_prod_password_2024）直接判可疑
    return true;
  }
  // 纯十六进制 sha256 或 uuid 在代码里多是哈希/ID，不当作口令赋值；其它 8+ 位字符串仍由密钥名规则把关
  if (isSecretKey) return true;
  return !/^[0-9a-f]{32,}$/i.test(v);
}

function scanTextContent(content, relFile) {
  const findings = [];
  const lines = String(content).split(/\r?\n/);
  const isEnvExample = isEnvExampleName(relFile);

  for (let idx = 0; idx < lines.length; idx++) {
    const line = lines[idx];
    const lineNo = idx + 1;
    const trimmed = line.trim();

    // 1. 私钥头（排除 .env.example 模板中的说明性占位? 私钥头永不合法出现在源码/配置里）
    if (/-----BEGIN (?:RSA |EC |OPENSSH |ENCRYPTED )?PRIVATE KEY-----/.test(line)) {
      findings.push({ rule: RULES.PRIVATE_KEY, severity: 'critical', file: relFile, line: lineNo, preview: 'PRIVATE KEY block header detected' });
      continue;
    }

    // .env.example 自身的专门校验由 checkEnvTemplate 完成，行级规则避免重复刷屏但仍检测可疑真值
    if (isEnvExample) continue;
    if (!trimmed || trimmed.startsWith('//') || trimmed.startsWith('#') || trimmed.startsWith('*')) continue;

    // 2. postgres://user:<password>@ 连接串
    const uriRe = /postgres(?:ql)?:\/\/[^\s:'"@/]+:([^@\s'"]+)@/gi;
    let um;
    while ((um = uriRe.exec(line)) !== null) {
      const pw = um[1];
      if (!isSafePlaceholderValue(pw)) {
        findings.push({ rule: RULES.PG_URI_RULE, severity: 'high', file: relFile, line: lineNo, preview: maskPreview(pw) });
      }
    }

    // 3. 密码/密钥赋值（JS/JSON/YAML/env/shell 常见形式）
    const keyNames = 'PASSWORD|PASSWD|DB_PASSWORD|POSTGRES_PASSWORD|PGPASSWORD|JWT_SECRET|JWT_REFRESH_SECRET|APP_SECRET|API_SECRET|SECRET_KEY|SECRET_ID|CLIENT_SECRET|app_secret|password|dbPassword|client_secret|appSecret';
    const quotedRe = new RegExp(`(?:['"]?(${keyNames})['"]?\\s*[:=]\\s*)(['"\`])([^\\n]*?)\\2`, 'gi');
    let qm;
    while ((qm = quotedRe.exec(line)) !== null) {
      const key = qm[1];
      const lit = qm[3];
      const isSecretKey = /SECRET|PRIVATE_KEY|JWT/i.test(key);
      const cands = lit.includes('${') || lit.startsWith('$') ? extractCandidateLiterals(lit) : [lit];
      for (const c of cands) {
        if (looksLikePasswordLiteral(c, isSecretKey)) {
          findings.push({ rule: RULES.CREDENTIAL_ASSIGN, severity: isSecretKey ? 'critical' : 'high', file: relFile, line: lineNo, variable: key, preview: maskPreview(c) });
          break;
        }
      }
    }

    // YAML / compose 无引号形式：- POSTGRES_PASSWORD=xxx 或 PASSWORD: value
    const bareRe = /(?:^|\s|[-])([A-Z][A-Z0-9_]*(?:PASSWORD|SECRET)[A-Z0-9_]*)\s*[:=]\s*([^\s,#'"]+)(?:\s|$)/g;
    let bm;
    while ((bm = bareRe.exec(line)) !== null) {
      const key = bm[1];
      const rawVal = bm[2];
      const cands = extractCandidateLiterals(rawVal);
      const isSecretKey = /SECRET|JWT/i.test(key);
      for (const c of cands) {
        if (looksLikePasswordLiteral(c, isSecretKey)) {
          findings.push({ rule: RULES.CREDENTIAL_ASSIGN, severity: isSecretKey ? 'critical' : 'high', file: relFile, line: lineNo, variable: key, preview: maskPreview(c) });
          break;
        }
      }
    }
  }
  return findings;
}

function shouldExcludeFile(relPath, explicit = false) {
  const norm = relPath.replace(/\\/g, '/');
  if (path.resolve(ROOT, relPath) === SELF_PATH || path.resolve(relPath) === SELF_PATH) return 'self-scanner';
  if (explicit) return null;
  const parts = norm.split('/');
  for (const seg of parts.slice(0, -1)) {
    if (EXCLUDED_DIR_NAMES.has(seg)) return `dir:${seg}`;
  }
  for (const p of EXCLUDED_REL_PREFIXES) {
    if (norm === p || norm.startsWith(`${p}/`)) return `prefix:${p}`;
  }
  const base = parts[parts.length - 1];
  if (EXCLUDED_FILE_RE.test(base)) return `filePattern:${base}`;
  const ext = base.includes('.') ? `.${base.split('.').pop().toLowerCase()}` : '';
  if (!SCAN_EXTENSIONS.has(ext)) return `extension:${ext || '(none)'}`;
  return null;
}

function collectFilesFromRoots(rootsAbs) {
  const files = [];
  const skipped = [];
  const walk = (dirAbs) => {
    let entries;
    try { entries = fs.readdirSync(dirAbs, { withFileTypes: true }); } catch (_) { return; }
    for (const d of entries) {
      const full = path.join(dirAbs, d.name);
      const rel = path.relative(ROOT, full).replace(/\\/g, '/');
      if (d.isDirectory()) {
        if (EXCLUDED_DIR_NAMES.has(d.name)) {
          skipped.push({ path: rel, reason: 'excluded-dir' });
          continue;
        }
        if (EXCLUDED_REL_PREFIXES.some((p) => rel === p)) {
          skipped.push({ path: rel, reason: 'excluded-prefix' });
          continue;
        }
        walk(full);
      } else if (d.isFile()) {
        const why = shouldExcludeFile(full, false);
        if (why) {
          skipped.push({ path: rel, reason: why });
        } else {
          files.push(full);
        }
      }
    }
  };
  for (const r of rootsAbs) walk(r);
  return { files: [...new Set(files)].sort(), skippedCount: skipped.length };
}

function checkGitignore(rootDir = ROOT) {
  const gitignorePath = path.join(rootDir, '.gitignore');
  if (!fs.existsSync(gitignorePath)) {
    return { ok: false, exists: false, errors: ['根 .gitignore 不存在'], envIgnored: false };
  }
  const content = fs.readFileSync(gitignorePath, 'utf8');
  const patterns = content.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
  const hasEnvPattern = patterns.some((p) => p === '.env' || p === '.env*' || p === '**/.env');
  const ignoredRes = spawnSync('git', ['check-ignore', '.env', 'server/.env', '.env.production'], {
    cwd: rootDir, encoding: 'utf8', windowsHide: true, shell: false,
  });
  const ignoredList = (ignoredRes.stdout || '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  const envIgnored = ignoredList.includes('.env');
  const serverEnvIgnored = ignoredList.includes('server/.env');
  const envExampleCheck = spawnSync('git', ['check-ignore', '.env.example'], {
    cwd: rootDir, encoding: 'utf8', windowsHide: true, shell: false,
  });
  const envExampleUnignored = envExampleCheck.status === 1;
  const r05TemplateUnignored = spawnSync('git', ['check-ignore', 'deploy/config/production.env.example'], {
    cwd: rootDir, encoding: 'utf8', windowsHide: true, shell: false,
  }).status === 1;

  const errors = [];
  if (!hasEnvPattern || !envIgnored) errors.push('根 .gitignore 未有效忽略 .env');
  if (!serverEnvIgnored) errors.push('server/.env 未被 .gitignore 忽略');
  if (!envExampleUnignored) errors.push('.env.example 被误忽略（模板应可提交）');
  return {
    ok: errors.length === 0,
    edited: false,
    exists: true,
    hasEnvPattern,
    envIgnored,
    serverEnvIgnored,
    envExampleUnignored,
    r05TemplateUnignored,
    note: '.env 已正确忽略，按任务规则未修改根 .gitignore',
    errors,
  };
}

function checkEnvTemplate(templatePath) {
  if (!fs.existsSync(templatePath)) {
    return { ok: false, path: templatePath, errors: ['模板文件不存在'] };
  }
  const raw = fs.readFileSync(templatePath, 'utf8');
  const lines = raw.split(/\r?\n/);
  const kv = {};
  const lineOf = {};
  const errors = [];
  const randomFindings = [];

  for (let i = 0; i < lines.length; i++) {
    const t = lines[i].trim();
    if (!t || t.startsWith('#')) continue;
    const eq = t.indexOf('=');
    if (eq === -1) continue;
    const key = t.slice(0, eq).trim();
    const val = t.slice(eq + 1).trim();
    kv[key] = val;
    lineOf[key] = i + 1;

    // 检查是否存在非 CHANGE_ME 的 32+ 位高熵随机串（无论哪个键）
    if (/^[A-Za-z0-9+/=_-]{32,}$/.test(val) && !/CHANGE[_-]?ME/i.test(val) && shannonEntropy(val) >= 3.5) {
      randomFindings.push({ key, line: i + 1, preview: maskPreview(val) });
    }
    // 密钥/密码类键必须含 CHANGE_ME 占位标识，防止误填真密钥
    if (/(?:PASSWORD|_SECRET|SECRET_KEY|SECRET_ID|PRIVATE_KEY)/.test(key) && val !== '') {
      if (!/CHANGE[_-]?ME/i.test(val)) {
        randomFindings.push({ key, line: i + 1, reason: 'secret key value must be an obvious CHANGE_ME placeholder', preview: maskPreview(val) });
      }
    }
  }

  const CANONICAL_WRITE_FLAGS = [
    'HSE_WRITE_PATROL_ENABLED', 'HSE_HAZARD_WRITE_ENABLED',
    'HSE_WRITE_THREE_VIOLATION_ENABLED', 'HSE_WRITE_TRAINING_REVIEW_ENABLED',
  ];
  const LEGACY_OR_UNREAD_KEYS = [
    'REQUIRE_HTTPS', 'HSE_BIZ_WRITE_ENABLED', 'HSE_PATROL_WRITE_ENABLED', 'HSE_THREE_VIOLATION_WRITE_ENABLED',
    'HSE_TRAINING_WRITE_ENABLED', 'HSE_INDUCTION_WRITE_ENABLED', 'HSE_REVIEW_WRITE_ENABLED', 'HSE_WRITE_HAZARD_ENABLED',
    'HAZARD_MASTER_WRITE_MODE', 'HISTORICAL_MIGRATION_AUTO_RUN',
  ];
  const requiredKeys = [
    'DB_HOST', 'DB_PORT', 'DB_NAME', 'DB_USER', 'DB_PASSWORD', 'DB_POOL_MAX',
    'DB_STATEMENT_TIMEOUT_MS', 'DB_IDLE_TIMEOUT_MS', 'DB_CONNECTION_TIMEOUT_MS', 'DB_DISABLE_MEMORY_FALLBACK',
    'JWT_SECRET', 'JWT_REFRESH_SECRET', 'CORS_ORIGINS', 'CORS_ALLOW_ALL', 'TRUST_PROXY', 'HSE_ENFORCE_HTTPS',
    'ATTACHMENT_STORAGE_DRIVER', 'R04_ORG_MAPPING_TABLE', 'HAZARD_MASTER_TABLE',
    ...CANONICAL_WRITE_FLAGS, 'HSE_PROXY_ENABLED', 'PORT',
  ];
  for (const k of requiredKeys) {
    if (!Object.prototype.hasOwnProperty.call(kv, k)) errors.push(`缺少必需变量: ${k}`);
  }
  for (const k of LEGACY_OR_UNREAD_KEYS) {
    if (Object.prototype.hasOwnProperty.call(kv, k)) {
      errors.push(`禁止使用旧名/未读取激活变量 ${k}（须使用代码实际读取的正式变量名）`);
    }
  }
  const expectedExact = {
    DB_DISABLE_MEMORY_FALLBACK: 'true',
    CORS_ALLOW_ALL: 'false',
    HSE_ENFORCE_HTTPS: 'true',
    HSE_HAZARD_WRITE_ENABLED: 'false',
    HSE_WRITE_PATROL_ENABLED: 'false',
    HSE_WRITE_THREE_VIOLATION_ENABLED: 'false',
    HSE_WRITE_TRAINING_REVIEW_ENABLED: 'false',
    HSE_PROXY_ENABLED: 'false',
    R04_ORG_MAPPING_TABLE: '',
    HAZARD_MASTER_TABLE: 'hazards',
    PORT: '5876',
  };
  for (const [k, expected] of Object.entries(expectedExact)) {
    if (Object.prototype.hasOwnProperty.call(kv, k) && kv[k] !== expected) {
      errors.push(`${k} 应为 ${JSON.stringify(expected)}，当前为 ${JSON.stringify(kv[k])}`);
    }
  }
  for (const k of Object.keys(kv)) {
    if (k.endsWith('_WRITE_ENABLED') && kv[k] !== 'false') errors.push(`R05 写开关 ${k} 必须显式 =false，当前为 ${kv[k]}`);
  }
  for (const k of ['JWT_SECRET', 'JWT_REFRESH_SECRET']) {
    if (kv[k] !== undefined) {
      if (kv[k].length < 48) errors.push(`${k} 占位长度须 >=48 字符（当前 ${kv[k].length}）`);
      if (!/CHANGE_ME/.test(kv[k])) errors.push(`${k} 必须含 CHANGE_ME 占位标识`);
    }
  }
  if (kv.JWT_SECRET && kv.JWT_SECRET === kv.JWT_REFRESH_SECRET) errors.push('JWT_SECRET 与 JWT_REFRESH_SECRET 不得相同');
  if (kv.ATTACHMENT_STORAGE_DRIVER === 'cos') {
    for (const k of ['COS_BUCKET', 'COS_REGION', 'COS_SECRET_ID', 'COS_SECRET_KEY']) {
      if (!kv[k]) errors.push(`COS 驱动下 ${k} 不能为空`);
    }
  }

  return {
    ok: errors.length === 0 && randomFindings.length === 0,
    path: templatePath,
    keysChecked: Object.keys(kv).length,
    errors,
    suspiciousPlaceholders: randomFindings,
    realLookingSecretCount: randomFindings.length,
  };
}

function parseFilesArg(input) {
  if (!input) return null;
  const arr = Array.isArray(input) ? input : [input];
  return arr.flatMap((s) => String(s).split(',')).map((s) => s.trim()).filter(Boolean);
}

function runSecretCheck(opts = {}) {
  const rootDir = opts.rootDir ? path.resolve(opts.rootDir) : ROOT;
  const explicitList = parseFilesArg(opts.files);
  let files = [];
  let skippedSummary = { skippedCount: 0, selfExcluded: true, mode: 'default-roots' };

  if (explicitList) {
    skippedSummary.mode = 'explicit-files';
    for (const f of explicitList) {
      const abs = path.isAbsolute(f) ? f : path.resolve(rootDir, f);
      if (path.resolve(abs) === SELF_PATH) continue; // 自身正则字面量不计入（在 scope 中如实声明）
      if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) {
        throw new Error(`--files 指定文件不存在: ${f}`);
      }
      files.push(abs);
    }
  } else {
    const roots = (opts.roots || DEFAULT_ROOTS).map((r) => path.resolve(rootDir, r));
    const res = collectFilesFromRoots(roots);
    files = res.files;
    skippedSummary = { ...skippedSummary, skippedCount: res.skippedCount, roots: (opts.roots || DEFAULT_ROOTS) };
  }

  const findings = [];
  let filesScanned = 0;
  let filesTooLargeSkipped = 0;
  for (const f of files) {
    const stat = fs.statSync(f);
    if (stat.size > 2 * 1024 * 1024) { filesTooLargeSkipped++; continue; }
    let content;
    try { content = fs.readFileSync(f, 'utf8'); } catch (_) { continue; }
    if (content.includes('\u0000')) continue; // 二进制跳过
    filesScanned++;
    const rel = path.isAbsolute(f) && f.startsWith(rootDir) ? path.relative(rootDir, f).replace(/\\/g, '/') : f;
    findings.push(...scanTextContent(content, rel));
  }

  const templatePath = opts.envTemplatePath
    ? path.resolve(opts.envTemplatePath)
    : path.join(rootDir, 'deploy/config/production.env.example');
  const envTemplate = opts.skipEnvTemplate ? { skipped: true, ok: true } : checkEnvTemplate(templatePath);
  const gitignore = opts.skipGitignore ? { skipped: true, ok: true } : checkGitignore(rootDir);

  const ok = findings.length === 0 && envTemplate.ok !== false && gitignore.ok !== false;
  return {
    ok,
    scope: {
      mode: skippedSummary.mode,
      roots: skippedSummary.roots || null,
      explicitFilesCount: explicitList ? explicitList.length : 0,
      excludedDirNames: [...EXCLUDED_DIR_NAMES].sort(),
      excludedRelPrefixes: EXCLUDED_REL_PREFIXES,
      excludedFileRegex: String(EXCLUDED_FILE_RE),
      extensionsScanned: [...SCAN_EXTENSIONS].sort(),
      selfExcluded: 'scripts/deploy/check-secrets.cjs（扫描器自身正则字面量文件，如实声明不计入扫描）',
      filesConsidered: files.length,
      filesScanned,
      filesTooLargeSkipped,
      entriesExcludedFromDefaultWalk: skippedSummary.skippedCount,
      wholeRepoCleanClaim: false,
      disclaimer: '本报告仅覆盖 scope 中声明的文件/目录及排除规则，绝不宣称全仓库或生产环境无任何硬编码密钥。production 真实 .env 不在仓库内，须用密钥管理器与权限审计核查。',
    },
    summary: {
      findingsCount: findings.length,
      envTemplateOk: envTemplate.ok,
      gitignoreOk: gitignore.ok,
    },
    gitignore,
    envTemplate,
    findings,
  };
}

function main() {
  const argv = process.argv.slice(2);
  const opts = {};
  for (let i = 0; i < argv.length; i++) {
    const t = argv[i];
    if (t === '--files') {
      opts.files = [];
      while (i + 1 < argv.length && !argv[i + 1].startsWith('--')) opts.files.push(argv[++i]);
    } else if (t.startsWith('--files=')) {
      opts.files = [t.slice('--files='.length)];
    } else if (t === '--skip-env-template') opts.skipEnvTemplate = true;
    else if (t === '--skip-gitignore') opts.skipGitignore = true;
    else if (t === '--env-template') opts.envTemplatePath = argv[++i];
    else if (t === '--report') opts.reportPath = argv[++i];
  }
  try {
    const report = runSecretCheck(opts);
    if (opts.reportPath) fs.writeFileSync(path.resolve(opts.reportPath), JSON.stringify(report, null, 2) + '\n', 'utf8');
    console.log(JSON.stringify(report, null, 2));
    process.exitCode = report.ok ? 0 : 1;
  } catch (err) {
    console.log(JSON.stringify({ ok: false, error: err.message }, null, 2));
    process.exitCode = 1;
  }
}

if (require.main === module) main();

module.exports = { runSecretCheck, scanTextContent, checkEnvTemplate, checkGitignore, DEFAULT_ROOTS };
