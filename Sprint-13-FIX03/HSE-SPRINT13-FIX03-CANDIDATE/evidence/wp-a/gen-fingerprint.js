'use strict';
// 由隔离库终态生成 db-fingerprint.txt（FIX03 WP-A）
process.env.DB_HOST = '127.0.0.1';
process.env.DB_PORT = '55435';
process.env.DB_USER = 'postgres';
process.env.DB_NAME = 'test_hse_fix03_wpa';
process.env.DB_DATABASE = 'test_hse_fix03_wpa';
process.env.DB_PASSWORD = '[REDACTED_SYNTHETIC_TEST_VALUE]';
const path = require('path');
const fs = require('fs');
const { pool } = require('F:/hse-sprint13-fix03-gate/worktrees/wp-a/server/config/db');

async function main() {
  const q = (s) => pool.query(s).then((r) => r.rows);
  const [ded, ev, tgt, score, detail, audit, chain] = await Promise.all([
    q('SELECT count(*) n FROM hse_assessment_deduction'),
    q('SELECT count(*) n FROM hse_assessment_event_log'),
    q('SELECT count(*) n FROM hse_assessment_target'),
    q('SELECT count(*) n FROM hse_assessment_score'),
    q('SELECT count(*) n FROM hse_assessment_score_detail'),
    q('SELECT count(*) n FROM hse_assessment_audit_log'),
    q('SELECT count(*) n FROM hse_responsibility_chain'),
  ]);
  const breakdown = await q(`SELECT cycle_id, deduction_source, review_status, count(*) n
    FROM hse_assessment_deduction GROUP BY 1,2,3 ORDER BY 1,2,3`);
  const audits = await q(`SELECT id, operation_type, operator_id, operator_name, operator_role
    FROM hse_assessment_audit_log ORDER BY id`);

  const lines = [];
  lines.push('FIX03 WP-A 隔离库终态指纹（库 test_hse_fix03_wpa @ 127.0.0.1:55435）');
  lines.push(`生成时间: ${new Date().toISOString()}`);
  lines.push('');
  lines.push(`hse_assessment_deduction = ${ded[0].n}`);
  lines.push(`hse_assessment_event_log = ${ev[0].n}`);
  lines.push(`hse_assessment_target = ${tgt[0].n}`);
  lines.push(`hse_assessment_score = ${score[0].n}`);
  lines.push(`hse_assessment_score_detail = ${detail[0].n}`);
  lines.push(`hse_assessment_audit_log = ${audit[0].n}`);
  lines.push(`hse_responsibility_chain = ${chain[0].n}`);
  lines.push('');
  lines.push('扣分行明细（cycle_id / source / status）:');
  for (const b of breakdown) lines.push(`${b.cycle_id} | ${b.deduction_source} | ${b.review_status} | n=${b.n}`);
  lines.push('');
  lines.push('审计记录:');
  for (const a of audits) lines.push(`${a.id} | ${a.operation_type} | op=${a.operator_id} | ${a.operator_name} | ${a.operator_role}`);
  fs.writeFileSync(path.join(__dirname, 'db-fingerprint.txt'), lines.join('\n') + '\n');
  console.log(lines.join('\n'));
  await pool.end();
}
main().catch((e) => { console.error(e); process.exit(1); });
