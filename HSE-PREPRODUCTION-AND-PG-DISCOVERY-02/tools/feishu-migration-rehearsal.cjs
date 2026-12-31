'use strict';

/**
 * WP-E: Feishu → PostgreSQL migration rehearsal using SYNTHETIC data only.
 * No Feishu API / production data is accessed.
 *
 * Demonstrates:
 * - legacy field mapping and ID mapping
 * - checkpointed interrupted import + resume
 * - partial failure ledger + repair/recovery
 * - repeated import idempotency
 * - attachment metadata ↔ business record association
 * - row/status/owner/time reconciliation
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const ROOT = path.resolve(__dirname, '..');
const { Client } = require(path.join(ROOT, 'worktrees', 'code', 'server', 'node_modules', 'pg'));

const DB = { host: '127.0.0.1', port: 55432, user: 'postgres', database: 'test_hse_preproduction_02' };
const BATCH_ID = 'SYNTH-WP-E-02';
const SOURCE = 'feishu_synthetic';
const FIXTURE_PATH = path.join(ROOT, 'evidence', 'synthetic-feishu-fixtures.json');
const OUT_PATH = path.join(ROOT, 'evidence', 'feishu-migration-rehearsal-result.json');

const checks = [];
function check(name, ok, detail) {
  checks.push({ name, ok: !!ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail !== undefined ? ' :: ' + JSON.stringify(detail) : ''}`);
}

function buildFixture() {
  const fixture = {
    meta: { synthetic: true, source: 'WP-E synthetic Feishu bitable export', generated_at: '2026-12-31T00:00:00Z' },
    persons: [
      { legacy_id: 'person_001', employee_code: 'E9901', name: '合成员工甲', phone: '13900009901', department: '安环部' },
      { legacy_id: 'person_002', employee_code: 'E9902', name: '合成员工乙', phone: '13900009902', department: '保洁一队' },
      { legacy_id: 'person_003', employee_code: 'E9903', name: '合成员工丙', phone: '13900009903', department: '保洁二队' },
    ],
    patrols: [
      { legacy_id: 'rec_patrol_001', inspector_code: 'E9901', status: '已完成', created_time: 1796083200000, fields: { area_team: '合成网格A', inspection_date: '2026-12-01', problem_type: '无异常', description: '合成巡查记录1', town: '合成镇' } },
      { legacy_id: 'rec_patrol_002', inspector_code: 'E9902', status: '待整改', created_time: 1796169600000, fields: { area_team: '合成网格B', inspection_date: '2026-12-02', problem_type: '暴露垃圾', description: '合成巡查记录2', town: '合成镇', violator_name: '合成当事人' } },
      { legacy_id: 'rec_patrol_003', inspector_code: 'E9902', status: '已完成', created_time: 1796256000000, fields: { area_team: '合成网格B', inspection_date: '2026-12-03', problem_type: '无异常', description: '合成巡查记录3', town: '合成镇' } },
      { legacy_id: 'rec_patrol_004', inspector_code: 'E9903', status: '待整改', created_time: 1796342400000, fields: { area_team: '合成网格C', inspection_date: '2026-12-04', problem_type: '设施破损', description: '合成巡查记录4', town: '合成镇' } },
      { legacy_id: 'rec_patrol_005', inspector_code: 'E9903', status: '已完成', created_time: 1796428800000, fields: { area_team: '合成网格C', inspection_date: '2026-12-05', problem_type: '无异常', description: '合成巡查记录5', town: '合成镇' } },
    ],
    hazards: [
      { legacy_id: 'rec_hazard_001', fields: { description: '合成隐患1：井盖破损', location: '合成点位1', status: '未完成', level: '一般隐患', category: '设施', township: '合成镇', deadline: '2026-12-20' }, responsible_code: 'E9901', created_time: 1796083200000 },
      { legacy_id: 'rec_hazard_002', fields: { description: '合成隐患2：垃圾积存', location: '合成点位2', status: '整改中', level: '一般隐患', category: '保洁', township: '合成镇', deadline: '2026-12-21' }, responsible_code: 'E9902', created_time: 1796169600000 },
      { legacy_id: 'rec_hazard_003', fields: { description: '合成隐患3：护栏缺失', location: '合成点位3', status: '待复查', level: '较大隐患', category: '设施', township: '合成镇', deadline: '2026-12-22' }, responsible_code: 'E9903', created_time: 1796256000000 },
      { legacy_id: 'rec_hazard_004', fields: { description: '合成隐患4：标识模糊', location: '合成点位4', status: '已闭环', level: '一般隐患', category: '管理', township: '合成镇', deadline: '2026-12-23' }, responsible_code: 'E9901', created_time: 1796342400000 },
      { legacy_id: 'rec_hazard_005', fields: { description: 'MALFORMED_NO_LOCATION', location: '', status: '未完成', level: '一般隐患' }, responsible_code: 'E9901', created_time: 1796428800000, malformed: true },
    ],
    trainings: [
      { legacy_id: 'rec_training_001', subject_code: 'E9901', fields: { town: '合成镇', month: '2026-12', train_date: '2026-12-06', activity_kind: 'monthly_training', state_code: 'uploaded', title: '合成培训1', remark: '合成培训数据' }, created_time: 1796515200000 },
      { legacy_id: 'rec_training_002', subject_code: 'E9902', fields: { town: '合成镇', month: '2026-12', train_date: '2026-12-13', activity_kind: 'weekly_meeting', state_code: 'uploaded', title: '合成培训2', remark: '合成培训数据' }, created_time: 1796601600000 },
      { legacy_id: 'rec_training_003', subject_code: 'E9903', fields: { town: '合成镇', month: '2026-12', train_date: '', activity_kind: 'monthly_training', state_code: 'not_held', no_reason: '合成停训原因', title: '合成培训3', remark: '合成培训数据' }, created_time: 1796688000000 },
    ],
    attachments: [
      { legacy_id: 'file_token_001', parent_legacy_id: 'rec_hazard_001', name: '合成隐患1照片.png', mime_type: 'image/png', size: 1234, sha256: 'a'.repeat(64) },
      { legacy_id: 'file_token_002', parent_legacy_id: 'rec_hazard_003', name: '合成整改照片.png', mime_type: 'image/png', size: 2345, sha256: 'b'.repeat(64) },
      { legacy_id: 'file_token_003', parent_legacy_id: 'rec_patrol_002', name: '合成巡查照片.png', mime_type: 'image/png', size: 3456, sha256: 'c'.repeat(64) },
      { legacy_id: 'file_token_004', parent_legacy_id: 'rec_patrol_004', name: '合成巡查照片2.png', mime_type: 'image/png', size: 4567, sha256: 'd'.repeat(64) },
    ],
  };
  return fixture;
}

const HAZARD_STATUS_MAP = { '未完成': 'discovered', '整改中': 'processing', '待复查': 'pending_review', '已闭环': 'closed' };
const PATROL_STATUS_MAP = { '已完成': 'done', '待整改': 'submitted', '已派发': 'assigned' };
const TRAINING_KIND_MAP = { monthly_training: 'monthly_training', weekly_meeting: 'weekly_meeting', daily_training: 'daily_training' };

function sha256(text) { return crypto.createHash('sha256').update(String(text)).digest('hex'); }
function dateOf(ms) { return new Date(Number(ms)).toISOString().slice(0, 10); }

async function ensureSyntheticEmployees(db, persons) {
  const map = {};
  for (let i = 0; i < persons.length; i++) {
    const p = persons[i];
    const empId = 9901 + i;
    const userId = 9901 + i;
    await db.query(
      `INSERT INTO public.employee (id, employee_code, name, phone, is_deleted)
       VALUES ($1,$2,$3,$4,false)
       ON CONFLICT (id) DO UPDATE SET employee_code=EXCLUDED.employee_code, name=EXCLUDED.name, phone=EXCLUDED.phone, is_deleted=false`,
      [empId, p.employee_code, p.name, p.phone]
    );
    const syntheticHash = '$2a$10$synthetic.not.a.real.password.hash.value';
    await db.query(
      `INSERT INTO public.users (id, username, password_hash, real_name, role, department, phone, is_active, employee_id)
       VALUES ($1,$2,$3,$4,'employee',$5,$6,true,$7)
       ON CONFLICT (id) DO UPDATE SET username=EXCLUDED.username, real_name=EXCLUDED.real_name, department=EXCLUDED.department, phone=EXCLUDED.phone, employee_id=EXCLUDED.employee_id, is_active=true`,
      [userId, p.employee_code, syntheticHash, p.name, p.department, p.phone, empId]
    );
    map[p.employee_code] = { empId, userId, employeeCode: p.employee_code, name: p.name };
  }
  return map;
}

async function cleanupSynthetic(db) {
  await db.query(`DELETE FROM public.legacy_migration_failures WHERE batch_id=$1`, [BATCH_ID]);
  await db.query(`DELETE FROM public.legacy_migration_records WHERE source=$1`, [SOURCE]);
  await db.query(`DELETE FROM public.legacy_migration_batches WHERE batch_id=$1`, [BATCH_ID]);
  await db.query(`DELETE FROM public.biz_attachments WHERE migration_batch_id=$1`, [BATCH_ID]);
  await db.query(`DELETE FROM public.training_activity_records WHERE migration_batch_id=$1`, [BATCH_ID]);
  await db.query(`DELETE FROM public.hazards WHERE description LIKE '合成隐患%' OR description LIKE 'MALFORMED_NO_LOCATION%'`);
  await db.query(`DELETE FROM public.grid_inspection_records WHERE client_request_id LIKE 'feishu:SYNTH-WP-E-02:%'`);
}

async function upsertLedger(db, { entity, legacyId, parentLegacyId, normalized, payloadSha, targetTable, targetId, status, lineNo }) {
  const r = await db.query(
    `INSERT INTO public.legacy_migration_records
      (batch_id, source, entity, legacy_id, legacy_parent_id, normalized, payload_sha256, target_table, target_pg_id, status, first_seen_line)
     VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7,$8,$9,$10,$11)
     ON CONFLICT (source, entity, legacy_id) DO UPDATE
       SET normalized=EXCLUDED.normalized, payload_sha256=EXCLUDED.payload_sha256,
           target_table=EXCLUDED.target_table, target_pg_id=EXCLUDED.target_pg_id,
           status=EXCLUDED.status, updated_at=NOW()
     RETURNING id, target_table, target_pg_id, status`,
    [BATCH_ID, SOURCE, entity, legacyId, parentLegacyId || null, JSON.stringify(normalized), payloadSha, targetTable || null, targetId || null, status, lineNo]
  );
  return r.rows[0];
}

async function existingMapping(db, entity, legacyId) {
  const r = await db.query(
    `SELECT id, target_table, target_pg_id, status FROM public.legacy_migration_records
      WHERE source=$1 AND entity=$2 AND legacy_id=$3 AND status='mapped'`,
    [SOURCE, entity, legacyId]
  );
  return r.rows[0] || null;
}

async function importEntity(db, entity, rec, lineNo, personMap, attachmentParentIndex, ctx) {
  const legacyId = rec.legacy_id;
  const mapped = await existingMapping(db, entity, legacyId);
  if (mapped) return { skipped: true, mapped: true, targetId: mapped.target_pg_id, targetTable: mapped.target_table };

  const fail = async (code, message) => {
    await db.query(
      `INSERT INTO public.legacy_migration_failures (batch_id, line_no, entity, legacy_id, error_code, error_message, raw_sha256)
       VALUES ($1,$2,$3,$4,$5,$6,$7)
       ON CONFLICT (batch_id, line_no) DO NOTHING`,
      [BATCH_ID, lineNo, entity, legacyId, code, message, sha256(JSON.stringify(rec))]
    );
    await upsertLedger(db, { entity, legacyId, normalized: rec, payloadSha: sha256(JSON.stringify(rec)), status: 'orphan', lineNo, targetTable: null, targetId: null });
    return { failed: true, code, message };
  };

  if (entity === 'patrol') {
    const person = personMap[rec.inspector_code];
    if (!person) return fail('OWNER_NOT_FOUND', `inspector_code ${rec.inspector_code} 无员工映射`);
    const status = PATROL_STATUS_MAP[rec.status];
    if (!status) return fail('UNSUPPORTED_STATUS', `未知巡查状态: ${rec.status}`);
    if (!rec.fields || !rec.fields.description) return fail('MISSING_REQUIRED_FIELD', 'description 必填');
    const res = await db.query(
      `INSERT INTO public.grid_inspection_records
        (area_team, inspection_date, personnel_name, grid_level, position, violator_name, report_status,
         violation_behavior, created_at, updated_at, client_request_id, submitter_user_id, submitter_employee_id,
         submitter_name, town, department, status, payload)
       VALUES ($1,$2,$3,'乡镇',$4,$5,$6,$7,$8,$8,$9,$10,$11,$12,$13,'',$14,$15::jsonb)
       RETURNING id`,
      [
        rec.fields.area_team || '', rec.fields.inspection_date || null, person.name, rec.fields.position || '',
        rec.fields.violator_name || '', rec.status, rec.fields.description, new Date(Number(rec.created_time)).toISOString(),
        `feishu:${BATCH_ID}:${legacyId}`, person.userId, person.empId, person.name, rec.fields.town || '',
        status, JSON.stringify(rec.fields),
      ]
    );
    const id = res.rows[0].id;
    await upsertLedger(db, { entity, legacyId, normalized: normalizedPatrol(rec), payloadSha: sha256(JSON.stringify(rec)), status: 'mapped', lineNo, targetTable: 'grid_inspection_records', targetId: id });
    return { imported: true, targetTable: 'grid_inspection_records', targetId: id };
  }

  if (entity === 'hazard') {
    const person = personMap[rec.responsible_code];
    if (!person) return fail('OWNER_NOT_FOUND', `responsible_code ${rec.responsible_code} 无员工映射`);
    const status = HAZARD_STATUS_MAP[rec.fields && rec.fields.status];
    if (!status) return fail('UNSUPPORTED_STATUS', `未知隐患状态: ${rec.fields && rec.fields.status}`);
    if (!rec.fields || !rec.fields.description || !rec.fields.location) {
      return fail('MISSING_REQUIRED_FIELD', 'location 或 description 缺失，需人工确认');
    }
    const createdIso = new Date(Number(rec.created_time)).toISOString();
    const res = await db.query(
      `INSERT INTO public.hazards
        (hazard_date, township, category, level, description, location, measure, deadline, checker,
         responsible_dept, fixer, status, created_at, updated_at, is_deleted, checker_id, fixer_id,
         submitter_user_id, submitter_employee_id, submitter_name, source, rectify_photos, ai_fill, sync_revision)
       VALUES ($1,$2,$3,$4,$5,$6,'',$7,$8,$9,$8,$10,$11,$11,false,$12,$12,$13,$14,$15,'feishu_migration','[]'::jsonb,'{}'::jsonb,1)
       RETURNING id`,
      [
        dateOf(rec.created_time), rec.fields.township || '', rec.fields.category || '', rec.fields.level || '一般隐患',
        rec.fields.description, rec.fields.location, rec.fields.deadline || null, person.name, '',
        status, createdIso, person.empId, person.userId, person.empId, person.name,
      ]
    );
    const id = res.rows[0].id;
    await upsertLedger(db, { entity, legacyId, normalized: normalizedHazard(rec), payloadSha: sha256(JSON.stringify(rec)), status: 'mapped', lineNo, targetTable: 'hazards', targetId: id });
    return { imported: true, targetTable: 'hazards', targetId: id };
  }

  if (entity === 'training') {
    const person = personMap[rec.subject_code];
    if (!person) return fail('OWNER_NOT_FOUND', `subject_code ${rec.subject_code} 无员工映射`);
    const kind = TRAINING_KIND_MAP[rec.fields && rec.fields.activity_kind];
    if (!kind) return fail('UNSUPPORTED_STATUS', `未知培训类型: ${rec.fields && rec.fields.activity_kind}`);
    const res = await db.query(
      `INSERT INTO public.training_activity_records
        (record_no, batch_no, activity_kind, training_category, state_code, no_reason, submitter_user_id,
         submitter_employee_id, submitter_name, submitter_dept, town, month, train_date, subject_employee_id,
         subject_code_snapshot, subject_name_snapshot, review_status, record_status, version, client_request_id,
         remark, sync_revision, migration_batch_id)
       VALUES ($1,$2,$3,'',$4,$5,$6,$7,$8,'',$9,$10,$11,$7,$12,$13,'approved','active',1,$14,$15,1,$2)
       RETURNING id`,
      [
        `TRN-${legacyId}`, BATCH_ID, kind, rec.fields.state_code || 'uploaded', rec.fields.no_reason || null,
        person.userId, person.empId, person.name, rec.fields.town || '合成镇', rec.fields.month || '2026-12',
        rec.fields.train_date || null, rec.subject_code || person.employeeCode, person.name,
        `feishu:${BATCH_ID}:${legacyId}`, rec.fields.remark || '',
      ]
    );
    const id = res.rows[0].id;
    await upsertLedger(db, { entity, legacyId, normalized: normalizedTraining(rec), payloadSha: sha256(JSON.stringify(rec)), status: 'mapped', lineNo, targetTable: 'training_activity_records', targetId: id });
    return { imported: true, targetTable: 'training_activity_records', targetId: id };
  }

  if (entity === 'attachment') {
    const parent = attachmentParentIndex[rec.parent_legacy_id];
    if (!parent) return fail('PARENT_NOT_FOUND', `附件 ${legacyId} 找不到已映射父记录 ${rec.parent_legacy_id}`);
    const objectKey = `legacy-migrated/${BATCH_ID}/${rec.legacy_id}/${rec.name}`;
    const res = await db.query(
      `INSERT INTO public.biz_attachments
        (biz_type, biz_id, slot, sort_no, storage_provider, bucket, object_key, original_name, mime_type,
         size_bytes, sha256, status, uploader_user_id, uploader_employee_id, legacy_feishu_file_token,
         legacy_source_base, migration_batch_id, bound_at)
       VALUES ($1,$2,'legacy',0,'cos','synthetic-bucket',$3,$4,$5,$6,$7,'bound',9901,9901,$8,'feishu_bitable',$9,NOW())
       RETURNING id`,
      [parent.bizType, parent.targetId, objectKey, rec.name, rec.mime_type, rec.size, rec.sha256, rec.legacy_id, BATCH_ID]
    );
    const id = res.rows[0].id;
    await upsertLedger(db, { entity, legacyId, parentLegacyId: rec.parent_legacy_id, normalized: normalizedAttachment(rec), payloadSha: sha256(JSON.stringify(rec)), status: 'mapped', lineNo, targetTable: 'biz_attachments', targetId: id });
    return { imported: true, targetTable: 'biz_attachments', targetId: id };
  }
  return fail('UNSUPPORTED_ENTITY', `未知实体 ${entity}`);
}

function normalizedPatrol(rec) {
  return { legacy_id: rec.legacy_id, owner_employee_code: rec.inspector_code, status: PATROL_STATUS_MAP[rec.status], description: rec.fields.description, inspection_date: rec.fields.inspection_date, town: rec.fields.town, created_time: rec.created_time };
}
function normalizedHazard(rec) {
  return { legacy_id: rec.legacy_id, owner_employee_code: rec.responsible_code, status: HAZARD_STATUS_MAP[rec.fields.status], description: rec.fields.description, location: rec.fields.location, deadline: rec.fields.deadline, town: rec.fields.township, created_time: rec.created_time };
}
function normalizedTraining(rec) {
  return { legacy_id: rec.legacy_id, owner_employee_code: rec.subject_code, activity_kind: rec.fields.activity_kind, state_code: rec.fields.state_code, town: rec.fields.town, month: rec.fields.month, train_date: rec.fields.train_date, created_time: rec.created_time };
}
function normalizedAttachment(rec) {
  return { legacy_id: rec.legacy_id, parent_legacy_id: rec.parent_legacy_id, original_name: rec.name, mime_type: rec.mime_type, size_bytes: rec.size, sha256: rec.sha256 };
}

async function runImport(db, fixture, personMap, { stopAfter = null, repairMalformed = false } = {}) {
  const stats = { processed: 0, imported: 0, skipped: 0, failed: 0, interrupted: false };
  // Build global line sequence
  const all = [];
  let line = 0;
  for (const p of fixture.patrols) all.push({ entity: 'patrol', rec: p, lineNo: ++line });
  for (const h of fixture.hazards) all.push({ entity: 'hazard', rec: h, lineNo: ++line });
  for (const t of fixture.trainings) all.push({ entity: 'training', rec: t, lineNo: ++line });
  const total = all.length + fixture.attachments.length;
  line = total - fixture.attachments.length;
  for (const a of fixture.attachments) all.push({ entity: 'attachment', rec: a, lineNo: ++line });

  // Upsert batch; resume from checkpoint when already running.
  const existing = await db.query('SELECT * FROM public.legacy_migration_batches WHERE batch_id=$1', [BATCH_ID]);
  let startCheckpoint = existing.rows[0] ? Number(existing.rows[0].checkpoint_line || 0) : 0;
  if (repairMalformed) {
    const rep = await db.query(`SELECT line_no FROM public.legacy_migration_failures WHERE batch_id=$1 AND legacy_id='rec_hazard_005'`, [BATCH_ID]);
    if (rep.rows[0]) {
      startCheckpoint = Math.min(startCheckpoint, Number(rep.rows[0].line_no) - 1);
      await db.query(`DELETE FROM public.legacy_migration_failures WHERE batch_id=$1 AND line_no=$2`, [BATCH_ID, rep.rows[0].line_no]);
    }
  }
  if (!existing.rows[0]) {
    await db.query(
      `INSERT INTO public.legacy_migration_batches (batch_id, source_file, source_sha256, dry_run, status, total_lines, checkpoint_line)
       VALUES ($1,$2,$3,false,'running',$4,0)`,
      [BATCH_ID, 'synthetic-feishu-fixtures.json', sha256(JSON.stringify(fixture)), total]
    );
  } else {
    await db.query(`UPDATE public.legacy_migration_batches SET status='running', updated_at=NOW() WHERE batch_id=$1`, [BATCH_ID]);
  }

  const parentIndex = {};
  const pre = await db.query(`SELECT entity, legacy_id, target_table, target_pg_id FROM public.legacy_migration_records WHERE source=$1 AND status='mapped'`, [SOURCE]);
  for (const r of pre.rows) parentIndex[r.legacy_id] = { bizType: r.entity === 'patrol' ? 'patrol' : r.entity === 'hazard' ? 'hazard' : r.entity, targetId: r.target_pg_id };

  for (const item of all) {
    if (item.lineNo <= startCheckpoint) continue;
    if (stopAfter != null && stats.processed >= stopAfter) {
      stats.interrupted = true;
      break;
    }
    let rec = item.rec;
    if (item.entity === 'hazard' && rec.malformed) {
      const failureAlready = await db.query(`SELECT 1 FROM public.legacy_migration_failures WHERE batch_id=$1 AND line_no=$2`, [BATCH_ID, item.lineNo]);
      if (failureAlready.rows[0] && !repairMalformed) {
        stats.skipped++;
        await db.query(`UPDATE public.legacy_migration_batches SET checkpoint_line=$2 WHERE batch_id=$1`, [BATCH_ID, item.lineNo]);
        continue;
      }
      if (repairMalformed) {
        // 人工确认后的修复：补全合成位置字段（仅演练 fixture 修复，不代表生产自动猜测）
        rec = JSON.parse(JSON.stringify(rec));
        rec.fields.location = '人工确认合成点位5';
        delete rec.malformed;
      }
    }
    const result = await importEntity(db, item.entity, rec, item.lineNo, personMap, parentIndex, {});
    stats.processed++;
    if (result.imported) {
      stats.imported++;
      await db.query(`DELETE FROM public.legacy_migration_failures WHERE batch_id=$1 AND line_no=$2`, [BATCH_ID, item.lineNo]);
      if (result.targetId) parentIndex[rec.legacy_id] = { bizType: item.entity, targetId: result.targetId };
    } else if (result.skipped) {
      stats.skipped++;
    } else if (result.failed) {
      stats.failed++;
    }
    const checkpoint = item.lineNo;
    await db.query(
      `UPDATE public.legacy_migration_batches
          SET processed_lines=$2, checkpoint_line=$3, staged_count=$4, failed_count=$5, updated_at=NOW()
        WHERE batch_id=$1`,
      [BATCH_ID, checkpoint, checkpoint, (await db.query(`SELECT count(*)::int AS n FROM public.legacy_migration_records WHERE batch_id=$1 AND status='mapped'`, [BATCH_ID])).rows[0].n, (await db.query(`SELECT count(*)::int AS n FROM public.legacy_migration_failures WHERE batch_id=$1`, [BATCH_ID])).rows[0].n]
    );
  }

  if (!stats.interrupted) {
    const failedCount = (await db.query(`SELECT count(*)::int AS n FROM public.legacy_migration_failures WHERE batch_id=$1`, [BATCH_ID])).rows[0].n;
    const mappedCount = (await db.query(`SELECT count(*)::int AS n FROM public.legacy_migration_records WHERE batch_id=$1 AND status='mapped'`, [BATCH_ID])).rows[0].n;
    await db.query(
      `UPDATE public.legacy_migration_batches
          SET status=$2, processed_lines=$3, checkpoint_line=$3, staged_count=$4, failed_count=$5, completed_at=NOW(), updated_at=NOW()
        WHERE batch_id=$1`,
      [BATCH_ID, failedCount > 0 ? 'completed_with_errors' : 'completed', total, mappedCount, failedCount]
    );
  }
  return stats;
}

async function main() {
  const fixture = buildFixture();
  fs.writeFileSync(FIXTURE_PATH, JSON.stringify(fixture, null, 2), 'utf8');
  const db = new Client(DB);
  await db.connect();

  await db.query('BEGIN');
  await cleanupSynthetic(db);
  await db.query('COMMIT');
  const personMap = await ensureSyntheticEmployees(db, fixture.persons);

  // Phase 1: simulate interruption after 2 records.
  const phase1 = await runImport(db, fixture, personMap, { stopAfter: 2 });
  const afterPhase1 = await db.query(`SELECT status, processed_lines, checkpoint_line, failed_count FROM public.legacy_migration_batches WHERE batch_id=$1`, [BATCH_ID]);
  check('migration_interrupted_at_checkpoint',
    phase1.interrupted === true && afterPhase1.rows[0].status === 'running' && Number(afterPhase1.rows[0].checkpoint_line) === 2,
    { phase1, batch: afterPhase1.rows[0] });

  // Phase 2: resume, malformed record recorded as partial failure.
  const phase2 = await runImport(db, fixture, personMap);
  const afterPhase2 = await db.query(`SELECT status, processed_lines, checkpoint_line, staged_count, failed_count FROM public.legacy_migration_batches WHERE batch_id=$1`, [BATCH_ID]);
  const failureRows = await db.query(`SELECT entity, legacy_id, error_code FROM public.legacy_migration_failures WHERE batch_id=$1 ORDER BY line_no`, [BATCH_ID]);
  check('migration_resume_records_partial_failure',
    afterPhase2.rows[0].status === 'completed_with_errors' && Number(afterPhase2.rows[0].failed_count) === 1 && failureRows.rows[0].error_code === 'MISSING_REQUIRED_FIELD',
    { phase2, batch: afterPhase2.rows[0], failures: failureRows.rows });

  const countsPhase2 = {};
  for (const table of ['grid_inspection_records', 'hazards', 'training_activity_records', 'biz_attachments']) {
    countsPhase2[table] = (await db.query(`SELECT count(*)::int AS n FROM public.${table}`)).rows[0].n;
  }

  // Phase 3: repeat import must be idempotent.
  const phase3 = await runImport(db, fixture, personMap);
  const countsPhase3 = {};
  for (const table of ['grid_inspection_records', 'hazards', 'training_activity_records', 'biz_attachments']) {
    countsPhase3[table] = (await db.query(`SELECT count(*)::int AS n FROM public.${table}`)).rows[0].n;
  }
  check('migration_repeat_import_idempotent',
    phase3.imported === 0 && JSON.stringify(countsPhase2) === JSON.stringify(countsPhase3),
    { phase3, countsPhase2, countsPhase3 });

  // Phase 4: repair malformed record and recover (same legacy id, no duplicate).
  const phase4 = await runImport(db, fixture, personMap, { repairMalformed: true });
  const batchFinal = (await db.query(`SELECT status, staged_count, failed_count FROM public.legacy_migration_batches WHERE batch_id=$1`, [BATCH_ID])).rows[0];
  const finalFailures = (await db.query(`SELECT count(*)::int AS n FROM public.legacy_migration_failures WHERE batch_id=$1`, [BATCH_ID])).rows[0].n;
  check('migration_partial_failure_repaired_without_duplicate',
    phase4.imported === 1 && batchFinal.status === 'completed' && Number(batchFinal.failed_count) === 0 && finalFailures === 0,
    { phase4, batchFinal, finalFailures });

  // Reconciliation checks
  const patrolDb = await db.query(`SELECT r.id, r.area_team, r.inspection_date::text AS inspection_date, r.status, r.submitter_name, r.violator_name, r.payload,
    extract(epoch from r.created_at)*1000 AS created_ms, m.legacy_id
    FROM public.grid_inspection_records r JOIN public.legacy_migration_records m ON m.target_table='grid_inspection_records' AND m.target_pg_id=r.id
    WHERE m.source=$1 AND m.entity='patrol' ORDER BY m.legacy_id`, [SOURCE]);
  const hazardDb = await db.query(`SELECT h.id, h.description, h.location, h.status, h.fixer, h.deadline::text AS deadline, h.created_at::date::text AS created_date, m.legacy_id
    FROM public.hazards h JOIN public.legacy_migration_records m ON m.target_table='hazards' AND m.target_pg_id=h.id
    WHERE m.source=$1 AND m.entity='hazard' ORDER BY m.legacy_id`, [SOURCE]);
  const trainingDb = await db.query(`SELECT t.id, t.activity_kind, t.state_code, t.town, t.month, t.train_date::text AS train_date, t.submitter_name, m.legacy_id
    FROM public.training_activity_records t JOIN public.legacy_migration_records m ON m.target_table='training_activity_records' AND m.target_pg_id=t.id
    WHERE m.source=$1 AND m.entity='training' ORDER BY m.legacy_id`, [SOURCE]);
  const attDb = await db.query(`SELECT a.id, a.legacy_feishu_file_token, a.biz_type, a.biz_id, a.original_name, a.size_bytes, a.sha256, a.status, m.legacy_id
    FROM public.biz_attachments a JOIN public.legacy_migration_records m ON m.target_table='biz_attachments' AND m.target_pg_id=a.id
    WHERE m.source=$1 AND m.entity='attachment' ORDER BY m.legacy_id`, [SOURCE]);

  check('reconcile_row_counts',
    patrolDb.rows.length === fixture.patrols.length && hazardDb.rows.length === fixture.hazards.length && trainingDb.rows.length === fixture.trainings.length && attDb.rows.length === fixture.attachments.length,
    { patrol: patrolDb.rows.length, hazard: hazardDb.rows.length, training: trainingDb.rows.length, attachment: attDb.rows.length });

  const expectedHazardDist = {};
  for (const h of fixture.hazards) {
    const s = HAZARD_STATUS_MAP[h.fields.status];
    expectedHazardDist[s] = (expectedHazardDist[s] || 0) + 1;
  }
  const actualHazardDist = {};
  for (const h of hazardDb.rows) actualHazardDist[h.status] = (actualHazardDist[h.status] || 0) + 1;
  check('reconcile_hazard_status_distribution',
    JSON.stringify(Object.keys(expectedHazardDist).sort().map((k) => [k, expectedHazardDist[k]])) === JSON.stringify(Object.keys(actualHazardDist).sort().map((k) => [k, actualHazardDist[k]])),
    { expectedHazardDist, actualHazardDist });

  const personByCode = Object.fromEntries(Object.values(personMap).map((p) => [p.employeeCode, p.name]));
  const patrolOk = patrolDb.rows.every((r) => {
    const src = fixture.patrols.find((p) => p.legacy_id === r.legacy_id);
    return r.status === PATROL_STATUS_MAP[src.status]
      && r.submitter_name === personByCode[src.inspector_code]
      && r.inspection_date === src.fields.inspection_date
      && Math.abs(Number(r.created_ms) - Number(src.created_time)) < 1000;
  });
  const hazardOk = hazardDb.rows.every((r) => {
    const src = fixture.hazards.find((h) => h.legacy_id === r.legacy_id);
    return r.status === HAZARD_STATUS_MAP[src.fields.status] && r.fixer === personByCode[src.responsible_code] && (r.deadline || null) === (src.fields.deadline || null);
  });
  const trainingOk = trainingDb.rows.every((r) => {
    const src = fixture.trainings.find((t) => t.legacy_id === r.legacy_id);
    return r.activity_kind === src.fields.activity_kind && r.state_code === src.fields.state_code && r.town === src.fields.town && r.month === src.fields.month;
  });
  check('reconcile_owner_status_time_fields', patrolOk && hazardOk && trainingOk, { patrolOk, hazardOk, trainingOk });

  const attOk = attDb.rows.every((a) => {
    const src = fixture.attachments.find((x) => x.legacy_id === a.legacy_id);
    return a.legacy_feishu_file_token === src.legacy_id && a.original_name === src.name && Number(a.size_bytes) === src.size && a.sha256 === src.sha256
      && (a.biz_type === 'hazard' || a.biz_type === 'patrol') && a.status === 'bound';
  });
  const linkedAttachments = await db.query(`SELECT a.legacy_feishu_file_token, a.biz_type, a.biz_id, h.id AS hazard_id, r.id AS patrol_id
    FROM public.biz_attachments a
    LEFT JOIN public.hazards h ON a.biz_type='hazard' AND h.id=a.biz_id
    LEFT JOIN public.grid_inspection_records r ON a.biz_type='patrol' AND r.id=a.biz_id
    WHERE a.migration_batch_id=$1 ORDER BY a.id`, [BATCH_ID]);
  check('attachment_metadata_linked_to_business_record',
    attOk && linkedAttachments.rows.every((x) => (x.biz_type === 'hazard' ? x.hazard_id != null : x.patrol_id != null)),
    { attachments: linkedAttachments.rows.map((x) => ({ token: x.legacy_feishu_file_token, type: x.biz_type, id: x.biz_id })) });

  // Verify id mapping covers every legacy id uniquely.
  const ledger = await db.query(`SELECT entity, legacy_id, target_table, target_pg_id, status FROM public.legacy_migration_records WHERE batch_id=$1 ORDER BY entity, legacy_id`, [BATCH_ID]);
  const totalExpected = fixture.patrols.length + fixture.hazards.length + fixture.trainings.length + fixture.attachments.length;
  check('legacy_to_pg_id_mapping_complete_and_unique',
    ledger.rows.length === totalExpected && new Set(ledger.rows.map((x) => `${x.entity}:${x.legacy_id}`)).size === totalExpected && ledger.rows.every((x) => x.target_table && x.target_pg_id != null && x.status === 'mapped'),
    { expected: totalExpected, actual: ledger.rows.length });

  const result = {
    batch_id: BATCH_ID,
    fixture_sha256: sha256(JSON.stringify(fixture)),
    phases: { phase1, phase2, phase3, phase4 },
    counts: { phase2: countsPhase2, phase3: countsPhase3, final: {
      patrol: patrolDb.rows.length, hazard: hazardDb.rows.length, training: trainingDb.rows.length, attachment: attDb.rows.length,
    } },
    hazard_status_distribution: actualHazardDist,
    unresolved_manual_fields: [
      '飞书人员姓名/手机号可能存在重名或空号：只接受员工工号/手机号/主键精确匹配，姓名不参与自动身份映射',
      '未知飞书状态值、缺少位置/描述等必填字段会进入 legacy_migration_failures，需人工确认后修复重跑',
      '飞书附件二进制内容需另行导出并回填 COS；本演练只验证元数据、file_token 映射和业务绑定',
      '历史审批人/抄送人等审批流字段在 PG 正式表无一一对应字段，需人工确认是否保留到附件或备注',
      'created_time 仅精确到日期用于业务日期，原始毫秒时间保留在 legacy_migration_records.normalized',
    ],
    checks: checks.map((c) => ({ name: c.name, ok: c.ok })),
  };
  fs.writeFileSync(OUT_PATH, JSON.stringify(result, null, 2), 'utf8');
  await db.end();

  const failed = checks.filter((c) => !c.ok);
  console.log(`SUMMARY total=${checks.length} passed=${checks.length - failed.length} failed=${failed.length}`);
  if (failed.length) process.exitCode = 1;
}

main().catch((e) => { console.error('FATAL', e && e.stack ? e.stack : e); process.exitCode = 2; });
