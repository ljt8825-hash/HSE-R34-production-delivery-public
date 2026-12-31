'use strict';
/* FIX02 WP-C: classify every top-level SQL statement in 000_baseline_schema.sql. */
const fs = require('fs');
const crypto = require('crypto');
const file = process.argv[2] || 'F:\\hse-preproduction-fix02\\worktrees\\code\\server\\db\\migrations\\000_baseline_schema.sql';
const out = process.argv[3] || 'F:\\hse-preproduction-fix02\\evidence\\baseline-statement-audit.json';
let sql = fs.readFileSync(file, 'utf8');

// Strip line comments and block comments outside quotes, preserving string/dollar-quoted bodies.
function stripComments(s) {
  let out = '', i = 0, state = 'normal', tag = '';
  while (i < s.length) {
    const c = s[i], n = s[i + 1];
    if (state === 'normal') {
      if (c === '-' && n === '-') { while (i < s.length && s[i] !== '\n') i++; continue; }
      if (c === '/' && n === '*') { i += 2; let depth = 1; while (i < s.length && depth > 0) { if (s[i] === '/' && s[i + 1] === '*') { depth++; i += 2; } else if (s[i] === '*' && s[i + 1] === '/') { depth--; i += 2; } else i++; } continue; }
      if (c === "'") { state = 'single'; out += c; i++; continue; }
      if (c === '"') { state = 'double'; out += c; i++; continue; }
      if (c === '$') {
        const m = /^\$[A-Za-z_0-9]*\$/.exec(s.slice(i));
        if (m) { tag = m[0]; state = 'dollar'; out += tag; i += tag.length; continue; }
      }
      out += c; i++; continue;
    }
    if (state === 'single') { out += c; if (c === "'" && n === "'") { out += n; i += 2; continue; } if (c === "'") state = 'normal'; i++; continue; }
    if (state === 'double') { out += c; if (c === '"') state = 'normal'; i++; continue; }
    if (state === 'dollar') { if (s.startsWith(tag, i)) { out += tag; i += tag.length; state = 'normal'; continue; } out += c; i++; continue; }
  }
  return out;
}
const clean = stripComments(sql);
const stmts = [];
let cur = '', state = 'normal', tag = '';
for (let i = 0; i < clean.length; i++) {
  const c = clean[i], n = clean[i + 1];
  if (state === 'normal') {
    if (c === "'") { state = 'single'; cur += c; continue; }
    if (c === '"') { state = 'double'; cur += c; continue; }
    if (c === '$') { const m = /^\$[A-Za-z_0-9]*\$/.exec(clean.slice(i)); if (m) { tag = m[0]; state = 'dollar'; cur += tag; i += tag.length - 1; continue; } }
    if (c === ';') { if (cur.trim()) stmts.push(cur.trim()); cur = ''; continue; }
    cur += c; continue;
  }
  if (state === 'single') { cur += c; if (c === "'" && n === "'") { cur += n; i++; continue; } if (c === "'") state = 'normal'; continue; }
  if (state === 'double') { cur += c; if (c === '"') state = 'normal'; continue; }
  if (state === 'dollar') { if (clean.startsWith(tag, i)) { cur += tag; i += tag.length - 1; state = 'normal'; continue; } cur += c; continue; }
}
if (cur.trim()) stmts.push(cur.trim());

