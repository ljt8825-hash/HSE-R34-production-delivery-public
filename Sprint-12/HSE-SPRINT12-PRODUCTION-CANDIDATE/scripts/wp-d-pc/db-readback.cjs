const { pool } = require('F:/hse-sprint12/worktrees/wp-d-pc/server/config/db');
const fs = require('fs');
const EV = 'F:/hse-sprint12/evidence/wp-d-pc/db';
fs.mkdirSync(EV, { recursive: true });

async function q(label, sql, params = []) {
  const r = await pool.query(sql, params);
  const lines = ['===== ' + label + ' =====', 'rows=' + r.rows.length];
  for (const row of r.rows) lines.push(JSON.stringify(row));
  return lines.join('\n');
}

(async () => {
  const out = [];
  out.push(await q('hazards', `SELECT id,status,hazard_type,risk_level,location,hazard_date,rectification,review_result,reviewer_id,review_date,rectify_date,left(description,40) description FROM hazards ORDER BY id`));
  out.push(await q('accidents', `SELECT id,status,level,accident_date,casualties,injuries,loss_amount,close_date,left(description,40) description FROM accidents ORDER BY id`));
  out.push(await q('accident_attachments', `SELECT id,accident_id,original_name,filename,file_size,file_type,uploaded_by,version,is_latest,file_url FROM accident_attachments ORDER BY id`));
  out.push(await q('accident_rectifications', `SELECT id,accident_id,left(measure,30) measure,status,responsible_team,responsible_person,deadline,left(implement_note,30) implement_note,verify_result FROM accident_rectifications ORDER BY id`));
  out.push(await q('accident_versions', `SELECT id,accident_id,version,left(change_summary,30) change_summary,created_at FROM accident_versions ORDER BY id`));
  out.push(await q('violation_records', `SELECT id,violation_type,violation_level,check_source,status,violation_date,left(description,30) description,rectification,review_result FROM violation_records ORDER BY id`));
  out.push(await q('sys_operation_log accidents', `SELECT id,module,action,target_id,username,left(description,40) description FROM sys_operation_log WHERE module IN ('accidents','hazards','violations') ORDER BY id DESC LIMIT 20`));
  out.push(await q('users', `SELECT id,username,real_name,role,department,is_active FROM users ORDER BY id`));
  fs.writeFileSync(EV + '/readback.txt', out.join('\n\n') + '\n');
  console.log(out.join('\n\n'));
  process.exit(0);
})().catch((e) => { console.error(e.message); process.exit(1); });
