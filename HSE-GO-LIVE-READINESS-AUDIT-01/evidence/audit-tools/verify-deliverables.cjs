'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const PKG = 'F:/hse-go-live-readiness-audit-01';
const REPO = 'F:/hse-preproduction-fix07/worktrees/security-fix02';
const checks = [];
const add = (id, ok, detail) => checks.push({ id, ok: !!ok, detail });
const mustExist = (rel, minBytes = 1) => { const p = path.join(PKG, rel); return fs.existsSync(p) && fs.statSync(p).size >= minBytes; };
const required = ['HSE-GO-LIVE-READINESS-AUDIT-01.md','frontend-module-matrix.csv','module-api-dataflow-matrix.csv','miniprogram-audit-matrix.csv','dual-base-audit-matrix.csv','production-blockers.csv','parallel-remediation-plan.csv','audit-summary.json'];
for (const f of required) add('FILE_' + f, mustExist(f, 50), f);
const rawRequired = ['00-baseline-check','00b-remote-baseline','01-pc-route-inventory','02-architecture-scan','03-deploy-template-validation','05-build-deliverables'];
for (const b of rawRequired) {
  add('RAW_LOG_' + b, mustExist('evidence/raw/' + b + '.log', 1), b + '.log');
  const ep = path.join(PKG, 'evidence/raw', b + '.exit');
  const code = fs.existsSync(ep) ? fs.readFileSync(ep, 'utf8').trim() : 'MISSING';
  add('RAW_EXIT0_' + b, code === '0', 'exit=' + code);
}
function parseCsv(file) {
  const text = fs.readFileSync(path.join(PKG, file), 'utf8').replace(/^\uFEFF/, '');
  const rows = []; let row = [], cur = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i+1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(cur); cur = ''; }
    else if (c === '\n') { row.push(cur.replace(/\r$/, '')); rows.push(row); row = []; cur = ''; }
    else cur += c;
  }
  if (cur.length || row.length) { row.push(cur.replace(/\r$/, '')); rows.push(row); }
  const header = rows.shift();
  return rows.filter(r => r.some(x => x !== '')).map(r => Object.fromEntries(header.map((h, i) => [h, r[i] ?? ''])));
}
const fe = parseCsv('frontend-module-matrix.csv');
const df = parseCsv('module-api-dataflow-matrix.csv');
const mp = parseCsv('miniprogram-audit-matrix.csv');
const db = parseCsv('dual-base-audit-matrix.csv');
const pb = parseCsv('production-blockers.csv');
const pl = parseCsv('parallel-remediation-plan.csv');
const allowed = new Set(['PASS','PASS_WITH_GAPS','FAIL','NOT_TESTED']);
add('FE_ROWS_123', fe.length === 123, 'rows=' + fe.length);
add('FE_STATUS_VALID', fe.every(r => allowed.has(r.status)), 'invalid=' + fe.filter(r => !allowed.has(r.status)).length);
add('DF_ROWS_22', df.length === 22, 'rows=' + df.length);
add('DF_STATUS_VALID', df.every(r => allowed.has(r.status)), 'invalid=' + df.filter(r => !allowed.has(r.status)).length);
add('MP_ROWS_60', mp.length === 60, 'rows=' + mp.length);
add('MP_STATUS_VALID', mp.every(r => allowed.has(r.status)), 'invalid=' + mp.filter(r => !allowed.has(r.status)).length);
const mpCur = mp.filter(r => r.variant === 'current_root');
add('MP_CURRENT_30', mpCur.length === 30, 'rows=' + mpCur.length);
add('MP_CURRENT_ALL_NOT_TESTED', mpCur.every(r => r.status === 'NOT_TESTED'), 'statuses=' + [...new Set(mpCur.map(r => r.status))].join('|'));
add('MP_ALL_DEVICE_NOT_TESTED', mp.every(r => r.device_test === 'NOT_TESTED'), 'bad=' + mp.filter(r => r.device_test !== 'NOT_TESTED').length);
add('MP_PRE02_LEGACY_PRESENT', mp.filter(r => r.variant === 'preproduction_02_snapshot' && r.old_api_status === 'HAS_OLD_API').length > 0, 'legacyRows=' + mp.filter(r => r.variant === 'preproduction_02_snapshot' && r.old_api_status === 'HAS_OLD_API').length);
add('MP_CURRENT_NO_OLD_API', mpCur.every(r => r.old_api_status === 'NONE'), 'bad=' + mpCur.filter(r => r.old_api_status !== 'NONE').length);
add('MP_NO_FEISHU_OR_PG', mp.every(r => r.feishu_direct_write === 'NO' && r.pg_direct === 'NO'), 'bad=' + mp.filter(r => r.feishu_direct_write !== 'NO' || r.pg_direct !== 'NO').length);
add('DB_ROWS_14', db.length === 14, 'rows=' + db.length);
add('DB_STATUS_VALID', db.every(r => allowed.has(r.status)), 'invalid=' + db.filter(r => !allowed.has(r.status)).length);
add('PB_ROWS_15', pb.length === 15, 'rows=' + pb.length);
add('PB_P0_10', pb.filter(r => r.priority === 'P0').length === 10, 'p0=' + pb.filter(r => r.priority === 'P0').length);
add('PL_ROWS_16', pl.length === 16, 'rows=' + pl.length);
const sum = JSON.parse(fs.readFileSync(path.join(PKG, 'audit-summary.json'), 'utf8'));
const st = sum.statuses || {};
add('SUMMARY_FINAL_STATE', st.FINAL_STATE === 'COMPLETED — WAITING FOR CHATGPT INDEPENDENT ACCEPTANCE', st.FINAL_STATE || '');
add('SUMMARY_GO_LIVE_NO_GO', st.GO_LIVE_DECISION === 'NO_GO', st.GO_LIVE_DECISION || '');
add('SUMMARY_STATUS_FIELDS', ['TECHNICAL_STATUS','FRONTEND_STATUS','MODULE_INTERACTION_STATUS','MINIPROGRAM_STATUS','DUAL_BASE_STATUS','LEGACY_H5_STATUS','PRODUCTION_STATUS','GO_LIVE_DECISION'].every(k => typeof st[k] === 'string' && st[k].length > 0), JSON.stringify(st));
add('SUMMARY_NO_READY_CLAIM', !['PRODUCTION_READY','READY_FOR_PRODUCTION_RELEASE','GO'].includes(st.PRODUCTION_STATUS) && st.PRODUCTION_STATUS === 'FAIL', 'PRODUCTION_STATUS=' + st.PRODUCTION_STATUS);
add('SUMMARY_FRONTEND_NOT_COMPLETE', sum.answers && sum.answers.frontend_all_complete === false && sum.answers.every_module_interaction_complete === false, JSON.stringify(sum.answers || {}));
const report = fs.readFileSync(path.join(PKG, 'HSE-GO-LIVE-READINESS-AUDIT-01.md'), 'utf8');
for (const k of ['TECHNICAL_STATUS','FRONTEND_STATUS','MODULE_INTERACTION_STATUS','MINIPROGRAM_STATUS','DUAL_BASE_STATUS','LEGACY_H5_STATUS','PRODUCTION_STATUS','GO_LIVE_DECISION']) add('REPORT_FIELD_' + k, report.includes(k), k);
add('REPORT_FINAL_STATE', report.includes('COMPLETED — WAITING FOR CHATGPT INDEPENDENT ACCEPTANCE'), 'final state present');
add('REPORT_NO_GO', report.includes('GO_LIVE_DECISION') && report.includes('NO_GO'), 'NO_GO present');
add('REPORT_DEMO_DATA_P0', report.includes('/api/demo-data') && report.includes('P0'), 'demo-data P0');
add('REPORT_FIX02_NOT_REOPENED', report.includes('FIX02') && report.includes('不得重复开发'), 'FIX02 completed note');
const status = execFileSync('git', ['-C', REPO, 'status', '--porcelain'], { encoding: 'utf8' }).trim();
const tree = execFileSync('git', ['-C', REPO, 'rev-parse', 'HEAD^{tree}'], { encoding: 'utf8' }).trim();
add('SOURCE_WORKTREE_CLEAN', status === '', status === '' ? 'clean' : status.slice(0, 200));
add('SOURCE_TREE_FIXED', tree === '24690aa7f48caaaeceebdd52dea24482f71c2c00', tree);
const failed = checks.filter(c => !c.ok);
console.log(JSON.stringify({ schema: 'hse.go-live-readiness-audit-01.deliverable-verification.v1', passed: failed.length === 0, total: checks.length, failed: failed.length, failedChecks: failed, checks }, null, 2));
process.exit(failed.length ? 1 : 0);