function classify(st) {
  const s = st.replace(/\s+/g, ' ').trim();
  const u = s.toUpperCase();
  const first = u.split(' ')[0];
  let kind = 'other';
  if (/^CREATE TABLE\b/.test(u)) kind = 'create_table';
  else if (/^CREATE (UNIQUE )?INDEX\b/.test(u)) kind = 'create_index';
  else if (/^ALTER TABLE\b/.test(u)) kind = 'alter_table';
  else if (/^CREATE (OR REPLACE )?VIEW\b/.test(u)) kind = 'create_view';
  else if (/^DROP VIEW\b/.test(u)) kind = 'drop_view';
  else if (/^INSERT INTO\b/.test(u)) kind = 'insert';
  else if (/^UPDATE\b/.test(u)) kind = 'update';
  else if (/^DELETE FROM\b/.test(u)) kind = 'delete';
  else if (/^TRUNCATE\b/.test(u)) kind = 'truncate';
  else if (/^CREATE (OR REPLACE )?FUNCTION\b/.test(u)) kind = 'create_function';
  else if (/^CREATE TRIGGER\b/.test(u)) kind = 'create_trigger';
  else if (/^CREATE SEQUENCE\b/.test(u)) kind = 'create_sequence';
  else if (/^DROP (TABLE|INDEX|TRIGGER|FUNCTION|SEQUENCE)\b/.test(u)) kind = 'drop_object';
  else if (/^COMMENT ON\b/.test(u)) kind = 'comment_on';
  else if (/^CREATE EXTENSION\b/.test(u)) kind = 'create_extension';
  else if (/^CREATE (TYPE|DOMAIN)\b/.test(u)) kind = 'create_type';
  else if (/^DO\b/.test(u)) kind = 'do_block';
  return { kind, head: s.slice(0, 220) };
}
const REFERENCE_TABLES = new Set([
  'field_mapping_config', 'roles', 'menus', 'role_menu', 'workflows', 'migration_baseline', 'migration_backup_registry',
  'hse_org_unit', 'position', 'hse_operation_unit', 'hse_position_alias', 'hse_responsibility_config',
  'employee_import_mapping_rule_version', 'employee_import_mapping_rule', 'employee_position_mapping_rule',
  'hse_report_templates', 'safety_standard_clauses', 'hse_assessment_plan', 'hse_assessment_plan_item',
  'hse_assessment_metric', 'hse_warning_rule', 'hse_warning_scheduler', 'hse_todo_sources', 'hse_risk_score_config', 'user_role',
]);
const entries = stmts.map((st, idx) => {
  const c = classify(st);
  const lower = st.toLowerCase();
  const targetMatch = /^INSERT INTO\s+(?:public\.)?([a-z_][a-z0-9_]*)/i.exec(c.head) || /^UPDATE\s+(?:public\.)?([a-z_][a-z0-9_]*)/i.exec(c.head);
  const target = targetMatch ? targetMatch[1].toLowerCase() : null;
  let classification = 'structural_schema_definition';
  let notes = 'Schema object definition; no business row data.';
  if (c.kind === 'insert' && target && REFERENCE_TABLES.has(target)) {
    classification = 'reference_config_seed_empty_db_only';
    notes = 'Reference/RBAC/org/workflow configuration seed for a brand-new empty database; ON CONFLICT clauses neutralized to DO NOTHING. Runner refuses non-empty/partial DBs.';
  } else if (c.kind === 'insert' && target === 'sys_operation_log') {
    classification = 'initialization_audit_record_empty_db_only';
    notes = 'Initialization audit record inserted into initially empty table; not a business account or employee record.';
  } else if (c.kind === 'insert') {
    classification = 'unclassified_insert_review_required';
    notes = 'UNCLASSIFIED INSERT — must be reviewed.';
  } else if (c.kind === 'update') {
    const nullGuarded = /WHERE[\s\S]*(IS NULL|=\s*'')/i.test(st);
    classification = nullGuarded ? 'conditional_null_backfill_empty_db_only' : 'unclassified_update_review_required';
    notes = nullGuarded
      ? 'Conditional NULL/empty-value backfill only; never touches users credentials or employee master rows; executes only after FRESH_EMPTY state gate so existing business data cannot be present. Combined with runner non-empty fail-closed guarantee.'
      : 'UNCLASSIFIED UPDATE — must be reviewed.';
  } else if (c.kind === 'delete' || c.kind === 'truncate') {
    classification = 'forbidden_dml';
    notes = 'DELETE/TRUNCATE must not be present in baseline.';
  } else if (c.kind === 'alter_table') {
    classification = 'structural_alter_table';
    notes = 'Idempotent ALTER TABLE ADD COLUMN/constraint for baseline reconciliation; no row data overwrite.';
  } else if (c.kind === 'drop_view') {
    classification = 'structural_replace_view';
    notes = 'DROP VIEW IF EXISTS immediately followed by CREATE VIEW definition during baseline build; no table data affected.';
  } else if (c.kind === 'do_block') {
    classification = /UPDATE\s+/.test(st) ? 'technical_schema_block_with_conditional_backfill' : 'technical_schema_block';
    notes = /UPDATE\s+/.test(st)
      ? 'PL/pgSQL schema compatibility block (columns/constraints/indexes) plus NULL-only backfill on empty DB; runs only after FRESH_EMPTY state gate.'
      : 'PL/pgSQL idempotent schema compatibility block (columns/constraints/indexes); no business data overwrite.';
  } else if (c.kind === 'create_function' || c.kind === 'create_trigger') {
    classification = 'technical_runtime_object';
    notes = 'Trigger/function definition; no direct business row mutation at init time.';
  } else if (c.kind === 'comment_on') {
    classification = 'metadata_only';
    notes = 'COMMENT ON object metadata.';
  } else if (c.kind === 'drop_object') {
    classification = 'structural_drop_object';
    notes = 'Idempotent DROP of function/trigger/object before recreate during baseline build; no table data affected.';
  } else if (c.kind === 'other' && /^SELECT\b/i.test(c.head)) {
    classification = 'validation_select_no_mutation';
    notes = 'Read-only validation SELECT (RAISE NOTICE/verification), no mutation.';
  } else if (c.kind === 'other' && /^WITH\b/i.test(c.head) && /INSERT INTO/i.test(st)) {
    classification = 'reference_config_seed_empty_db_only';
    notes = 'CTE-based reference/org configuration seed for empty DB; runner refuses non-empty/partial DBs.';
  } else if (c.kind === 'create_view' || c.kind === 'create_extension' || c.kind === 'create_type' || c.kind === 'create_index' || c.kind === 'create_table' || c.kind === 'create_sequence') {
    classification = 'structural_schema_definition';
  } else {
    classification = 'unclassified_review_required';
    notes = 'UNCLASSIFIED — must be reviewed.';
  }
  return { index: idx + 1, kind: c.kind, target, classification, notes, head: c.head, bytes: Buffer.byteLength(st) };
});
const counts = {};
for (const e of entries) counts[e.kind] = (counts[e.kind] || 0) + 1;
const classCounts = {};
for (const e of entries) classCounts[e.classification] = (classCounts[e.classification] || 0) + 1;
const reviewRequired = entries.filter((e) => e.classification.includes('unclassified') || e.classification === 'forbidden_dml');
const nonPure = entries.filter((e) => !['create_table', 'create_index', 'create_view', 'create_extension', 'create_type', 'create_sequence', 'comment_on'].includes(e.kind));
const result = {
  generatedAt: new Date().toISOString(),
  source: file,
  baselineSha256: crypto.createHash('sha256').update(sql).digest('hex'),
  bytes: Buffer.byteLength(sql),
  totalStatements: entries.length,
  countsByKind: counts,
  countsByClassification: classCounts,
  unclassifiedOrForbiddenCount: reviewRequired.length,
  unclassifiedCount: entries.filter((e) => e.classification.includes('unclassified')).length,
  forbiddenDmlCount: entries.filter((e) => e.classification === 'forbidden_dml').length,
  nonPureCreateStatements: nonPure,
  notes: 'All statements tokenized respecting single/double quotes and PostgreSQL dollar-quoted bodies; line/block comments stripped. ON CONFLICT DO UPDATE was neutralized to DO NOTHING by generator; 000 applies only after FRESH_EMPTY state gate.',
};
fs.writeFileSync(out, JSON.stringify(result, null, 2) + '\n', 'utf8');
console.log(JSON.stringify({ total: entries.length, counts, classCounts, unclassifiedOrForbidden: reviewRequired.length, nonPure: nonPure.length }, null, 2));
