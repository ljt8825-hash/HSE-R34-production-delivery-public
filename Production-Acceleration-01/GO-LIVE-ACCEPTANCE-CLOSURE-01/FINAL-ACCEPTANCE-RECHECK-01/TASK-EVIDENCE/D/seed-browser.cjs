/**
 * RECHECK-C 浏览器 E2E 数据播种（独立可重复）。
 * 播种权威 hazards + 旧表哨兵行 + 管理员账号；数据保留供浏览器 E2E 读取，结束后由 cleanup-browser.cjs 清理。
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

const bcrypt = require(path.join(SERVER, 'node_modules/bcryptjs'));
const db = require(path.join(SERVER, 'config/db'));
const { pool } = db;

const RUN_ID = `RECHECKCB-${Date.now()}`;
const PWD = 'RecheckC@2026';

const SEED_HAZARDS = [
  { status: 'discovered', risk_level: '一般', hazard_date: '2027-01-01', deadline_days: 30, responsible_dept_id: 5, review_result: null },
  { status: 'processing', risk_level: '较大', hazard_date: '2027-01-01', deadline_days: 30, responsible_dept_id: 4, review_result: null },
  { status: 'pending_review', risk_level: '一般', hazard_date: '2026-12-20', deadline_days: 30, responsible_dept_id: null, review_result: 'pass' },
  { status: 'closed', risk_level: '重大', hazard_date: '2026-12-01', deadline_days: 15, responsible_dept_id: 7, review_result: 'pass' },
  { status: 'processing', risk_level: '一般', hazard_date: '2026-11-01', deadline_days: 10, responsible_dept_id: null, review_result: null },
  { status: 'discovered', risk_level: '一般', hazard_date: '2026-12-30', deadline_days: 30, responsible_dept_id: 8, review_result: 'fail' },
];

async function main() {
  await db.testConnection();
  // 防御性清掉本 RUN_ID 残留
  await pool.query(`DELETE FROM public.hazards WHERE description LIKE $1`, [`${RUN_ID}%`]);
  await pool.query(`DELETE FROM public.hazard_record WHERE hazard_code LIKE $1`, [`${RUN_ID}%`]);
  await pool.query(`DELETE FROM public.rectification_task WHERE task_code LIKE $1`, [`${RUN_ID}%`]);
  await pool.query(`DELETE FROM public.review_record WHERE review_code LIKE $1`, [`${RUN_ID}%`]);
  await pool.query(`DELETE FROM public.users WHERE username LIKE $1`, [`${RUN_ID}%`]);

  const hash = await bcrypt.hash(PWD, 10);
  await pool.query(
    `INSERT INTO public.users (username, password_hash, real_name, role, department, is_active, is_deleted)
     VALUES ($1,$2,$3,'admin','安环管理部',true,false)`,
    [`${RUN_ID}_admin`, hash, `${RUN_ID} 管理员`],
  );

  for (let i = 0; i < SEED_HAZARDS.length; i += 1) {
    const h = SEED_HAZARDS[i];
    await pool.query(
      `INSERT INTO public.hazards
        (description, status, risk_level, hazard_date, deadline_days, responsible_dept_id,
         review_result, submitter_name, submitter_dept, is_deleted)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,false)`,
      [`${RUN_ID} 隐患#${i + 1}`, h.status, h.risk_level, h.hazard_date, h.deadline_days, h.responsible_dept_id, h.review_result, `${RUN_ID}`, `${RUN_ID}`],
    );
  }

  // 旧表哨兵行
  const hrCodes = [`${RUN_ID}-hr1`, `${RUN_ID}-hr2`, `${RUN_ID}-hr3`, `${RUN_ID}-hr4`, `${RUN_ID}-hr5`];
  const hrStatuses = ['open', 'processing', 'open', 'discovered', 'open'];
  for (let i = 0; i < hrCodes.length; i += 1) {
    await pool.query(
      `INSERT INTO public.hazard_record
         (task_id, employee_id, hazard_level, hazard_category, description, responsible_id,
          deadline_date, status, review_status, is_closed, is_deleted, created_at, updated_at, hazard_code)
       VALUES (1,1,'一般','设施设备',$1,1,DATE '2026-12-31',$2,'pending',false,false,now(),now(),$3)`,
      [`${RUN_ID} 哨兵隐患#${i + 1}`, hrStatuses[i], hrCodes[i]],
    );
  }
  const rtCodes = [`${RUN_ID}-rt1`, `${RUN_ID}-rt2`, `${RUN_ID}-rt3`, `${RUN_ID}-rt4`];
  for (let i = 0; i < rtCodes.length; i += 1) {
    await pool.query(
      `INSERT INTO public.rectification_task
         (task_code, hazard_id, task_title, responsible_id, deadline_date, actual_completion_date, status, is_deleted)
       VALUES ($1,1,$2,1,DATE '2026-11-01',NULL,'pending',false)`,
      [rtCodes[i], `${RUN_ID} 整改${i + 1}`],
    );
  }
  const rrResults = ['pass', 'fail', 'pass', 'pass', 'fail', 'pass', 'pass'];
  for (let i = 0; i < rrResults.length; i += 1) {
    await pool.query(
      `INSERT INTO public.review_record
         (review_code, hazard_id, reviewer_id, review_date, review_result, created_by, is_deleted, created_at, updated_at)
       VALUES ($1,1,1,DATE '2026-12-31',$2,1,false,now(),now())`,
      [`${RUN_ID}-rr${i + 1}`, rrResults[i]],
    );
  }

  fs.writeFileSync(META, JSON.stringify({
    runId: RUN_ID, username: `${RUN_ID}_admin`, password: PWD,
    expect: { total: 6, open: 5, closed: 1, overdue: 1, orgAttributed: 4, orgUnattributed: 2, period2027: 2 },
  }, null, 2));
  console.log(`SEED OK runId=${RUN_ID} users=${RUN_ID}_admin`);
  await pool.end();
  process.exit(0);
}

main().catch((e) => { console.error('FATAL', e); process.exit(1); });
