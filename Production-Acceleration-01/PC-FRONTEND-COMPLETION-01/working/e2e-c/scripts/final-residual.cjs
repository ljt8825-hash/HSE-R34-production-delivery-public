'use strict';
const fs = require('node:fs');
const H = require('../../e2e-shared/pcfe-e2e-helper.cjs');
const RUN = 'PCFEC_20270102';
const checks = [
  { t: 'regulations', col: 'title' },
  { t: 'risk_sources', col: 'name' },
  { t: 'hse_risk_objects', col: 'name' },
  { t: 'hse_responsibility', col: 'title' },
  { t: 'personnel_insurance', col: 'insured_name' },
  { t: 'training_records', col: 'training_name' },
];
(async () => {
  const c = await H.db();
  const out = { runId: RUN, at: new Date().toISOString(), residuals: {}, totalActive: {} };
  for (const { t, col } of checks) {
    try {
      const active = (await c.query(`SELECT count(*)::int n FROM "public"."${t}" WHERE COALESCE(is_deleted,false)=false`)).rows[0].n;
      out.totalActive[t] = active;
      const r = await c.query(`SELECT count(*)::int n FROM "public"."${t}" WHERE "${col}" LIKE $1`, [`${RUN}%`]);
      out.residuals[t] = r.rows[0].n;
    } catch (e) { out.residuals[t] = 'ERR ' + e.message.slice(0, 60); }
  }
  // hazard final count (overview control)
  out.hazardsActive = (await c.query(`SELECT count(*)::int n FROM hazards WHERE COALESCE(is_deleted,false)=false`)).rows[0].n;
  fs.writeFileSync('F:/HSE-PC-FRONTEND-COMPLETION-01/working/e2e-c/logs/final-residual.json', JSON.stringify(out, null, 2));
  console.log(JSON.stringify(out, null, 2));
  await c.end();
})().catch((e) => { console.error(e); process.exit(1); });
