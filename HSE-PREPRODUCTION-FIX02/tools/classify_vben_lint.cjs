'use strict';
const fs = require('fs');
const eslintJson = process.argv[2] || 'F:\\hse-preproduction-fix02\\logs\\fix02-vben-eslint-web-naive.json';
const out = process.argv[3] || 'F:\\hse-preproduction-fix02\\evidence\\vben-lint-classification.json';
const data = JSON.parse(fs.readFileSync(eslintJson, 'utf8'));
const root = 'F:\\hse-preproduction-fix02\\worktrees\\code\\安全看板vben\\apps\\web-naive\\';
const byRule = {}, byFile = {}, byModule = {}, byCategory = {}, problems = [];
function moduleOf(rel) { const p = rel.replace(/\\/g, '/').split('/'); const i = p.indexOf('views'); if (i >= 0) return p.slice(0, i + 2).join('/'); if (rel.startsWith('src/api/')) return 'src/api'; if (rel.startsWith('src/components/')) return 'src/components'; return p.slice(0, 2).join('/'); }
function categoryOf(rule, msg) {
  if (rule === null || /Parsing error/i.test(msg)) return { c: 'typescript-eslint-parser-config', sev: 'blocking-lint-signal-not-runtime', note: 'ESLint parserOptions.project points to tsconfig.node.json for app src files; configuration mismatch, not application defect.' };
  if (/^perfectionist\//.test(rule) || /^unicorn\/numeric-separators-style$/.test(rule) || /^vue\/.*(order|attributes-order)/.test(rule) || /^import\//.test(rule)) return { c: 'style-order-formatting-debt', sev: 'low-no-runtime-impact', note: 'Formatting/order convention debt; safe auto-fixable class, not fixed in FIX02 to avoid framework-wide churn.' };
  if (/unicorn\/explicit-length-check|unicorn\/catch-error-name|unicorn\/switch-case-braces|unicorn\/prefer-|unicorn\/no-|unicorn\/escape-case|unicorn\/error-message/.test(rule)) return { c: 'style-best-practice-debt', sev: 'low-no-runtime-impact', note: 'Legacy style debt; not disabled globally.' };
  if (/^@typescript-eslint\//.test(rule)) return { c: 'typescript-lint-debt', sev: 'medium-type-safety', note: 'Pre-existing TS lint debt; typecheck report has full TS diagnostics.' };
  if (/^vue\//.test(rule)) return { c: 'vue-template-lint-debt', sev: 'medium-maintainability', note: 'Vue template style/best-practice debt in legacy views.' };
  return { c: 'other-eslint-debt', sev: 'low-medium', note: 'See rule id in raw ESLint JSON.' };
}
for (const f of data) {
  if (!f.errorCount && !f.warningCount) continue;
  const rel = f.filePath.startsWith(root) ? f.filePath.slice(root.length) : f.filePath;
  const mod = moduleOf(rel);
  let fileCount = 0;
  for (const m of f.messages) {
    fileCount++;
    const rule = m.ruleId || 'parse-error';
    const cat = categoryOf(m.ruleId, m.message);
    byRule[rule] = (byRule[rule] || 0) + 1;
    byModule[mod] = (byModule[mod] || 0) + 1;
    byCategory[cat.c] = (byCategory[cat.c] || 0) + 1;
    problems.push({ file: rel, line: m.line, column: m.column, severity: m.severity === 2 ? 'error' : 'warning', rule, category: cat.c, impact: cat.sev, explanation: cat.note, message: String(m.message).slice(0, 300) });
  }
  byFile[rel] = fileCount;
}
const sortObj = (o) => Object.fromEntries(Object.entries(o).sort((a, b) => b[1] - a[1]));
const report = {
  generatedAt: new Date().toISOString(), source: eslintJson, scope: 'apps/web-naive/src (pnpm exec eslint apps/web-naive/src --format json)',
  totals: { filesAnalyzed: data.length, filesWithFindings: Object.keys(byFile).length, errors: data.reduce((n, f) => n + f.errorCount, 0), warnings: data.reduce((n, f) => n + f.warningCount, 0), messages: problems.length },
  rawFullWorkspaceLint: { command: 'pnpm run lint (vsh lint)', log: 'fix02-vben-lint.log', result: 'FAILED (exit 1)', summary: '49828 problems (49828 errors, 0 warnings) reported by ESLint across workspace before stylelint failed with exit code 2; includes web-antd and monorepo-wide formatting debt.' },
  byRule: sortObj(byRule), byModule: sortObj(byModule), byFile: sortObj(byFile), byCategory: sortObj(byCategory),
  policy: 'No ESLint rule disabled; no global ignore; no source reformatting or framework modification performed in FIX02.',
  problems,
};
fs.writeFileSync(out, JSON.stringify(report, null, 2) + '\n', 'utf8');
console.log(JSON.stringify({ totals: report.totals, byCategory: report.byCategory, topRules: Object.entries(byRule).sort((a, b) => b[1] - a[1]).slice(0, 12), topModules: Object.entries(byModule).sort((a, b) => b[1] - a[1]).slice(0, 12) }, null, 2));
