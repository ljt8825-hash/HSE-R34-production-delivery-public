#!/usr/bin/env node
/**
 * HSE-R30 WP-B：全仓库文本凭据扫描器（高置信度规则，输出脱敏，不打印凭据明文）。
 *
 * 用法：
 *   node scripts/ci/secret-scan.mjs --workspace <dir> --out <result-file> [--report <json-file>]
 *
 * 退出码（与 scripts/ci/security-scan.sh 契约一致）：
 *   0 = 扫描完成且无 finding
 *   1 = 扫描完成且存在阻断性 finding
 *   2 = 扫描执行失败或结果写入失败
 *
 * 范围：当前工作树全部文本文件（含 docs / acceptance / 任意 test、tests、__tests__、根配置、
 * Shell/PowerShell/SQL/YAML/JSON/JS/TS/Vue/WXML 等）；仅排除明确生成目录、二进制、锁文件/压缩文件、
 * 本扫描器自身实现文件与扫描结果目录 security/。不读取 .git 历史（历史审计由独立脚本完成）。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SELF = path.resolve(fileURLToPath(import.meta.url));

const EXCLUDED_DIR_NAMES = new Set([
  '.git', '.hg', '.svn', 'node_modules', 'dist', 'coverage', 'build', '.turbo',
  'miniprogram_npm', 'security', '.wrangler', '.next', '.cache', '__pycache__',
  '.venv', 'venv', '.pytest_cache',
]);
const EXCLUDED_FILE_NAMES = new Set([
  'pnpm-lock.yaml', 'package-lock.json', 'yarn.lock', 'npm-shrinkwrap.json',
  'bun.lock', 'bun.lockb',
]);
const EXCLUDED_FILE_RE = /(?:\.min\.js|\.min\.css|\.map|\.lock|\.tsbuildinfo)$/i;
// 明确的历史构建/发布生成副本目录（不是源码目录；源码与 _pages_deploy 部署副本仍扫描）。
const EXCLUDED_DIR_RE = /^(?:_dist_bak.*|\.codex-review-dist.*|_releases|\.next|\.nuxt|\.output)$/;
const TEXT_EXTENSIONS = new Set([
  '.js', '.cjs', '.mjs', '.jsx', '.ts', '.tsx', '.vue', '.wxml', '.wxs', '.wxss',
  '.json', '.jsonc', '.yaml', '.yml', '.sh', '.bash', '.zsh', '.ps1', '.psm1', '.bat', '.cmd',
  '.sql', '.md', '.markdown', '.txt', '.rst', '.html', '.htm', '.css', '.less', '.scss',
  '.xml', '.example', '.template', '.env', '.conf', '.ini', '.cfg', '.toml', '.properties',
  '.py', '.rb', '.go', '.rs', '.php', '.java', '.gradle', '.pem', '.key', '.crt', '.csr',
  '.dockerfile', '.gitignore', '.gitattributes', '.editorconfig', '.npmrc', '.nvmrc',
]);
const TEXT_BASENAMES = new Set(['Dockerfile', 'Makefile', 'Jenkinsfile', '.env', 'env', '.gitignore', '.gitattributes']);

const RULES = {
  PRIVATE_KEY: 'private_key_block',
  PROVIDER_TOKEN: 'provider_token_pattern',
  PG_URI: 'postgres_uri_password',
  CREDENTIAL_ASSIGN: 'hardcoded_credential_assignment',
  WEAK_DEFAULT_CREDENTIAL: 'weak_default_credential',
  WEAK_DEFAULT_PW: 'known_weak_default_password',
  URL_USERINFO: 'url_userinfo_password',
  URL_QUERY_SECRET: 'url_sensitive_query_param',
};

// 旧管理员默认口令字面量用字符码拼装，避免扫描器自身成为明文副本。
const LEGACY_ADMIN_DEFAULT = [97, 100, 109, 105, 110, 49, 50, 51].map((n) => String.fromCharCode(n)).join('');
const LEGACY_ADMIN_DEFAULT_RE = new RegExp(`(?:^|[^A-Za-z0-9])${LEGACY_ADMIN_DEFAULT}(?:$|[^A-Za-z0-9])`);
const WEAK_DEFAULT_VALUES = new Set(['postgres', 'root', '123456', '12345678', 'password', 'qwerty']);

// 大写环境变量/常量名（区分大小写，避免匹配 max_tokens/newToken）；以及明确的 camelCase / snake_case 凭据键名。
const UPPER_KEY_PATTERN = String.raw`(?:[A-Z][A-Z0-9_]*)?(?:PASSWORD|PASSWD|SECRET|API_KEY|APIKEY|ACCESS_TOKEN|AUTH_TOKEN|PRIVATE_KEY|TOKEN)(?:[A-Z0-9_]*)?`;
const LOWER_KEY_PATTERN = String.raw`(?:password|passwd|pwd|dbPassword|jwtSecret|jwtRefreshSecret|clientSecret|appSecret|apiKey|api_key|accessToken|refreshToken|authToken|secretKey|secretId|privateKey|cosSecretKey|cosSecretId|wechatAppSecret|app_secret|client_secret|access_token|auth_token|private_key|secret_key)`;
const KEY_PATTERN = String.raw`(?:${UPPER_KEY_PATTERN}|${LOWER_KEY_PATTERN})`;

const PROVIDER_TOKEN_RES = [
  /ghp_[A-Za-z0-9]{30,}/g,
  /github_pat_[A-Za-z0-9_]{20,}/g,
  /AKIA[0-9A-Z]{16}/g,
  /sk_live_[A-Za-z0-9]{16,}/g,
  /xox[baprs]-[A-Za-z0-9-]{10,}/g,
  /AIza[0-9A-Za-z_-]{30,}/g,
  /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g,
];

function isPlaceholder(raw, { allowRepeatedToken = false } = {}) {
  const s = String(raw ?? '').trim();
  if (!s) return true;
  if (/^(?:true|false|null|undefined|none|nan|string|number|boolean|object|required|optional)$/i.test(s)) return true;
  // R31: only explicit, token-boundary placeholder markers are exempt. Bare words such as
  // password/secret/token or arbitrary test-prefixed values are credential literals unless
  // another strict placeholder/environment-variable rule matches.
  const upper = s.toUpperCase();
  // R34-FIX01 WP-A: placeholder markers must be whole-value matches or explicit anchored prefixes.
  // An embedded marker (e.g. REAL_PASSWORD_TEST_ONLY_SUFFIX) is NOT a placeholder and must be scanned.
  // Allowed prefixes are anchored at the start: TEST_ONLY_/test-only- test fixtures, REDACTED_/
  // PLACEHOLDER_/CHANGE_ME_ configuration templates and the equivalent explicit fixture prefixes.
  // Broad SAMPLE/FAKE/MOCK/DUMMY/EXAMPLE exemptions remain forbidden.
  if (/^(?:CHANGE[_-]?ME|PLACEHOLDER|REDACTED|TEST[_-]?ONLY|DO[_-]?NOT[_-]?USE|NOT[_-]?A[_-]?SECRET|E2E[_-]?ONLY|LOCAL[_-]?ONLY)$/i.test(s)) return true;
  if (/^(?:TEST[_-]ONLY[_-]|REDACTED[_-]|PLACEHOLDER[_-]|CHANGE[_-]ME[_-]|DO[_-]NOT[_-]USE[_-]|NOT[_-]A[_-]SECRET[_-]|E2E[_-]ONLY[_-]|LOCAL[_-]ONLY[_-]|UNIT[_-]TEST[_-]ONLY[_-]|LOCAL[_-]TEST[_-]ONLY[_-])/i.test(s)) return true;
  if (/^(?:YOUR[_-]?[A-Z]|PLEASE[_-]?CHANGE|请填写|你的(?:强|真实|Se|AP)|至少\d+位|任意值即可)/i.test(s)) return true;
  // R35 WP-A1: masking characters and angle/mustache templates are placeholders ONLY as a whole value.
  // A real credential such as REAL_SECRET_xxx_ABC / KEY***SUFFIX / token<prod> must NOT be exempted.
  if (/^(?:x{3,}|\*{3,}|\.{3}|<[^>]+>|\{\{[^}]+\}\})$/.test(s)) return true;
  // R35: documented provider-style placeholder (`xai-xxx`) and truncated examples ending in `...`
  // are placeholders only when they occupy the whole value; embedded markers stay scannable.
  if (/^[a-z][a-z0-9_-]*-x{3,}$/i.test(s)) return true;
  if (/^[A-Za-z0-9_.-]{4,}\.\.\.$/.test(s)) return true;
  if (/^\*+REDACTED\*+$/i.test(s)) return true;
  // R32: never exempt an arbitrary UPPER_CASE_WITH_UNDERSCORES literal. Such a value may be a
  // real secret (e.g. API_KEY="THIS_IS_A_REAL_SECRET"); only explicit variable-reference syntax
  // is exempt, and only when the whole value is the reference expression.
  if (/^\$\{[A-Za-z_][A-Za-z0-9_]*(?::[-=?+])?\}$/.test(s)) return true;
  if (/^\$[A-Za-z_][A-Za-z0-9_]*$/.test(s)) return true;
  if (/^%[A-Za-z_][A-Za-z0-9_]*%$/.test(s)) return true;
  if (/^(?:process\.env|env|os\.environ|import\.meta\.env|config|opts|options|req|ctx|db|pg)\.[A-Za-z_$][A-Za-z0-9_$.]*$/.test(s)) return true;
  if (!allowRepeatedToken && /^(.)\1{7,}$/.test(s)) return true;
  return false;
}

// R35-FIX01 WP-A: precise pseudo-code recognition for unquoted assignment values.
// Documentation/comments/code blocks are NOT excluded: only whole values whose syntax is unambiguously
// code (call expression, type/ref generic, template-tag query, grep fragment, shell test, or a
// declaration-backed variable/property reference) are treated as non-credential pseudo-code.
// A real literal containing '.', '/', '?', ':' or '=' does not match these structural rules and is scanned.
const PSEUDO_GENERIC_HEADS = 'ref|shallowRef|reactive|computed|readonly|Readonly|Ref|Array|Map|Set|Promise|Record|Partial|Pick|Omit';
const PSEUDO_GENERIC_ARGS = '(?:[^<>\\n]|<[^<>\\n]*>)*';

// R35-FIX04 WP-A: a separator immediately after a generic close is NOT a blanket pseudo-code completion
// for sensitive credential assignments. Only a real TypeScript declaration site may use the legacy
// structural completion set (type union, initializer, trailing comment). Other credential assignments
// stay exempt only when the remainder is empty/comment or purely structural punctuation; a separator
// followed by credential-like content (e.g. comma/semicolon/pipe/ampersand/equals/`)` + token) is scanned.
function isTypeDeclarationPrefix(beforeKey, operator) {
  if (operator !== ':') return false;
  const lead = String(beforeKey).trimStart();
  return /(?:^|[^A-Za-z0-9_$])(?:(?:export|declare|default)\s+)*(?:(?:const|let|var|type|interface|class|enum|function|namespace)\s+(?:[A-Za-z_$][\w$]*\s+)?|(?:(?:public|private|protected|readonly|static|abstract)\s+)+)$/.test(lead);
}

function isLegitimateGenericRemainder(rest, declarationSite, safeKey = '') {
  if (/^\s*(?:$|\/\/|#|--)/.test(rest)) return true;
  // A complete generic call expression `ref<T>(...)` / chain is legitimate pseudo-code.
  if (/^\s*\(/.test(rest)) return true;
  // R35-FIX05 WP-A: TypeScript declaration context is never a blanket exemption, especially for
  // environment-style secret keys (DB_PASSWORD, API_KEY, JWT_SECRET...). The remainder after the
  // generic close must still be validated; a separator followed by credential content is scanned.
  const strictEnvKey = /^[A-Z][A-Z0-9_]*$/.test(String(safeKey));
  const effectiveDeclaration = declarationSite && !strictEnvKey;
  // Test fixtures in this repository embed TypeScript snippets inside quoted shell strings (`... ` + `" 0`).
  // Strip only such a closing quote + optional numeric harness argument when validating declaration tails;
  // credential tokens after separators are still checked before this normalization and remain findings.
  const t = declarationSite ? rest.trimStart().replace(/["'\x60]\s*(?:\d+\s*)?$/, '') : rest.trimStart();
  if (!t) return true;
  if (/^[;,)\]}]+(?:\s*\{\s*\})?\s*(?:\/\/.*|#.*)?$/.test(t)) return true;
  if (/^[|&]\s*(?:null|undefined|string|number|boolean|unknown|any|never|void|object)\b\s*(?:[;,|&)\]}]+\s*)*(?:\/\/.*|#.*)?$/.test(t)) return true;
  if (/^=\s*(?:\[\s*\]|\{\s*\}|null|undefined)\s*[;,]?\s*(?:\/\/.*|#.*)?$/.test(t)) return true;
  if (effectiveDeclaration) {
    const declUnion = /^[|&]\s*[A-Za-z_$][\w$]*(?:<[^<>\n]*>)?(?:\s*[|&]\s*[A-Za-z_$][\w$]*(?:<[^<>\n]*>)?)*\s*[;,]?\s*(?:\/\/.*|#.*)?$/;
    const declInit = /^=\s*(?:[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*(?:\([^()\n]*\))?)\s*[;,]?\s*(?:\/\/.*|#.*)?$/;
    if (declUnion.test(t) || declInit.test(t)) return true;
  }
  return false;
}

function hasTrailingCredentialAfterGenericAtAssignment(s, safeKey, line) {
  if (!safeKey) return false;
  const assignRe = new RegExp(String.raw`(^|[^A-Za-z0-9_$:])['"]?${safeKey}['"]?\s*([:=])\s*`, 'g');
  let m;
  while ((m = assignRe.exec(line)) !== null) {
    const tail = line.slice(m.index + m[0].length);
    if (!tail.startsWith(s)) continue;
    const rest = tail.slice(s.length);
    const keyStart = m.index + m[1].length;
    const declarationSite = isTypeDeclarationPrefix(line.slice(0, keyStart), m[2]);
    return !isLegitimateGenericRemainder(rest, declarationSite, safeKey);
  }
  return false;
}

// R35-FIX02 WP-A (extended by FIX03/FIX04): a generic head only counts as pseudo-code when the expression is structurally complete.
// `Array<T> RealSecret123`, `Ref<T>.Secret`, `Promise<T>/secret` etc. are literal suffixes, not types.
function hasInvalidGenericPrefixValue(value, { key = '', line = '' } = {}) {
  const s = String(value ?? '').trim();
  const safeKey = String(key).replace(/[^A-Za-z0-9_]/g, '');
  const m = s.match(new RegExp(String.raw`^(?:${PSEUDO_GENERIC_HEADS})<${PSEUDO_GENERIC_ARGS}>`));
  if (!m) {
    // R35-FIX05 WP-A: source-file punctuation exemption must not swallow a whitespace/comma-truncated
    // generic declaration when the complete generic on that line is followed by separator + credential.
    const truncatedRe = new RegExp(String.raw`^(?:${PSEUDO_GENERIC_HEADS})<[^>\n]*$`);
    if (truncatedRe.test(s) && safeKey) {
      const escapedValue = s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const fullGenericAtAssignRe = new RegExp(String.raw`(?:^|[^A-Za-z0-9_$:])['"]?${safeKey}['"]?\s*[:=]\s*(${escapedValue}(?:[^<>\n]|<[^<>\n]*>)*>+)`);
      const gm = fullGenericAtAssignRe.exec(line);
      if (gm && hasTrailingCredentialAfterGenericAtAssignment(gm[1], safeKey, line)) return true;
    }
    return false;
  }
  const rest = s.slice(m[0].length);
  if (!rest) return hasTrailingCredentialAfterGenericAtAssignment(m[0], safeKey, line);
  if (hasTrailingCredentialAfterGenericAtAssignment(m[0], safeKey, line)) return true;
  return !/^(?:\(|\s*(?:$|[=;,|&)\]}]))/.test(rest);
}

function isPseudoCodeValue(value, { key = '', line = '' } = {}) {
  const s = String(value ?? '').trim();
  if (!s) return false;
  if (/^\$\(|\$\{/.test(s)) return true;
  const safeKey = String(key).replace(/[^A-Za-z0-9_]/g, '');
  // Whole call/method chain: getRefreshToken(), getAccessToken(), z.string().min(8).max(128), ref<string | null>(getAccessToken())
  const callExpr = new RegExp(String.raw`^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*(?:<${PSEUDO_GENERIC_ARGS}>)?\((?:[^()\n]|\([^()\n]*\))*\)(?:\.[A-Za-z_$][\w$]*|\([^()\n]*\))*$`);
  if (callExpr.test(s)) return true;
  // R35-FIX03 WP-A: a complete generic-looking token is only exempt when the same-line assignment has
  // no trailing credential token after it. `Array<T> RealSecret123` is therefore scanned, while a real
  // type declaration/comment/separator completion remains pseudo-code.
  const completeGenericRe = new RegExp(String.raw`^(?:${PSEUDO_GENERIC_HEADS})<${PSEUDO_GENERIC_ARGS}>$`);
  if (completeGenericRe.test(s)) return !hasTrailingCredentialAfterGenericAtAssignment(s, safeKey, line);
  // Whitespace-truncated token inside a generic type: `ref<string`, `Record<string,` on a line whose
  // assignment completes a generic `ref<string | null>` / `Record<string, unknown>` (optionally called).
  // The captured token must not already contain `>`, and the closing `>` plus a valid continuation must
  // be present, so `ref<T>RealSecret` or `Record<T>RealSecret` is never exempted by this branch.
  const truncatedGenericTokenRe = new RegExp(String.raw`^(?:${PSEUDO_GENERIC_HEADS})<[^>\n]*$`);
  if (truncatedGenericTokenRe.test(s) && safeKey) {
    const escapedValue = s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const completeGenericAtAssignRe = new RegExp(String.raw`(?:^|[^A-Za-z0-9_$:])['"]?${safeKey}['"]?\s*[:=]\s*${escapedValue}(?:[^<>\n]|<[^<>\n]*>)*>\s*>*(?=\s*(?:$|[=;,|&)\]}\x60'"]|\([^()\n]*(?:\([^()\n]*\)[^()\n]*)*\)))`);
    // R35-FIX05 WP-A: the truncated capture (e.g. `Record<string` or `Ref<string`) must reconstruct the
    // complete generic token and apply the same declaration-context remainder validation; a closing `>`
    // followed by a separator and credential content is not exempt.
    const fullGenericAtAssignRe = new RegExp(String.raw`(?:^|[^A-Za-z0-9_$:])['"]?${safeKey}['"]?\s*[:=]\s*(${escapedValue}(?:[^<>\n]|<[^<>\n]*>)*>+)`);
    const gm = fullGenericAtAssignRe.exec(line);
    if (gm) {
      if (hasTrailingCredentialAfterGenericAtAssignment(gm[1], safeKey, line)) return false;
      if (completeGenericAtAssignRe.test(line)) return true;
    }
  }
  // R35-FIX02 WP-A: generic call expression truncated by a quoted argument (bare capture stops at quotes).
  // Validate the complete call structure from the assignment through its balanced closing parenthesis.
  const genericCallStartRe = new RegExp(String.raw`^(?:${PSEUDO_GENERIC_HEADS})<${PSEUDO_GENERIC_ARGS}>\(`);
  if (genericCallStartRe.test(s) && safeKey) {
    const assignAt = new RegExp(String.raw`(?:^|[^A-Za-z0-9_$:])['"]?${safeKey}['"]?\s*[:=]\s*`).exec(line);
    if (assignAt) {
      const tail = line.slice(assignAt.index + assignAt[0].length);
      if (tail.startsWith(s)) {
        let depth = 0; let quote = null; let closedAt = -1;
        for (let i = 0; i < tail.length; i++) {
          const ch = tail[i];
          if (quote) { if (ch === quote && tail[i - 1] !== '\\') quote = null; continue; }
          if (ch === '"' || ch === "'" || ch === '`') { quote = ch; continue; }
          if (ch === '(') depth++;
          else if (ch === ')') { depth--; if (depth === 0) { closedAt = i; break; } }
        }
        if (closedAt >= 0) {
          const rest = tail.slice(closedAt + 1);
          if (/^\s*(?:\.[A-Za-z_$][\w$]*(?:\([^()\n]*\))?)*\s*[;,]?\s*(?:\/\/.*|#.*)?$/.test(rest)) return true;
        }
      }
    }
  }
  // All-template query components: client_secret=<APPKEY>&code=<code>, or captured tail <APPKEY>&code=<code>
  if (/^(?:(?:[A-Za-z_][A-Za-z0-9_]*=)?<[^<>\s]+>&?)+$/.test(s)) return true;
  // grep / regex fragment around a credential key: |^POSTGRES_PASSWORD= or ^DB_PASSWORD=
  if (/^\|?\^?[A-Z][A-Z0-9_]*=$/.test(s)) return true;
  // Shell test bracket expression: 1[reason]
  if (/^[01]\[[^\]\n]+\]$/.test(s)) return true;
  // Declaration context: const password = userPassword / const password = pwdEl.value / const token = req.body.token
  if (safeKey) {
    const declPrefix = new RegExp(String.raw`\b(?:const|let|var)\s+['"]?${safeKey}['"]?\s*[:=]\s*`);
    if (declPrefix.test(line)) {
      if (/^[A-Za-z_$][\w$]*$/.test(s)) return true;
      if (/^[a-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)+$/.test(s)) return true;
      if (/^(?:this|self|window|document|req|res|ctx|config|env|opts|options|db|pg|localStorage|sessionStorage)\.[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*$/.test(s)) return true;
    }
  }
  return false;
}

function maskPreview(value) {
  const s = String(value);
  if (s.length <= 4) return `*** (len=${s.length})`;
  return `${s.slice(0, 4)}*** (len=${s.length})`;
}

function categoryOfPath(relPath) {
  const p = relPath.replace(/\\/g, '/');
  if (/(^|\/)(docs?|acceptance|reports?|evidence)(\/|$)|\.(md|markdown|txt|rst)$/i.test(p)) return 'documentation';
  if (/(^|\/)(__tests__|tests?|spec|fixtures?)(\/|$)|(?:^|\/)test[-_][^/]*$|\.(test|spec)\.[a-z0-9]+$|__r\d+_/i.test(p)) return 'test_fixture';
  if (/\.env\.example$|\.env\.sample$|\.template$|\.example$/i.test(p)) return 'config_template';
  return 'source_or_config';
}

function isTextCandidate(relPath, baseName) {
  if (EXCLUDED_FILE_NAMES.has(baseName)) return false;
  if (EXCLUDED_FILE_RE.test(baseName)) return false;
  const ext = baseName.includes('.') ? `.${baseName.split('.').pop().toLowerCase()}` : '';
  if (TEXT_BASENAMES.has(baseName) || baseName.startsWith('.env')) return true;
  return TEXT_EXTENSIONS.has(ext);
}

function collectFiles(workspace) {
  const files = [];
  const skipped = { excludedDirs: 0, excludedFiles: 0, nonText: 0 };
  const walk = (dir) => {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch (e) {
      throw new Error(`walk failed: ${path.relative(workspace, dir)}: ${e.message}`);
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isSymbolicLink()) { skipped.excludedFiles++; continue; }
      if (entry.isDirectory()) {
        if (EXCLUDED_DIR_NAMES.has(entry.name) || EXCLUDED_DIR_RE.test(entry.name)) { skipped.excludedDirs++; continue; }
        walk(full);
        continue;
      }
      if (!entry.isFile()) continue;
      if (path.resolve(full) === SELF || path.relative(workspace, full).replace(/\\/g, '/') === 'scripts/ci/secret-scan.mjs') { skipped.excludedFiles++; continue; }
      if (!isTextCandidate(path.relative(workspace, full), entry.name)) { skipped.nonText++; continue; }
      files.push(full);
    }
  };
  walk(workspace);
  return { files: files.sort(), skipped };
}

function scanLine(line, relFile, lineNo) {
  const findings = [];
  const trimmed = line.trim();
  const category = categoryOfPath(relFile);
  const push = (rule, severity, extra = {}) => findings.push({ rule, severity, category, file: relFile, line: lineNo, ...extra });
  const isComment = /^(?:\/\/|\/\*|\*|#|<!--|--\s)/.test(trimmed);

  // 1) 私钥头：即使在注释/文档中也阻断；占位符 REDACTED 行不匹配完整头
  if (/-----BEGIN (?:RSA |EC |OPENSSH |DSA |ENCRYPTED |PGP )?PRIVATE KEY-----/.test(line)) {
    push(RULES.PRIVATE_KEY, 'critical', { preview: 'PRIVATE KEY block header' });
    return findings;
  }

  // 2) 历史管理员默认口令字面量（任意文本位置，注释也检查，避免文档泄露）
  if (LEGACY_ADMIN_DEFAULT_RE.test(line)) {
    push(RULES.WEAK_DEFAULT_PW, 'high', { preview: maskPreview(LEGACY_ADMIN_DEFAULT) });
  }

  // R31: 注释/Markdown/Shell/YAML 注释中的 Token、PostgreSQL URI 与凭据赋值同样必须检查，
  // 不得因为 isComment 直接跳过后续规则。

  // 3) 供应商令牌/JWT 字面量
  for (const re of PROVIDER_TOKEN_RES) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(line)) !== null) {
      if (isPlaceholder(m[0], { allowRepeatedToken: true })) continue;
      push(RULES.PROVIDER_TOKEN, 'critical', { preview: maskPreview(m[0]) });
      break;
    }
  }

  // 4) PostgreSQL 连接串中的明文口令
  const uriRe = /postgres(?:ql)?:\/\/[^\s:'"@/]+:([^@\s'"]+)@/gi;
  let um;
  while ((um = uriRe.exec(line)) !== null) {
    if (!isPlaceholder(um[1])) push(RULES.PG_URI, 'high', { preview: maskPreview(um[1]) });
  }

  // 4b) R34: 普通 HTTP(S) URL userinfo 中的明文口令（注释/文档/配置同样检查）
  const urlUserRe = /https?:\/\/[^\s:'"@/?#]+:([^@\s'"?#/]+)@/gi;
  let uum;
  while ((uum = urlUserRe.exec(line)) !== null) {
    if (!isPlaceholder(uum[1])) push(RULES.URL_USERINFO, 'high', { preview: maskPreview(uum[1]) });
  }

  // 4c) R34: URL 敏感 query 参数（password/token/api_key/secret 等）必须检出，占位符/变量引用放行
  const urlQueryRe = /[?&](?:password|passwd|pwd|secret|jwt_secret|api_key|apikey|access_token|auth_token|private_key|token)=([^&#\s'"`<>]+)/gi;
  let uqm;
  while ((uqm = urlQueryRe.exec(line)) !== null) {
    const rawQval = uqm[1];
    // Template/variable references are not literal secrets (e.g. ?token=${token} / ?token=$TOKEN).
    if (/^\s*(?:\$\{|\$[A-Za-z_]|%[A-Za-z_][A-Za-z0-9_]*%|\{\{)/.test(rawQval) || rawQval.includes('${')) continue;
    if (rawQval.length < 6) continue; // avoid short public route names such as ?apiKey=grid
    let qval = rawQval;
    try { qval = decodeURIComponent(rawQval); } catch (_) { /* keep raw */ }
    if (qval && qval.length >= 6 && !isPlaceholder(qval)) push(RULES.URL_QUERY_SECRET, 'high', { preview: maskPreview(qval) });
  }

  // 5) 引号包裹的凭据赋值（JS/TS/JSON/YAML/env/shell/SQL 等）
  const ciWorkflow = /^(?:ci-workflows-reference\/)?\.github\/workflows\//.test(relFile);
  const shouldSkipValue = (key, literal, { quoted = true, commentLine = false, relFile = '' } = {}) => {
    const upperKey = key.toUpperCase();
    const s = String(literal).trim();
    if (ciWorkflow && /^(?:postgres|hse_test_pw|test[-_].*|.*[-_]test[-_].*)$/i.test(s)) return true;
    // R33: never blanket-skip non-ASCII values on matched credential fields. Sensitive keys such as
    // DB_PASSWORD / JWT_SECRET / API_KEY / ACCESS_TOKEN / PRIVATE_KEY must be scanned even when the
    // literal contains Chinese, Japanese or other Unicode characters. Non-credential UI copy does
    // not match KEY_PATTERN and is therefore unaffected; strict env/placeholder rules still apply.
    // R34: never blanket-skip URL values on sensitive credential fields. A URL may carry
    // userinfo or a secret query parameter, or be embedded in DB_PASSWORD/API_KEY/JWT_SECRET
    // itself. Non-credential URL-like fields (e.g. API_BASE_URL/SERVICE_URL) are not matched
    // by KEY_PATTERN; for any matched non-sensitive key keep the URL exemption to avoid noise.
    const isSensitiveKey = /(?:SECRET|PRIVATE_KEY|JWT|API_KEY|APIKEY|ACCESS_TOKEN|AUTH_TOKEN|PASSWORD|PASSWD|TOKEN)/i.test(key);
    // R34-FIX01 WP-B: URL suffix must NOT override sensitive credential key detection.
    // A key like DB_PASSWORD_URL / API_KEY_URI / JWT_SECRET_ENDPOINT still gets scanned for
    // credential assignments (URL userinfo / sensitive query params are also handled globally).
    // Only a known non-credential token endpoint config keeps the ordinary URL exemption.
    const isAllowlistedUrlEndpointConfig = upperKey === 'WPS_TOKEN_URL';
    if (/^https?:\/\//i.test(s) && (!isSensitiveKey || isAllowlistedUrlEndpointConfig)) return true;
    if (isPlaceholder(s)) return true;
    if (s.toLowerCase() === key.toLowerCase()) return true;
    if (/^(?:ACCESS|REFRESH)_TOKEN_KEY$/.test(upperKey) && /^[a-z][a-z0-9_]*$/.test(s)) return true; // localStorage 键名
    if (upperKey === 'FS_APP_TOKEN' && /^[A-Za-z0-9]{16,}$/.test(s)) return true; // 飞书多维表格 base app_token：资源标识符（非认证密钥），认证密钥为 FS_APP_SECRET（仅 secret 注入）
    // R31: 不再把任意纯字母字符串当作普通单词跳过；只有非注释源码中未加引号的纯标识符
    // （如 const password = userPassword / { password: reqValue }）才作为变量引用处理。
    const sourceCodeRe = /\.(?:[cm]?[jt]sx?|vue|wxml|py|go|rs|java|php|rb)$/i;
    if (!quoted && !commentLine && sourceCodeRe.test(relFile) && /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(s)) return true;
    return false;
  };
  const isWeakDefault = (key, literal) => {
    if (ciWorkflow) return false;
    if (!/SECRET|JWT|PASSWORD|PASSWD|^pwd$/i.test(key)) return false;
    const s = String(literal).trim();
    if (s.toLowerCase() === key.toLowerCase()) return false; // 变量引用/同名字段
    if (/^[A-Z_][A-Z0-9_]*$/.test(s)) return false; // 常量变量名
    return WEAK_DEFAULT_VALUES.has(s.toLowerCase());
  };

  // 5a) process.env.X || 'fallback-literal' / ?? 'literal' 形式的硬编码兜底
  const fallbackRe = new RegExp(String.raw`(?:^|[^A-Za-z0-9_$:])['"]?(${KEY_PATTERN})['"]?\s*[:=][^;,\n}]*?(?:\|\||\?\?)\s*(['"\x60])([^'"\x60\n]{8,})\2`, 'g');
  let fm;
  while ((fm = fallbackRe.exec(line)) !== null) {
    const key = fm[1];
    const literal = fm[3];
    if (isWeakDefault(key, literal)) {
      push(RULES.WEAK_DEFAULT_CREDENTIAL, 'high', { variable: key, preview: maskPreview(literal) });
      continue;
    }
    if (shouldSkipValue(key, literal, { quoted: true, commentLine: isComment, relFile })) continue;
    push(RULES.CREDENTIAL_ASSIGN, 'high', { variable: key, preview: maskPreview(literal), context: 'fallback_literal' });
  }

  // 5b) 引号包裹的凭据赋值
  const quotedRe = new RegExp(String.raw`(?:^|[^A-Za-z0-9_$:])['"]?(${KEY_PATTERN})['"]?\s*[:=]\s*(['"\x60])([^'"\x60\n]{8,})\2`, 'g');
  let qm;
  while ((qm = quotedRe.exec(line)) !== null) {
    const key = qm[1];
    const literal = qm[3];
    if (isWeakDefault(key, literal)) {
      push(RULES.WEAK_DEFAULT_CREDENTIAL, 'high', { variable: key, preview: maskPreview(literal) });
      continue;
    }
    if (shouldSkipValue(key, literal, { quoted: true, commentLine: isComment, relFile })) continue;
    const isSecretKey = /SECRET|PRIVATE_KEY|JWT|API_KEY|APIKEY|TOKEN|PASSWORD|PASSWD/i.test(key);
    push(RULES.CREDENTIAL_ASSIGN, isSecretKey ? 'high' : 'medium', { variable: key, preview: maskPreview(literal) });
  }

  // 6) 无引号赋值（.env/YAML/compose/shell/PowerShell/注释文档等）
  // R33: stop unquoted values at common CJK prose punctuation so Chinese explanatory text
  // (e.g. `pwd=1）`) is not swallowed into a fake credential, while Unicode credential
  // literals without spaces remain scannable.
  const bareRe = new RegExp(String.raw`(?:^|[^A-Za-z0-9_$:])['"]?(${KEY_PATTERN})['"]?\s*[:=]\s*([^\s,#'"\x60，。；：、（）【】《》〈〉「」『』！？]{6,})`, 'g');
  let bm;
  while ((bm = bareRe.exec(line)) !== null) {
    const key = bm[1];
    const rawValue = bm[2];
    const value = rawValue.replace(/[;)]+$/, '');
    if (isWeakDefault(key, value)) {
      push(RULES.WEAK_DEFAULT_CREDENTIAL, 'high', { variable: key, preview: maskPreview(value) });
      continue;
    }
    if (shouldSkipValue(key, value, { quoted: false, commentLine: isComment, relFile })) continue;
    // R35 WP-A1/A2: only application source files may treat punctuation-heavy values as code
    // expressions. In .env/YAML/compose/shell config files an unquoted URL, template token or
    // ellipsis-bearing literal is data, not code, and must be scanned.
    // R35-FIX01 WP-A: documentation (Markdown/TXT/RST), comments and fenced code blocks are scanned
    // for real unquoted credentials; only precise pseudo-code syntax is exempted (never by file/extension).
    const bareSourceCodeRe = /\.(?:[cm]?[jt]sx?|vue|wxml|html?|py|go|rs|java|php|rb)$/i;
    if (isPseudoCodeValue(rawValue, { key, line }) || isPseudoCodeValue(value, { key, line })) continue;
    if (!isComment && bareSourceCodeRe.test(relFile) && !hasInvalidGenericPrefixValue(value, { key, line }) && /[()[\]{}.,+?:=&|!<>;\\/@?*^]/.test(value)) continue;
    if (/^\$\(|\$\{/.test(value)) continue; // shell command substitution / template expression
    if (/^\d+$/.test(value) && value.length < 6) continue;
    const isSecretKey = /SECRET|PRIVATE_KEY|JWT|API_KEY|APIKEY|TOKEN|PASSWORD|PASSWD/i.test(key);
    push(RULES.CREDENTIAL_ASSIGN, isSecretKey ? 'high' : 'medium', { variable: key, preview: maskPreview(value) });
  }

  return findings;
}

function scanTextContent(content, relFile) {
  const out = [];
  const lines = String(content).split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) out.push(...scanLine(lines[i], relFile, i + 1));
  return out;
}

