'use strict';
// WP-F: generates a LOCAL, PRIVATE redaction patch for the six out-of-scope public evidence files.
// It contains no credential literals. The generated .patch will contain original lines in diff context,
// therefore it MUST remain private and MUST NOT be uploaded to the public evidence repository.
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const repoRoot = process.env.FIX02_PUBLIC_REPO;
const outPatch = process.env.FIX02_PRIVATE_PATCH;
if (!repoRoot || !outPatch) { console.error('Set FIX02_PUBLIC_REPO and FIX02_PRIVATE_PATCH (private path)'); process.exit(2); }
const jsFiles = [
  'SPRINT10-FIX01/evidence/browser/browser-login-test.cjs',
  'SPRINT10-FIX01/evidence/browser/browser-manager-test.cjs',
  'SPRINT10-FIX01/evidence/browser/browser-routes-test.cjs',
  'SPRINT10-FIX02/evidence/browser-e2e.cjs'
];
const mdFiles = [
  'SPRINT10-FIX02/PC-BROWSER-E2E-REPORT.md',
  'Sprint-12/HSE-SPRINT12-PRODUCTION-CANDIDATE/SPRINT12-PC-FINAL-E2E.md'
];
for (const rel of jsFiles) {
  const p = path.join(repoRoot, rel); let s = fs.readFileSync(p, 'utf8');
  // Replace login(page, '<user>', '<password>') and fill(..., '<password>') literals with runtime env variable names.
  s = s.replace(/login\(page,\s*'(?:[^'\\]|\\.)*',\s*'(?:[^'\\]|\\.)*'/g, "login(page, process.env.FIX02_TEST_USER || '', process.env.FIX02_TEST_PASSWORD || ''");
  s = s.replace(/page\.fill\(([^,]+),\s*'(?:[^'\\]|\\.)*'\)/g, "page.fill($1, process.env.FIX02_TEST_PASSWORD || '')");
  fs.writeFileSync(p, s);
}
for (const rel of mdFiles) {
  const p = path.join(repoRoot, rel); let s = fs.readFileSync(p, 'utf8');
  // Replace backticked credential-like tokens next to login/password context and known 8+ char quoted tokens on credential lines.
  s = s.replace(/((?:登录账号|账号|密码|password)[^\n]*)/gi, (line) => line.replace(/`[^`\n]+`/g, '`<TEST_CREDENTIAL_REDACTED>`'));
  s = s.replace(/admin1234?/g, '<TEST_CREDENTIAL_REDACTED>');
  fs.writeFileSync(p, s);
}
const diff = execFileSync('git', ['-C', repoRoot, 'diff', '--no-color', '--', ...jsFiles, ...mdFiles], { encoding: 'utf8', maxBuffer: 20 * 1024 * 1024 });
fs.mkdirSync(path.dirname(outPatch), { recursive: true });
fs.writeFileSync(outPatch, diff);
console.log('PRIVATE_PATCH_WRITTEN', 'bytes=' + Buffer.byteLength(diff), 'files=' + (jsFiles.length + mdFiles.length));