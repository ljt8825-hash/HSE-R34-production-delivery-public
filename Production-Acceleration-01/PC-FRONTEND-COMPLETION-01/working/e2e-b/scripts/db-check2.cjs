'use strict';
const { db } = require('F:/HSE-PC-FRONTEND-COMPLETION-01/working/e2e-shared/pcfe-e2e-helper.cjs');
(async () => {
  const c = await db();
  for (const t of ['sys_operation_log', 'audit_record', 'hse_assessment_audit_log']) {
    try { const r = await c.query(`select count(*)::int n from public.${t}`); console.log(t, r.rows[0].n); }
    catch (e) { console.log(t, 'ERR', e.message.slice(0, 80)); }
  }
  const u = await c.query('select id,username,role,real_name from public.users order by id');
  console.log('USERS', JSON.stringify(u.rows));
  const dept = await c.query('select id,dept_code,name,parent_id from public.department');
  console.log('DEPT', JSON.stringify(dept.rows));
  await c.end();
})().catch((e) => { console.error(e.message); process.exit(1); });
