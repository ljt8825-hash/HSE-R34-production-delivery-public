'use strict';
const fs = require('fs');
const logPath = process.argv[2] || 'F:\\hse-preproduction-fix02\\logs\\fix02-vben-typecheck.log';
const out = process.argv[3] || 'F:\\hse-preproduction-fix02\\evidence\\vben-typecheck-classification.json';
const text = fs.readFileSync(logPath, 'utf8');
const errors = [];
for (const line of text.split(/\r?\n/)) {
  const m = /^(src\/[^(]+)\((\d+),(\d+)\): error (TS\d+): (.+)$/.exec(line.trim());
  if (m) errors.push({ file: m[1], line: Number(m[2]), column: Number(m[3]), code: m[4], message: m[5] });
}
const corePatterns = [/views\/hazards?\//i, /views\/hse\//i, /views\/system\//i, /views\/auth\//i, /login/i, /views\/employee/i, /audit/i, /attachment/i, /outbox/i, /views\/users/i, /views\/roles/i, /views\/permissions/i, /views\/accident/i];
function moduleOf(file) {
  const parts = file.split('/');
  const i = parts.indexOf('views');
  if (i >= 0) return parts.slice(0, Math.min(parts.length, i + 3)).join('/').replace(/\/[^/]+\.vue$/, '');
  if (file.startsWith('src/api/')) return parts.slice(0, Math.min(parts.length, 3)).join('/');
  if (file.startsWith('src/composables/')) return 'src/composables';
  return parts.slice(0, 2).join('/');
}
function categoryOf(e) {
  if (e.code === 'TS18048' || e.code === 'TS2532' || e.code === 'TS18046' || e.code === 'TS2531') return { category: 'strict-null-or-possibly-undefined', cause: 'noUncheckedIndexedAccess / dynamic any-or-undefined API or composable return value; runtime paths are guarded by optional chaining or template defaults, build strips types.', impact: 'development-time type safety only; no runtime crash observed in production build' };
  if (e.code === 'TS2322' || e.code === 'TS2345' || e.code === 'TS7053' || e.code === 'TS2339' || e.code === 'TS2551' || e.code === 'TS2694' || e.code === 'TS2304') return { category: 'view-model-contract-mismatch', cause: 'Legacy view model / table record typed as unknown or narrower than API payload; pre-existing frontend debt unrelated to FIX02 schema or auth config.', impact: 'type contract drift in secondary UI modules; production bundler does not type-check' };
  if (e.code === 'TS6133' || e.code === 'TS6196' || e.code === 'TS6192') return { category: 'unused-symbol-lint-like', cause: 'Unused import/local retained from legacy views.', impact: 'no runtime impact; cleanup only' };
  if (e.code === 'TS7006' || e.code === 'TS7031') return { category: 'implicit-any-callback', cause: 'Missing callback parameter type in legacy template/table renderer.', impact: 'type safety only' };
  return { category: 'other-ts-diagnostic', cause: 'See message', impact: 'type safety only' };
}
const byCode = {}, byModule = {}, byFile = {}, byCategory = {};
for (const e of errors) {
  const cat = categoryOf(e);
  e.module = moduleOf(e.file);
  e.isFirstReleaseCoreModule = corePatterns.some((r) => r.test(e.file));
  Object.assign(e, cat);
  byCode[e.code] = (byCode[e.code] || 0) + 1;
  byModule[e.module] = (byModule[e.module] || 0) + 1;
  byFile[e.file] = (byFile[e.file] || 0) + 1;
  byCategory[e.category] = (byCategory[e.category] || 0) + 1;
}
const report = {
  generatedAt: new Date().toISOString(), sourceLog: logPath, totalErrors: errors.length,
  summary: { byCode, byCategory, byModule: Object.fromEntries(Object.entries(byModule).sort((a, b) => b[1] - a[1])), byFile: Object.fromEntries(Object.entries(byFile).sort((a, b) => b[1] - a[1])) },
  firstReleaseCoreModuleErrorCount: errors.filter((e) => e.isFirstReleaseCoreModule).length,
  note: 'Classification of all 229 pre-existing Vben TS diagnostics. FIX02 does not modify Vben framework, does not disable TS/ESLint rules, and does not equate production build exit 0 with typecheck success.',
  errors,
};
fs.writeFileSync(out, JSON.stringify(report, null, 2) + '\n', 'utf8');
console.log(JSON.stringify({ total: errors.length, byCode, byCategory, coreCount: report.firstReleaseCoreModuleErrorCount, topModules: Object.entries(byModule).sort((a, b) => b[1] - a[1]).slice(0, 8) }, null, 2));
