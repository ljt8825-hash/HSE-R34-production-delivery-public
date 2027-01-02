/**
 * RECHECK-C 浏览器 E2E 数据清理：按 RUN_ID 精确删除播种数据并确认残留 0。
 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const SERVER = 'F:/hse-production-acceleration-03/worktrees/go-live-acceleration-03/server';
const META = 'F:/HSE-GO-LIVE-FINAL-ACCEPTANCE-RECHECK-01/working/final-c/logs/seed-browser.json';

process.env.NODE_ENV = 'test';
process.env.DB_HOST = '127.0.0.1';
process.env.DB_PORT = '55437';
process.env.DB_USER = 'postgres';
process.env.DB_NAME = 'test_recheck_c_01';
process.env.DB_PASSWORD = 'local-trust-nonempty-placeholder';

const db = require(path.join(SERVER, 'config/db'));
const { pool } = db;

async function main() {
  await db.testConnection();
  const meta = fs.existsSync(META) ? JSON.parse(fs.readFileSync(META, 'utf8')) : null;
  const runId = meta?.runId || 'RECHECKCB-%';
  await pool.query(`DELETE FROM public.hazards WHERE description LIKE $1 OR submitter_name LIKE $1`, [`${runId}%`]);
  await pool.query(`DELETE FROM public.hazard_record WHERE hazard_code LIKE $1`, [`${runId}%`]);
  await pool.query(`DELETE FROM public.rectification_task WHERE task_code LIKE $1`, [`${runId}%`]);
  await pool.query(`DELETE FROM public.review_record WHERE review_code LIKE $1`, [`${runId}%`]);
  await pool.query(`DELETE FROM public.users WHERE username LIKE $1`, [`${runId}%`]);

  const [h, hr, rt, rr, u] = await Promise.all([
    pool.query(`SELECT count(*) n FROM public.hazards WHERE description LIKE $1`, [`${runId}%`]),
    pool.query(`SELECT count(*) n FROM public.hazard_record WHERE hazard_code LIKE $1`, [`${runId}%`]),
    pool.query(`SELECT count(*) n FROM public.rectification_task WHERE task_code LIKE $1`, [`${runId}%`]),
    pool.query(`SELECT count(*) n FROM public.review_record WHERE review_code LIKE $1`, [`${runId}%`]),
    pool.query(`SELECT count(*) n FROM public.users WHERE username LIKE $1`, [`${runId}%`]),
  ]);
  const residual = {
    hazards: Number(h.rows[0].n), hazardRecord: Number(hr.rows[0].n),
    rectification: Number(rt.rows[0].n), reviewRecord: Number(rr.rows[0].n), users: Number(u.rows[0].n),
  };
  console.log('CLEANUP residual=' + JSON.stringify(residual));
  fs.writeFileSync('F:/HSE-GO-LIVE-FINAL-ACCEPTANCE-RECHECK-01/working/final-c/logs/cleanup-browser.json', JSON.stringify({ runId: runId, residual }, null, 2));
  await pool.end();
  process.exit(residual.hazards === 0 && residual.hazardRecord === 0 && residual.rectification === 0 && residual.reviewRecord === 0 && residual.users === 0 ? 0 : 1);
}

main().catch((e) => { console.error('FATAL', e); process.exit(1); });
