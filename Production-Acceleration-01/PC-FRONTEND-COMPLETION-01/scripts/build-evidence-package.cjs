'use strict';
/**
 * Build sanitized public evidence package, MANIFEST/SHA256SUMS, and security scan.
 * Public copy only: redacts synthetic local test credentials/tokens/hashes. Local originals untouched.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const ROOT = 'F:/HSE-PC-FRONTEND-COMPLETION-01';
const PKG = `${ROOT}/EVIDENCE-PACKAGE`;
fs.rmSync(PKG, { recursive: true, force: true });
fs.mkdirSync(PKG, { recursive: true });
const docs = ['PC-FRONTEND-INVENTORY.md', 'PC-MODULE-INTERACTION-MATRIX.md', 'PC-BROWSER-E2E-REPORT.md', 'PC-MODULE-STATUS.md', 'PC-P0-P1-DEFECTS.md', 'PC-FIRST-RELEASE-SCOPE.md', 'FINAL-REPORT.md'];
const dirs = ['evidence', 'logs', 'scripts', 'screenshots', 'working'];
const TEXT_EXT = /\.(md|json|log|txt|cjs|js|mjs|ts|ps1|sh|csv|out|err|html)$/i;
const BIN_EXT = /\.(png|jpg|jpeg|gif|zip|ico|woff2?|pdf|xlsx)$/i;
const RULES = [
  [/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g, '[REDACTED_LOCAL_TEST_JWT]'],
  [/\$2[aby]\$\d\d\$[./A-Za-z0-9]{53}/g, '[REDACTED_TEST_BCRYPT_HASH]'],
  [/[REDACTED_LOCAL_TEST_PASSWORD]/g, '[REDACTED_LOCAL_TEST_PASSWORD]'],
  [/[REDACTED_LOCAL_PG_PLACEHOLDER]/g, '[REDACTED_LOCAL_PG_PLACEHOLDER]'],
  [/pcfe-local-synthetic-(?:refresh-)?jwt-secret-2027-not-prod|[REDACTED_LOCAL_SYNTHETIC_SECRET]/g, '[REDACTED_LOCAL_SYNTHETIC_SECRET]'],
  [/[REDACTED_LOCAL_TEST_PASSWORD]/g, '[REDACTED_LOCAL_TEST_PASSWORD]'],
];
const redactions = {};
function sanitize(content, ext) {
  let s = content; let n = 0;
  for (const [re, rep] of RULES) { const m = s.match(re); if (m) { n += m.length; s = s.replace(re, rep); redactions[re.source.slice(0, 38)] = (redactions[re.source.slice(0, 38)] || 0) + m.length; } }
  return { s, n };
}
const copied = [];
function copyFile(src, rel) {
  const dst = path.join(PKG, rel); fs.mkdirSync(path.dirname(dst), { recursive: true });
  const ext = path.extname(src);
  if (BIN_EXT.test(ext) || !TEXT_EXT.test(ext)) { fs.copyFileSync(src, dst); copied.push({ rel, sanitized: 0 }); return; }
  const raw = fs.readFileSync(src, 'utf8'); const { s, n } = sanitize(raw, ext);
  fs.writeFileSync(dst, s, 'utf8'); copied.push({ rel, sanitized: n });
}
for (const d of docs) copyFile(path.join(ROOT, d), d);
function walk(dir, base, fn) { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, e.name); if (e.isDirectory()) walk(p, base, fn); else fn(p, path.relative(base, p).replace(/\\/g, '/')); } }
for (const d of dirs) { const srcRoot = path.join(ROOT, d); if (!fs.existsSync(srcRoot)) continue; walk(srcRoot, ROOT, (p, rel) => copyFile(p, rel)); }
// ensure no zip inside
function sha256(buf) { return crypto.createHash('sha256').update(buf).digest('hex'); }
const all = [];
walk(PKG, PKG, (p, rel) => { if (rel === 'SHA256SUMS' || rel === 'MANIFEST.json') return; const b = fs.readFileSync(p); all.push({ path: rel, size: b.length, sha256: sha256(b) }); });
all.sort((a, b) => a.path.localeCompare(b.path));
const manifest = { task: 'HSE-PC-FRONTEND-COMPLETION-01', baseline: { repo: 'ljt8825-hash/HSE', branch: 'integration/hse-go-live-acceleration-03', head: '6a8889649e1d0484aa800010bfd473417ada8596', tree: '75ae5b66c65ed1cd53a1af283094761b604ee0b4', parent: 'f1517b8996484d9effd83282116a7981562f5d5e' }, generatedAt: new Date().toISOString(), fileCount: all.length, totalBytes: all.reduce((n, x) => n + x.size, 0), redactionRules: 'Synthetic local test password / local PG placeholder / synthetic JWT secrets / JWT literals / test bcrypt hashes replaced in public copy only', redactions, files: all };
fs.writeFileSync(path.join(PKG, 'MANIFEST.json'), JSON.stringify(manifest, null, 2));
fs.writeFileSync(path.join(PKG, 'SHA256SUMS'), all.map((x) => `${x.sha256}  ${x.path}`).join('\n') + '\n');
// security scan
const patterns = [
  { id: 'private-key-block', re: /-----BEGIN (?:RSA |EC |OPENSSH |DSA |ENCRYPTED )?PRIVATE KEY-----/g },
  { id: 'github-token', re: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/g },
  { id: 'github-fine-grained-pat', re: /\bgithub_pat_[A-Za-z0-9_]{20,}\b/g },
  { id: 'aws-access-key', re: /\bAKIA[0-9A-Z]{16}\b/g },
  { id: 'openai-style-key', re: /\bsk-(?:proj-)?[A-Za-z0-9_-]{20,}\b/g },
  { id: 'slack-token', re: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g },
  { id: 'jwt-literal', re: /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g },
  { id: 'bcrypt-hash', re: /\$2[aby]\$\d\d\$[./A-Za-z0-9]{53}/g },
  { id: 'test-password-residual', re: /[REDACTED_LOCAL_TEST_PASSWORD]|[REDACTED_LOCAL_TEST_PASSWORD]|[REDACTED_LOCAL_PG_PLACEHOLDER]/g },
  { id: 'synthetic-jwt-secret-residual', re: /pcfe-local-synthetic-(?:refresh-)?jwt-secret/g },
  { id: 'private-credential-assignment', re: /(?:password|passwd|secret|token|api[_-]?key)\s*[:=]\s*['"]?[^\s'"`$<>{}]{8,}/gi },
];
const findings = [];
for (const f of all) {
  if (BIN_EXT.test(f.path) || f.size > 3_000_000) continue;
  let txt; try { txt = fs.readFileSync(path.join(PKG, f.path), 'utf8'); } catch { continue; }
  for (const p of patterns) {
    p.re.lastIndex = 0; let m;
    while ((m = p.re.exec(txt)) !== null) {
      const line = txt.slice(0, m.index).split(/\r?\n/).length;
      findings.push({ file: f.path, line, pattern: p.id, preview: txt.slice(Math.max(0, m.index - 35), Math.min(txt.length, m.index + m[0].length + 35)).replace(/\s+/g, ' ').slice(0, 160) });
      if (findings.length > 300) break;
    }
  }
}
const scan = { scannedAt: new Date().toISOString(), scannedFiles: all.length, scannedTextFiles: all.filter((f) => !BIN_EXT.test(f.path)).length, patterns: patterns.map((p) => p.id), findingCount: findings.length, findings, notes: ['Public copy only; synthetic local test credentials/tokens/test bcrypt hashes redacted.', 'No production data, production credentials, or real personal data intentionally included.', 'Screenshots contain only local synthetic test UI; no production pages.'] };
fs.writeFileSync(path.join(PKG, 'evidence/SECURITY_SCAN.json'), JSON.stringify(scan, null, 2));
// Re-finalize SHA256SUMS + MANIFEST to include SECURITY_SCAN.json itself.
const all2 = [];
walk(PKG, PKG, (p, rel) => { if (rel === 'SHA256SUMS' || rel === 'MANIFEST.json') return; const b = fs.readFileSync(p); all2.push({ path: rel, size: b.length, sha256: sha256(b) }); });
all2.sort((a, b) => a.path.localeCompare(b.path));
manifest.fileCount = all2.length; manifest.totalBytes = all2.reduce((n, x) => n + x.size, 0); manifest.files = all2;
fs.writeFileSync(path.join(PKG, 'MANIFEST.json'), JSON.stringify(manifest, null, 2));
fs.writeFileSync(path.join(PKG, 'SHA256SUMS'), all2.map((x) => `${x.sha256}  ${x.path}`).join('\n') + '\n');
console.log(JSON.stringify({ fileCount: all.length, totalBytes: manifest.totalBytes, redactions, sanitizedFiles: copied.filter((x) => x.sanitized).length, findingCount: findings.length, byPattern: findings.reduce((a, f) => { a[f.pattern] = (a[f.pattern] || 0) + 1; return a; }, {}) }, null, 2));
if (findings.length) console.log(JSON.stringify(findings.slice(0, 20), null, 2));
