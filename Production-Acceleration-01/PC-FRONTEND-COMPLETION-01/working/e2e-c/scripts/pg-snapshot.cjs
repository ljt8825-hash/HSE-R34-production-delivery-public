'use strict';
const fs = require('node:fs');
const H = require('../../e2e-shared/pcfe-e2e-helper.cjs');
const LABEL = process.env.SNAP_LABEL || 'initial';
const OUT = `F:/HSE-PC-FRONTEND-COMPLETION-01/working/e2e-c/logs/pg-snapshot-${LABEL}.json`;
(async () => {
  const c = await H.db();
  const snap = { label: LABEL, at: new Date().toISOString(), concurrencyNote: '隔离库 test_pcfe_01；若有其他 worker 同时写入，本快照仅代表采集时刻。' };
  const hazards = (await c.query(`SELECT status, count(*)::int AS n FROM public.hazards WHERE COALESCE(is_deleted,false)=false GROUP BY status ORDER BY status`)).rows;
  snap.hazards = { total: (await c.query(`SELECT count(*)::int n FROM public.hazards WHERE COALESCE(is_deleted,false)=false`)).rows[0].n, byStatus: hazards };
  const tables = ['hse_risk_objects', 'regulations', 'transfer_station_check', 'personnel_insurance', 'safety_responsibility_forms', 'training_records', 'hse_tasks', 'hse_reports', 'workflows', 'hse_responsibility', 'violation_records'];
  snap.tables = {};
 for (const t of tables) {
    try { snap.tables[t] = (await c.query(`SELECT count(*)::int n FROM "public"."${t}"`)).rows[0].n; } catch (e) { snap.tables[t] = 'ERR ' + e.message.slice(0, 80); }
  }
  snap.runIdRows = '由写入步骤按表的标签列单独核验'
  fs.writeFileSync(OUT, JSON.stringify(snap, null, 2));
  console.log(JSON.stringify(snap, null, 2));
  await c.end();
})().catch((e) => { console.error(e); process.exit(1); });
