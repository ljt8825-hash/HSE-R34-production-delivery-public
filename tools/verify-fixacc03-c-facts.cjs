/**
 * FIX-ACCEPTANCE-03 / C 线事实核验脚本
 * 核验上一轮报告争议数据：培训记录 dept_id 0/5 与 0/19 的统计口径差异。
 *
 * 守卫（红线）：
 *  - 仅允许连接 safety_dashboard_dev；require config/db 前硬设 DB_NAME；
 *  - 首条 SQL 断言 current_database()，不符 exit(2)；
 *  - 只读 SELECT，零 DML/DDL。
 */
process.env.DB_NAME = 'safety_dashboard_dev';
process.env.NODE_ENV = 'development';
process.env.SCHEDULER_ENABLED = 'false';
process.env.WPS_GRID_SYNC = 'false';

const { pool, testConnection } = require('../server/config/db');

async function main() {
  await testConnection();
  const db = await pool.query('SELECT current_database() AS db');
  if (db.rows[0].db !== 'safety_dashboard_dev') {
    console.error('[GUARD] 当前数据库非 safety_dashboard_dev：', db.rows[0].db);
    process.exit(2);
  }
  console.log('[GUARD] current_database =', db.rows[0].db);

  const q = async (label, sql) => {
    const r = await pool.query(sql);
    console.log(label, JSON.stringify(r.rows));
    return r.rows;
  };

  // 培训记录 dept_id：两种口径
  await q('[TR 全量（含软删）]', `SELECT COUNT(*)::int AS total,
           COUNT(dept_id)::int AS with_dept_id,
           COUNT(*) FILTER (WHERE dept_id IS NULL)::int AS null_dept_id
         FROM training_records`);
  await q('[TR 有效（is_deleted=false）]', `SELECT COUNT(*)::int AS total,
           COUNT(dept_id)::int AS with_dept_id,
           COUNT(*) FILTER (WHERE dept_id IS NULL)::int AS null_dept_id
         FROM training_records WHERE is_deleted = false`);
  // 考核记录 dept_id（对照）
  await q('[AR 全量（含软删）]', `SELECT COUNT(*)::int AS total,
           COUNT(dept_id)::int AS with_dept_id,
           COUNT(*) FILTER (WHERE dept_id IS NULL)::int AS null_dept_id
         FROM assessment_records`);
  await q('[AR 有效（is_deleted=false）]', `SELECT COUNT(*)::int AS total,
           COUNT(dept_id)::int AS with_dept_id,
           COUNT(*) FILTER (WHERE dept_id IS NULL)::int AS null_dept_id
         FROM assessment_records WHERE is_deleted = false`);
  // employee_assignment / hse_org_unit 存在性（分母方法说明用）
  await q('[员工在职组织归属分布]', `SELECT org_unit_id, COUNT(*)::int AS employees
         FROM employee_assignment
         WHERE is_current = TRUE AND COALESCE(is_deleted,false)=FALSE AND status='active' AND org_unit_id IS NOT NULL
         GROUP BY org_unit_id ORDER BY employees DESC LIMIT 10`);

  await pool.end();
  console.log('[DONE] C 线事实核验完成');
}

main().catch((e) => { console.error('[FATAL]', e.message); process.exit(1); });