function runScan(workspace) {
  const ws = path.resolve(workspace);
  if (!fs.existsSync(ws) || !fs.statSync(ws).isDirectory()) throw new Error(`workspace missing or not directory: ${workspace}`);
  const { files, skipped } = collectFiles(ws);
  const findings = [];
  const skippedLarge = [];
  const skippedBinary = [];
  let filesScanned = 0;
  let bytesScanned = 0;
  for (const full of files) {
    const rel = path.relative(ws, full).replace(/\\/g, '/');
    let stat;
    try { stat = fs.statSync(full); } catch (e) { throw new Error(`stat failed: ${rel}: ${e.message}`); }
    if (stat.size > 3 * 1024 * 1024) { skippedLarge.push(rel); continue; }
    let buf;
    try { buf = fs.readFileSync(full); } catch (e) { throw new Error(`read failed: ${rel}: ${e.message}`); }
    if (buf.includes(0)) { skippedBinary.push(rel); continue; }
    const content = buf.toString('utf8');
    if (!content || content.includes('\uFFFD\uFFFD')) { skippedBinary.push(rel); continue; }
    filesScanned++;
    bytesScanned += buf.length;
    findings.push(...scanTextContent(content, rel));
  }
  return {
    ok: findings.length === 0,
    generatedAt: new Date().toISOString(),
    scope: {
      workspace: ws,
      mode: 'full-workspace-text',
      excludedDirNames: [...EXCLUDED_DIR_NAMES].sort(),
      excludedFileNames: [...EXCLUDED_FILE_NAMES].sort(),
      excludedFileRegex: String(EXCLUDED_FILE_RE),
      extensions: [...TEXT_EXTENSIONS].sort(),
      selfExcluded: 'scripts/ci/secret-scan.mjs（扫描器自身实现）',
      filesConsidered: files.length,
      filesScanned,
      bytesScanned,
      skippedLarge,
      skippedBinaryCount: skippedBinary.length,
      skipped,
      excludesTestsDocsAcceptance: false,
      wholeRepoHistoryClaim: false,
    },
    summary: { findingsCount: findings.length },
    findings,
  };
}

