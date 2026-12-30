// Consolidated DB readback for WP-E PC evidence: hazard 3, accident 2, violation 2, attachment 1.
const fs = require('fs');
const { Pool } = require('F:/hse-sprint13-fix01/worktrees/wp-e-pc/server/node_modules/pg');
const pool = new Pool({ host: '127.0.0.1', port: 55432, user: 'postgres', database: 'test_hse_fix01_pc' });
(async () => {
  const c = await pool.connect();
  const out = {};
  out.hazard = (await c.query("SELECT id, description, status, hazard_type, level, location, rectify_date, review_date, updated_at FROM hazards WHERE id IN (2,3) ORDER BY id")).rows;
  out.accident = (await c.query("SELECT id, description, status, level, accident_type, close_date FROM accidents WHERE id=2")).rows;
  out.accidentInvestigations = (await c.query("SELECT id, investigator, investigate_date, findings, conclusion FROM accident_investigations WHERE accident_id=2 AND is_deleted=false")).rows;
  out.accidentRectifications = (await c.query("SELECT id, status, measure, responsible_team, verified_by FROM accident_rectifications WHERE accident_id=2 AND is_deleted=false")).rows;
  out.violation = (await c.query("SELECT id, description, status, violation_type, violation_level, handler_id, handler_name, review_result FROM violation_records WHERE id=2")).rows;
  out.attachment = (await c.query("SELECT id, hazard_id, filename, original_name, file_type, file_size, file_url, uploaded_by, is_latest FROM hazard_attachments WHERE hazard_id=3 AND is_deleted=false")).rows;
  c.release(); await pool.end();
  fs.writeFileSync('F:/hse-sprint13-fix01/evidence/wp-e-pc/db/db-readback.json', JSON.stringify(out, null, 2));
  console.log(JSON.stringify({ hazard: out.hazard.length, accident: out.accident.length, violation: out.violation.length, attachment: out.attachment.length }, null, 2));
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
