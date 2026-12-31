'use strict';
/**
 * Build the auditable 000 baseline migration from existing official SQL files.
 * Source list follows server/scripts/local-test-bootstrap.ps1 @ 84ebfeef plus
 * existing repository schema files. Nested transaction control statements are
 * stripped because run-migrations.cjs wraps the whole baseline in one transaction.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const repo = process.argv[2] || 'F:/hse-preproduction-fix01/worktrees/code';
const out = path.join(repo, 'server/db/migrations/000_baseline_schema.sql');

const pre = [
  'sql/auth_schema.sql','sql/unified_schema.sql','sql/migrate_rbac.sql','sql/migrate_workflow.sql',
  'sql/migrate_notifications.sql','sql/migrate_emergency_objectives.sql','sql/v2_document_tables.sql',
  'server/sql/hse_employee_master_v59_migration.sql','server/sql/hse_employee_master_v60_hardening.sql',
  'server/sql/hse_employee_master_v61_extension.sql','server/sql/hse_employee_master_v62_extension.sql',
  'server/sql/hse_employee_master_v63_extension.sql','server/sql/hse_employee_master_v64_extension.sql',
  'server/sql/hse_employee_master_v65_extension.sql','server/sql/hse_employee_master_v66_extension.sql',
  'server/sql/hse_employee_master_v67_extension.sql','server/sql/hse_employee_master_v68_extension.sql',
  'server/sql/hse_org_center_v68_migration.sql','server/sql/hse_org_center_v68_init_data.sql',
  'server/sql/hse_base_data_v69_migration.sql','server/sql/hse_base_data_v69_init_data.sql',
  'server/sql/fix_employee_import_batch_fields.sql','server/sql/fix_employee_import_pending_fields.sql','server/sql/sprint5_6_employee_master_migration.sql','server/sql/_130_employee_assignment_dept_name.sql',
  'server/sql/hse_fix_v_employee_org_full.sql','server/sql/_93_view_hardening_run.sql',
  'server/sql/hse_core_v1_migration.sql','server/sql/hse_chain_v42_migration.sql',
  'server/sql/hse_workflow_v43_migration.sql','server/sql/hse_statistics_v50_migration.sql',
  'server/sql/hse_report_v52_migration.sql','server/sql/hse_report_v53_migration.sql',
  'server/sql/hse_standard_v54_migration.sql','server/sql/hse_standard_relation_v55_migration.sql',
  'server/sql/hse_standard_evaluation_ai_v56_migration.sql','server/sql/hse_self_assessment_report_v57_migration.sql',
  'server/sql/hse_batch_import_v58_migration.sql',
  'server/sql/hse_import_tables_v69_patch.sql',
  'server/sql/hse_assessment_plan_migration.sql','server/sql/sprint10d2_assessment_init.sql',
  'server/sql/sprint_assessment_rule_engine_tables.sql','server/sql/sprint_assessment_auto_init.sql',
  'server/sql/sprint7_warning_center_migration.sql','server/sql/sprint7c_warning_optimization_migration.sql',
  'server/sql/sprint11_1_p0_foundation_migration.sql','server/sql/hse_todo_sources_migration.sql',
  'server/sql/hse_training_ledger_monthly_migration.sql','server/sql/sprint_hse_untrained_migration.sql',
  'server/sql/sprint_resp_meeting_tables.sql','server/sql/20260831_transfer_station_check_migration.sql',
  'server/sql/20260831_vehicle_check_record_migration.sql','server/sql/vehicle_master_convergence.sql',
  'server/create_regulations_table.sql','server/sql/regulations_v2_migration.sql',
  'server/sql/sprint6a_compatibility_views.sql'
];

const gitRef = '84ebfeef978f4463885437c6ce66de6ab7103a31';
const fromGit = [
  ['server/db/migrations/011_legacy_core_schema.sql', 'reference-011-legacy-core'],
  ['server/db/migrations/012_runtime_module_tables.sql', 'reference-012-runtime-module'],
  ['server/db/migrations/013_legacy_schema_upgrade_compat.sql', 'reference-013-upgrade-compat'],
  ['server/db/migrations/014_rule_engine_observability_columns.sql', 'reference-014-rule-observability']
];

const localExtra = [
  // Grid inspection table is normally created by 010; create it before reference 012 alters it.
  'server/sql/grid_inspection_records.sql'
];

const post = [
  'sql/sprint10_accident_core_columns.sql','sql/sprint10_hazard_core_columns.sql',
  'sql/sprint10_sys_operation_log_columns.sql','sql/sprint10_violation_records_source_type.sql',
  'server/sql/hse_accidents_reporter_id.sql','server/sql/pending-approval/20261201_accident_closure_schema.sql',
  'server/sql/pending-approval/20261204_hazard_inspection_link.sql','server/sql/pending-approval/20261229_accident_aux_tables.sql',
  'server/sql/pending-approval/20261229_sprint12_schema_drift.sql',
  'server/sql/pending-approval/20261229_sprint12_schema_drift_02_assessment_tables.sql',
  'server/sql/pending-approval/20261229_sprint13_assessment_deduction_dedup.sql',
  'server/sql/pending-approval/20261230_fix01_assessment_event_compensation.sql',
  'server/sql/sprint61_risk_profile_migration.sql'
];

function sha256(buf) { return crypto.createHash('sha256').update(buf).digest('hex'); }
function sanitize(text, rel) {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/);
  const kept = [];
  let stripped = 0;
  for (const line of lines) {
    if (/^\s*(BEGIN|COMMIT|START\s+TRANSACTION)\s*;\s*$/i.test(line)) { stripped++; continue; }
    if (/^\s*\\/.test(line)) { stripped++; continue; }
    // Baseline must never drop existing legacy columns.
    if (/^\s*ALTER\s+TABLE\s+.*\bDROP\s+COLUMN\b/i.test(line)) { stripped++; continue; }
    kept.push(line);
  }
  // Guard legacy-table column probes so clean-database baseline does not fail when an
  // obsolete/legacy-only table is absent (only modifies the existence predicate).
  const guarded = kept.join('\n').replace(
    /IF NOT EXISTS \(SELECT 1 FROM information_schema\.columns WHERE table_name='([^']+)' AND column_name='is_deleted'\) THEN/g,
    (_m, tbl) => `IF to_regclass('public.${tbl}') IS NOT NULL AND NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='${tbl}' AND column_name='is_deleted') THEN`
  ).replace(
    /(VALUES\s*\(\s*'[^']+'\s*,\s*'migration'\s*,\s*)'[^']*'/g,
    '$1NULL'
  );
  return { text: guarded, stripped };
}

const sections = [];
const manifest = [];
function addLocal(rel, phase) {
  const full = path.join(repo, rel);
  if (!fs.existsSync(full)) throw new Error('missing source: ' + rel);
  const raw = fs.readFileSync(full);
  const s = sanitize(raw.toString('utf8'), rel);
  sections.push({ rel, phase, sha: sha256(raw), stripped: s.stripped, text: s.text });
  manifest.push({ rel, phase, sha256: sha256(raw), bytes: raw.length, stripped: s.stripped });
}
function addGit(rel, phase) {
  const buf = execFileSync('git', ['-C', repo, 'show', `${gitRef}:${rel}`]);
  const s = sanitize(buf.toString('utf8'), rel);
  sections.push({ rel, phase, sha: sha256(buf), stripped: s.stripped, text: s.text, gitRef });
  manifest.push({ rel, phase, gitRef, sha256: sha256(buf), bytes: buf.length, stripped: s.stripped });
}

// file_records is created lazily by server/routes/file-records.js; unified_schema.sql alters it.
sections.push({
  rel: 'server/routes/file-records.js#ensureTableInit (runtime DDL extracted)',
  phase: 'pre', sha: sha256(Buffer.from('inline-file-records-v1')), stripped: 0,
  text: `CREATE TABLE IF NOT EXISTS public.file_records (
  id SERIAL PRIMARY KEY,
  filename VARCHAR(255) NOT NULL,
  original_name VARCHAR(255) NOT NULL,
  filepath TEXT NOT NULL,
  size BIGINT NOT NULL DEFAULT 0,
  mime_type VARCHAR(128),
  user_id VARCHAR(64),
  uploaded_by VARCHAR(64),
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);`
});
manifest.push({ rel: 'server/routes/file-records.js#ensureTableInit', phase: 'pre', sha256: sha256(Buffer.from('inline-file-records-v1')), bytes: 0, stripped: 0, note: 'official runtime CREATE TABLE file_records extracted verbatim' });
for (const r of pre) addLocal(r, 'pre');
sections.push({
  rel: 'server/init-tables.js#training_records (runtime DDL extracted)',
  phase: 'pre', sha: sha256(Buffer.from('inline-training-records-v1')), stripped: 0,
  text: `CREATE TABLE IF NOT EXISTS public.training_records (
  id BIGSERIAL PRIMARY KEY,
  employee_id BIGINT,
  employee_name VARCHAR(64),
  training_type VARCHAR(64),
  content TEXT,
  training_date DATE,
  trainer_name VARCHAR(64),
  result VARCHAR(32),
  score INT,
  certificate_no VARCHAR(128),
  certificate_expire_date DATE,
  status VARCHAR(32) DEFAULT '待培训',
  is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);`
});
manifest.push({ rel: 'server/init-tables.js#training_records', phase: 'pre', sha256: sha256(Buffer.from('inline-training-records-v1')), bytes: 0, stripped: 0, note: 'official runtime CREATE TABLE training_records extracted verbatim' });
for (const r of localExtra) addLocal(r, 'extra-before-reference');
for (const [r] of fromGit) addGit(r, 'reference');
for (const r of post) addLocal(r, 'post');

let outText = '-- 000_baseline_schema.sql\n';
outText += '-- Auditable clean-database baseline assembled from repository official SQL and\n';
outText += `-- reference migrations at ${gitRef}.\n`;
outText += '-- Nested BEGIN/COMMIT and psql meta-command lines are stripped so the migration\n';
outText += '-- runner keeps a single transaction and can roll back the whole baseline.\n';
outText += '-- Generated by tools/build_baseline_migration.cjs; do not hand edit.\n';
outText += `-- SOURCES_JSON=${JSON.stringify(manifest)}\n\n`;
for (const sec of sections) {
  outText += `\n-- ===== SOURCE: ${sec.rel} (${sec.phase}) sha256=${sec.sha} stripped_tx_lines=${sec.stripped} =====\n`;
  outText += sec.text + '\n';
}
fs.writeFileSync(out, outText, 'utf8');
console.log(JSON.stringify({ out, bytes: Buffer.byteLength(outText), sha256: sha256(Buffer.from(outText)), sections: sections.length, stripped: sections.reduce((a, s) => a + s.stripped, 0) }, null, 2));