function parseArgs(argv) {
  const opts = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--workspace') opts.workspace = argv[++i];
    else if (a.startsWith('--workspace=')) opts.workspace = a.slice('--workspace='.length);
    else if (a === '--out') opts.out = argv[++i];
    else if (a.startsWith('--out=')) opts.out = a.slice('--out='.length);
    else if (a === '--report') opts.report = argv[++i];
    else if (a.startsWith('--report=')) opts.report = a.slice('--report='.length);
    else throw new Error(`unknown argument: ${a}`);
  }
  return opts;
}

function formatResult(report) {
  if (report.ok) return 'No findings\n';
  const lines = [`FINDINGS_COUNT=${report.findings.length}`];
  for (const f of report.findings) {
    lines.push(`${f.file}:${f.line}: [${f.rule}] category=${f.category} severity=${f.severity} preview=${f.preview}`);
  }
  return lines.join('\n') + '\n';
}

function main() {
  try {
    const opts = parseArgs(process.argv.slice(2));
    if (!opts.workspace) throw new Error('--workspace is required');
    if (!opts.out) throw new Error('--out is required');
    const report = runScan(opts.workspace);
    try {
      if (opts.report) fs.writeFileSync(path.resolve(opts.report), JSON.stringify(report, null, 2) + '\n', 'utf8');
      fs.writeFileSync(path.resolve(opts.out), formatResult(report), 'utf8');
    } catch (e) {
      process.stderr.write(`SCAN_EXEC_ERROR: unable to write result file: ${e.message}\n`);
      process.exit(2);
    }
    if (report.ok) {
      process.stdout.write('OK: no hardcoded secrets detected (full workspace text scan)\n');
      process.exit(0);
    }
    process.stdout.write(`FINDINGS: ${report.findings.length} potential hardcoded secrets detected (redacted previews):\n`);
    process.stdout.write(formatResult(report));
    process.exit(1);
  } catch (e) {
    process.stderr.write(`SCAN_EXEC_ERROR: ${e && e.message ? e.message : String(e)}\n`);
    process.exit(2);
  }
}

main();