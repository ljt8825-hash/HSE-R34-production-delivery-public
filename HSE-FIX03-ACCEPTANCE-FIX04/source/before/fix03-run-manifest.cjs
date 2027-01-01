'use strict';

/**
 * FIX03-ACCEPTANCE-FIX03 WP-A/WP-B: persistent run manifests, durable atomic
 * writes, proof-based crash recovery and truthful aggregate status.
 *
 * Safety invariants:
 * - A manifest is written durably (fsync temp file -> atomic rename -> fsync
 *   parent directory where supported) before/after captured records. On
 *   Windows, directory fsync is unsupported by Node and is explicitly
 *   reported as unsupported rather than being treated as proven durability.
 * - Transactional seeders persist IDs + immutable proofs BEFORE COMMIT, so a
 *   crash after COMMIT but before any post-commit manifest write is still
 *   recoverable. If a committed row is missing from the manifest, cleanup can
 *   discover it only through unique run-scoped ownership proofs.
 * - Recovery ALWAYS re-validates schema and live PostgreSQL identity before
 *   any DELETE. Only rows whose captured ID AND immutable run proof match are
 *   deleted. Rows that cannot be proven are preserved and reported as
 *   preservedUncertain; they are never auto-deleted.
 * - Any manifest requiring manual review never yields allOk=true and never
 *   yields exit code 0.
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const safety = require('./fix03-test-safety.cjs');

const MANIFEST_SCHEMA_VERSION = 'HSE-FIX03-ACCEPTANCE-FIX03-RUN-MANIFEST-1.1.0';
const SUPPORTED_MANIFEST_SCHEMA_VERSIONS = Object.freeze([
  'HSE-FIX03-ACCEPTANCE-FIX02-RUN-MANIFEST-1.0.0',
  MANIFEST_SCHEMA_VERSION,
]);
const MANIFEST_STATUSES = Object.freeze(['active', 'pending_commit', 'cleaned', 'recovered', 'manual_review']);
const TERMINAL_STATUSES = Object.freeze(['cleaned', 'recovered', 'manual_review']);
const RECORD_KINDS = Object.freeze(['employee', 'user', 'binding', 'hazard', 'patrol', 'attachment']);
const OVERALL_STATUS = Object.freeze({
  ALL_AUTO_SUCCESS: 'all_auto_success',
  MANUAL_REVIEW_REQUIRED: 'manual_review_required',
  RECOVERY_FAILED: 'recovery_failed',
  INPUT_OR_IDENTITY_ERROR: 'input_or_identity_error',
});
const RECOVERY_EXIT_CODES = Object.freeze({
  [OVERALL_STATUS.ALL_AUTO_SUCCESS]: 0,
  [OVERALL_STATUS.RECOVERY_FAILED]: 1,
  [OVERALL_STATUS.INPUT_OR_IDENTITY_ERROR]: 2,
  [OVERALL_STATUS.MANUAL_REVIEW_REQUIRED]: 3,
});
const EMPTY_RECORDS = () => ({ employee: [], user: [], binding: [], hazard: [], patrol: [], attachment: [] });

function nowIso() { return new Date().toISOString(); }

function manifestError(code, message, cause) {
  const err = new Error(message);
  err.code = code;
  if (cause) {
    err.causeCode = cause.code || null;
    err.originalMessage = cause.message || String(cause);
  }
  return err;
}

function assertManifest(condition, code, message, cause) {
  if (!condition) throw manifestError(code, message, cause);
}

function resolveManifestDir(serverDir) {
  return process.env.FIX03_MANIFEST_DIR || path.resolve(serverDir || path.join(__dirname, '..', '..'), '..', '..', 'run-manifests');
}

function manifestFilePath(dir, runTag) {
  if (!/^[A-Za-z0-9_.-]+$/.test(String(runTag || ''))) throw manifestError('MANIFEST_INVALID_RUN_TAG', 'invalid runTag for manifest path');
  return path.join(dir, `${runTag}.json`);
}

function isPlainObject(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }

function validateManifest(manifest, options = {}) {
  assertManifest(isPlainObject(manifest), 'MANIFEST_SCHEMA_INVALID', 'manifest must be a JSON object');
  assertManifest(SUPPORTED_MANIFEST_SCHEMA_VERSIONS.includes(manifest.schemaVersion), 'MANIFEST_SCHEMA_VERSION_UNSUPPORTED', `unsupported manifest schemaVersion: ${manifest.schemaVersion}`);
  assertManifest(typeof manifest.runTag === 'string' && /^[A-Za-z0-9_.-]+$/.test(manifest.runTag), 'MANIFEST_SCHEMA_INVALID', 'manifest.runTag missing or invalid');
  if (options.expectedRunTag) {
    assertManifest(manifest.runTag === options.expectedRunTag, 'MANIFEST_RUN_TAG_MISMATCH', `manifest runTag ${manifest.runTag} does not match file ${options.expectedRunTag}`);
  }
  assertManifest(MANIFEST_STATUSES.includes(manifest.status), 'MANIFEST_SCHEMA_INVALID', `manifest.status invalid: ${manifest.status}`);
  assertManifest(isPlainObject(manifest.database), 'MANIFEST_SCHEMA_INVALID', 'manifest.database missing');
  assertManifest(typeof manifest.database.host === 'string' && manifest.database.host.length > 0, 'MANIFEST_SCHEMA_INVALID', 'manifest.database.host missing');
  assertManifest(Number.isInteger(Number(manifest.database.port)), 'MANIFEST_SCHEMA_INVALID', 'manifest.database.port invalid');
  assertManifest(typeof manifest.database.user === 'string' && manifest.database.user.length > 0, 'MANIFEST_SCHEMA_INVALID', 'manifest.database.user missing');
  assertManifest(typeof manifest.database.database === 'string' && manifest.database.database.length > 0, 'MANIFEST_SCHEMA_INVALID', 'manifest.database.database missing');
  assertManifest(typeof manifest.appid === 'string' && manifest.appid.length > 0, 'MANIFEST_SCHEMA_INVALID', 'manifest.appid missing');
  for (const key of ['phones', 'employeeCodes', 'openids']) {
    assertManifest(Array.isArray(manifest[key]) && manifest[key].length > 0 && manifest[key].every((x) => typeof x === 'string' && x.length > 0), 'MANIFEST_SCHEMA_INVALID', `manifest.${key} must be a non-empty string array`);
  }
  assertManifest(isPlainObject(manifest.records), 'MANIFEST_SCHEMA_INVALID', 'manifest.records missing');
  for (const kind of RECORD_KINDS) {
    const arr = manifest.records[kind];
    assertManifest(Array.isArray(arr), 'MANIFEST_SCHEMA_INVALID', `manifest.records.${kind} must be an array`);
    for (const rec of arr) {
      assertManifest(isPlainObject(rec), 'MANIFEST_SCHEMA_INVALID', `manifest.records.${kind} entry must be an object`);
      const id = Number(rec.id);
      assertManifest(Number.isFinite(id) && Number.isInteger(id) && id > 0, 'MANIFEST_SCHEMA_INVALID', `manifest.records.${kind} entry has invalid id`);
    }
  }
  assertManifest(manifest.attempts === undefined || (Number.isInteger(manifest.attempts) && manifest.attempts >= 0), 'MANIFEST_SCHEMA_INVALID', 'manifest.attempts invalid');
  assertManifest(manifest.cleanupHistory === undefined || Array.isArray(manifest.cleanupHistory), 'MANIFEST_SCHEMA_INVALID', 'manifest.cleanupHistory invalid');
  for (const legacy of ['employeeIds', 'userIds', 'bindingIds', 'hazardIds', 'patrolIds', 'attachmentIds']) {
    assertManifest(manifest[legacy] === undefined || Array.isArray(manifest[legacy]), 'MANIFEST_SCHEMA_INVALID', `manifest.${legacy} invalid`);
  }
  return manifest;
}

function createManifest({ runTag, db, appid, identities }) {
  const base = {
    schemaVersion: MANIFEST_SCHEMA_VERSION,
    runTag,
    createdAt: nowIso(),
    updatedAt: nowIso(),
    status: 'active',
    ownerPid: process.pid,
    database: { host: db.host, port: db.port, user: db.user, database: db.database },
    appid,
    phones: identities.phones,
    employeeCodes: identities.employeeCodes,
    openids: Object.values(identities.openids),
    records: EMPTY_RECORDS(),
    // Legacy flat arrays are informational only; strict cleanup uses records
    // with proofs and run-scoped discovery. They are kept in sync for humans.
    employeeIds: [], userIds: [], bindingIds: [], hazardIds: [], patrolIds: [], attachmentIds: [],
    attempts: 0,
    cleanupHistory: [],
  };
  return validateManifest(base);
}

function fsyncDirectory(dir, io, options = {}) {
  let dfd = null;
  try {
    dfd = io.openSync(dir, 'r');
    io.fsyncSync(dfd);
    io.closeSync(dfd);
    return { supported: true, synced: true, reason: null };
  } catch (e) {
    if (dfd !== null) { try { io.closeSync(dfd); } catch (_) {} }
    // Windows Node cannot fsync a directory handle (EPERM). Surface this as
    // unsupported capability; never claim directory-entry durability there.
    if ((io === fs || io.__wrapsRealFs === true || options.fsWrapsRealFs === true) && process.platform === 'win32' && ['EPERM', 'EACCES', 'EISDIR', 'EINVAL', 'ENOTSUP', 'EBADF'].includes(e && e.code)) {
      return { supported: false, synced: false, reason: 'windows_directory_fsync_unsupported', errorCode: e.code };
    }
    throw e;
  }
}

function writeManifestAtomic(file, manifest, options = {}) {
  validateManifest(manifest);
  manifest.updatedAt = nowIso();
  const io = options.fs || fs;
  const dir = path.dirname(file);
  const tmp = `${file}.${process.pid}.${Date.now()}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  const data = JSON.stringify(manifest, null, 2) + '\n';
  let fd = null;
  let stage = 'write';
  try {
    fd = io.openSync(tmp, 'wx', 0o600);
    io.writeFileSync(fd, data, 'utf8');
    stage = 'fsync_file';
    io.fsyncSync(fd);
    io.closeSync(fd);
    fd = null;
    stage = 'rename';
    io.renameSync(tmp, file);
    stage = 'fsync_dir';
    fsyncDirectory(dir, io, options);
    return file;
  } catch (e) {
    if (fd !== null) { try { io.closeSync(fd); } catch (_) {} }
    try { if (io.existsSync(tmp)) io.unlinkSync(tmp); } catch (_) {}
    if (e && typeof e.code === 'string' && e.code.startsWith('MANIFEST_')) throw e;
    const code = stage === 'write' ? 'MANIFEST_WRITE_FAILED'
      : stage === 'fsync_file' ? 'MANIFEST_FSYNC_FILE_FAILED'
        : stage === 'rename' ? 'MANIFEST_RENAME_FAILED' : 'MANIFEST_FSYNC_DIR_FAILED';
    throw manifestError(code, `durable manifest write failed at stage ${stage}: ${e && e.message || e}`, e);
  }
}

function readManifest(file) {
  let raw;
  try {
    raw = fs.readFileSync(file, 'utf8');
  } catch (e) {
    throw manifestError('MANIFEST_READ_FAILED', `cannot read manifest ${file}: ${e.message}`, e);
  }
  let manifest;
  try {
    manifest = JSON.parse(raw);
  } catch (e) {
    throw manifestError('MANIFEST_JSON_INVALID', `manifest is not valid JSON (${file}): ${e.message}`, e);
  }
  const expectedRunTag = path.basename(file).endsWith('.json') ? path.basename(file, '.json') : null;
  return validateManifest(manifest, { expectedRunTag });
}

function addRecord(manifest, kind, record, legacyKey) {
  if (!manifest.records) manifest.records = EMPTY_RECORDS();
  if (!Array.isArray(manifest.records[kind])) manifest.records[kind] = [];
  const id = Number(record.id);
  if (!Number.isFinite(id)) throw new Error(`invalid ${kind} id: ${record.id}`);
  const normalized = { ...record, id };
  const existing = manifest.records[kind].find((x) => Number(x.id) === id);
  if (!existing) manifest.records[kind].push(normalized);
  if (legacyKey && Array.isArray(manifest[legacyKey]) && !manifest[legacyKey].includes(id)) manifest[legacyKey].push(id);
  return manifest;
}

function recordsOf(manifest, kind) {
  const arr = manifest && manifest.records && manifest.records[kind];
  return Array.isArray(arr) ? arr : [];
}

function inList(v, arr) { return arr.map(Number).includes(Number(v)); }

function mergeCandidates(manifestKindRecords, discoveredRows, toRecord, proofLabel) {
  const candidates = [];
  const added = [];
  const seen = new Set();
  for (const rec of manifestKindRecords) {
    candidates.push(rec);
    seen.add(Number(rec.id));
  }
  for (const row of discoveredRows) {
    const rec = toRecord(row);
    const id = Number(rec.id);
    if (!seen.has(id)) {
      candidates.push(rec);
      seen.add(id);
      added.push({ kind: proofLabel.kind, id, proof: proofLabel.proof });
    }
  }
  return { candidates, added };
}

async function cleanupRunStrict(client, manifest) {
  validateManifest(manifest);
  safety.validateTargetConfig(manifest.database);
  const runTag = manifest.runTag;
  const phones = manifest.phones || [];
  const openids = manifest.openids || [];
  const employeeCodes = manifest.employeeCodes || [];
  const deleted = {
    outbox: 0, versions: 0, hazardAudit: 0, hazards: 0, patrolOutbox: 0, patrols: 0,
    attachments: 0, bindings: 0, loginAttempts: 0, users: 0, employees: 0,
  };
  const preservedUncertain = [];
  const skippedAbsent = [];
  const discoveredUnrecorded = [];
  const residual = { employees: 0, users: 0, bindings: 0, hazards: 0, patrols: 0, attachments: 0, outbox: 0, versions: 0 };
  const owned = { employee: [], user: [], binding: [], hazard: [], patrol: [], attachment: [] };

  await client.query('BEGIN');
  try {
    // ---- run-scoped discovery: covers committed rows whose IDs were not yet
    // persisted in the manifest (e.g. crash between DB COMMIT and manifest
    // write). Discovery uses only unique run identities/proofs; rows that
    // already have a manifest record keep that record for strict proof check.
    const dEmp = (await client.query(
      'SELECT id, phone, employee_code FROM public.employee WHERE phone = ANY($1::text[]) AND employee_code = ANY($2::text[])',
      [phones, employeeCodes]
    )).rows;
    const empMerge = mergeCandidates(recordsOf(manifest, 'employee'), dEmp,
      (row) => ({ id: Number(row.id), phone: row.phone, employeeCode: row.employee_code }),
      { kind: 'employee', proof: 'phone+employee_code in run manifest' });
    discoveredUnrecorded.push(...empMerge.added);
    const empCandidates = empMerge.candidates;
    const allEmpIds = empCandidates.map((e) => Number(e.id));

    const dUser = (await client.query(
      'SELECT id, username, phone, employee_id FROM public.users WHERE username = ANY($1::text[]) AND phone = ANY($1::text[])',
      [phones]
    )).rows;
    const userMerge = mergeCandidates(recordsOf(manifest, 'user'), dUser,
      (row) => ({ id: Number(row.id), username: row.username, phone: row.phone, employeeId: Number(row.employee_id) }),
      { kind: 'user', proof: 'username+phone in run manifest' });
    discoveredUnrecorded.push(...userMerge.added);
    const userCandidates = userMerge.candidates;
    const allUserIds = userCandidates.map((u) => Number(u.id));

    const dBind = (await client.query(
      'SELECT id, appid, openid, user_id, employee_id FROM public.wechat_user_bindings WHERE appid = $1 AND openid = ANY($2::text[])',
      [manifest.appid, openids]
    )).rows;
    const bindMerge = mergeCandidates(recordsOf(manifest, 'binding'), dBind,
      (row) => ({ id: Number(row.id), appid: row.appid, openid: row.openid, userId: Number(row.user_id), employeeId: Number(row.employee_id) }),
      { kind: 'binding', proof: 'appid+openid in run manifest' });
    discoveredUnrecorded.push(...bindMerge.added);
    const bindCandidates = bindMerge.candidates;

    const dHaz = (await client.query(
      'SELECT id, description, client_request_id FROM public.hazards WHERE description LIKE $1',
      [runTag + '%']
    )).rows;
    const hazMerge = mergeCandidates(recordsOf(manifest, 'hazard'), dHaz,
      (row) => ({ id: Number(row.id), descriptionPrefix: runTag, clientRequestId: row.client_request_id }),
      { kind: 'hazard', proof: 'description prefix equals runTag' });
    discoveredUnrecorded.push(...hazMerge.added);
    const hazCandidates = hazMerge.candidates;

    const dPatrol = allEmpIds.length ? (await client.query(
      'SELECT id, client_request_id, submitter_employee_id FROM public.grid_inspection_records WHERE submitter_employee_id = ANY($1::bigint[])',
      [allEmpIds]
    )).rows : [];
    const patrolMerge = mergeCandidates(recordsOf(manifest, 'patrol'), dPatrol,
      (row) => ({ id: Number(row.id), clientRequestId: row.client_request_id, submitterEmployeeId: Number(row.submitter_employee_id) }),
      { kind: 'patrol', proof: 'submitter_employee_id proven run employee' });
    discoveredUnrecorded.push(...patrolMerge.added);
    const patrolCandidates = patrolMerge.candidates;

    const dAtt = allUserIds.length ? (await client.query(
      'SELECT id, uploader_user_id, object_key FROM public.biz_attachments WHERE uploader_user_id = ANY($1::int[])',
      [allUserIds]
    )).rows : [];
    const attMerge = mergeCandidates(recordsOf(manifest, 'attachment'), dAtt,
      (row) => ({ id: Number(row.id), uploaderUserId: Number(row.uploader_user_id), objectKey: row.object_key }),
      { kind: 'attachment', proof: 'uploader_user_id proven run user' });
    discoveredUnrecorded.push(...attMerge.added);
    const attCandidates = attMerge.candidates;

    // ---- classify hazards (proof: id + description prefix + client_request_id) ----
    const hRecs = hazCandidates;
    if (hRecs.length) {
      const rows = (await client.query('SELECT id, description, client_request_id FROM public.hazards WHERE id = ANY($1::bigint[])', [hRecs.map((r) => r.id)])).rows;
      const byId = new Map(rows.map((r) => [Number(r.id), r]));
      for (const rec of hRecs) {
        const row = byId.get(Number(rec.id));
        if (!row) { skippedAbsent.push({ kind: 'hazard', id: rec.id }); continue; }
        const descOk = typeof row.description === 'string' && row.description.startsWith(runTag);
        const cidOk = !rec.clientRequestId || row.client_request_id === rec.clientRequestId;
        if (descOk && cidOk) owned.hazard.push({ ...rec, row });
        else preservedUncertain.push({ kind: 'hazard', id: rec.id, reason: 'description/client_request_id proof mismatch', observed: { description: row.description, client_request_id: row.client_request_id } });
      }
    }
    for (const rec of owned.hazard) {
      const id = rec.id;
      const o = await client.query("DELETE FROM public.pg_sync_outbox WHERE aggregate_type='hazard' AND aggregate_id=$1", [id]);
      deleted.outbox += o.rowCount || 0;
      const v = await client.query('DELETE FROM public.hazard_versions WHERE hazard_id=$1', [id]);
      deleted.versions += v.rowCount || 0;
      const a = await client.query("DELETE FROM public.sys_operation_log WHERE target_type='hazard' AND target_id=$1", [id]);
      deleted.hazardAudit += a.rowCount || 0;
      const h = await client.query('DELETE FROM public.hazards WHERE id=$1 AND description LIKE $2 AND ($3::text IS NULL OR client_request_id=$3)', [id, runTag + '%', rec.clientRequestId || null]);
      deleted.hazards += h.rowCount || 0;
    }

    // ---- classify patrols (proof: id + client_request_id + submitter in run employees) ----
    const pRecs = patrolCandidates;
    if (pRecs.length) {
      const rows = (await client.query('SELECT id, client_request_id, submitter_employee_id FROM public.grid_inspection_records WHERE id = ANY($1::bigint[])', [pRecs.map((r) => r.id)])).rows;
      const byId = new Map(rows.map((r) => [Number(r.id), r]));
      const empIds = allEmpIds;
      for (const rec of pRecs) {
        const row = byId.get(Number(rec.id));
        if (!row) { skippedAbsent.push({ kind: 'patrol', id: rec.id }); continue; }
        const cidOk = row.client_request_id === rec.clientRequestId;
        const submitterOk = !rec.submitterEmployeeId || Number(row.submitter_employee_id) === Number(rec.submitterEmployeeId);
        if (cidOk && submitterOk && inList(row.submitter_employee_id, empIds)) owned.patrol.push({ ...rec, row });
        else preservedUncertain.push({ kind: 'patrol', id: rec.id, reason: 'client_request_id/submitter proof mismatch', observed: { client_request_id: row.client_request_id, submitter_employee_id: row.submitter_employee_id } });
      }
    }
    for (const rec of owned.patrol) {
      const o = await client.query("DELETE FROM public.pg_sync_outbox WHERE aggregate_type='patrol' AND aggregate_id=$1", [rec.id]);
      deleted.patrolOutbox += o.rowCount || 0;
      const d = await client.query('DELETE FROM public.grid_inspection_records WHERE id=$1 AND client_request_id=$2', [rec.id, rec.clientRequestId]);
      deleted.patrols += d.rowCount || 0;
    }

    // ---- classify attachments (proof: id + uploader_user_id in run users + object_key) ----
    const aRecs = attCandidates;
    if (aRecs.length) {
      const rows = (await client.query('SELECT id, uploader_user_id, object_key FROM public.biz_attachments WHERE id = ANY($1::bigint[])', [aRecs.map((r) => r.id)])).rows;
      const byId = new Map(rows.map((r) => [Number(r.id), r]));
      const userIds = allUserIds;
      for (const rec of aRecs) {
        const row = byId.get(Number(rec.id));
        if (!row) { skippedAbsent.push({ kind: 'attachment', id: rec.id }); continue; }
        const uploaderOk = inList(row.uploader_user_id, userIds) && (!rec.uploaderUserId || Number(row.uploader_user_id) === Number(rec.uploaderUserId));
        const keyOk = !rec.objectKey || row.object_key === rec.objectKey;
        if (uploaderOk && keyOk) owned.attachment.push({ ...rec, row });
        else preservedUncertain.push({ kind: 'attachment', id: rec.id, reason: 'uploader/object_key proof mismatch', observed: { uploader_user_id: row.uploader_user_id, object_key: row.object_key } });
      }
    }
    for (const rec of owned.attachment) {
      const d = await client.query('DELETE FROM public.biz_attachments WHERE id=$1 AND uploader_user_id=$2 AND ($3::text IS NULL OR object_key=$3)', [rec.id, rec.row.uploader_user_id, rec.objectKey || null]);
      deleted.attachments += d.rowCount || 0;
    }

    // ---- classify bindings (proof: id + appid + run openid) ----
    const bRecs = bindCandidates;
    if (bRecs.length) {
      const rows = (await client.query('SELECT id, appid, openid, user_id, employee_id FROM public.wechat_user_bindings WHERE id = ANY($1::bigint[])', [bRecs.map((r) => r.id)])).rows;
      const byId = new Map(rows.map((r) => [Number(r.id), r]));
      for (const rec of bRecs) {
        const row = byId.get(Number(rec.id));
        if (!row) { skippedAbsent.push({ kind: 'binding', id: rec.id }); continue; }
        const appOk = row.appid === manifest.appid;
        const openOk = openids.includes(row.openid) && (!rec.openid || row.openid === rec.openid);
        if (appOk && openOk) owned.binding.push({ ...rec, row });
        else preservedUncertain.push({ kind: 'binding', id: rec.id, reason: 'appid/openid proof mismatch', observed: { appid: row.appid, openid: row.openid } });
      }
    }
    for (const rec of owned.binding) {
      const d = await client.query('DELETE FROM public.wechat_user_bindings WHERE id=$1 AND appid=$2 AND openid=$3', [rec.id, manifest.appid, rec.row.openid]);
      deleted.bindings += d.rowCount || 0;
    }

    // ---- classify users (proof: id + username/phone captured for this run) ----
    const uRecs = userCandidates;
    if (uRecs.length) {
      const rows = (await client.query('SELECT id, username, phone, employee_id FROM public.users WHERE id = ANY($1::int[])', [uRecs.map((r) => r.id)])).rows;
      const byId = new Map(rows.map((r) => [Number(r.id), r]));
      for (const rec of uRecs) {
        const row = byId.get(Number(rec.id));
        if (!row) { skippedAbsent.push({ kind: 'user', id: rec.id }); continue; }
        const nameOk = row.username === rec.username && phones.includes(row.username);
        const phoneOk = row.phone === rec.phone && phones.includes(row.phone);
        const empOk = !rec.employeeId || Number(row.employee_id) === Number(rec.employeeId);
        if (nameOk && phoneOk && empOk) owned.user.push({ ...rec, row });
        else preservedUncertain.push({ kind: 'user', id: rec.id, reason: 'username/phone/employee proof mismatch', observed: { username: row.username, phone: row.phone, employee_id: row.employee_id } });
      }
    }
    for (const rec of owned.user) {
      const d = await client.query('DELETE FROM public.users WHERE id=$1 AND username=$2 AND phone=$3', [rec.id, rec.username, rec.phone]);
      deleted.users += d.rowCount || 0;
    }

    // ---- classify employees (proof: id + phone + employee_code) ----
    const eRecs = empCandidates;
    if (eRecs.length) {
      const rows = (await client.query('SELECT id, phone, employee_code FROM public.employee WHERE id = ANY($1::bigint[])', [eRecs.map((r) => r.id)])).rows;
      const byId = new Map(rows.map((r) => [Number(r.id), r]));
      for (const rec of eRecs) {
        const row = byId.get(Number(rec.id));
        if (!row) { skippedAbsent.push({ kind: 'employee', id: rec.id }); continue; }
        const phoneOk = row.phone === rec.phone && phones.includes(row.phone);
        const codeOk = row.employee_code === rec.employeeCode && employeeCodes.includes(row.employee_code);
        if (phoneOk && codeOk) owned.employee.push({ ...rec, row });
        else preservedUncertain.push({ kind: 'employee', id: rec.id, reason: 'phone/employee_code proof mismatch', observed: { phone: row.phone, employee_code: row.employee_code } });
      }
    }
    for (const rec of owned.employee) {
      const d = await client.query('DELETE FROM public.employee WHERE id=$1 AND phone=$2 AND employee_code=$3', [rec.id, rec.phone, rec.employeeCode]);
      deleted.employees += d.rowCount || 0;
    }

    // Login attempts are scoped by unique per-run phone numbers.
    if (phones.length) {
      const l = await client.query('DELETE FROM public.login_attempts WHERE username = ANY($1::text[])', [phones]);
      deleted.loginAttempts += l.rowCount || 0;
    }

    // Residual checks only for records we own/captured.
    const hIds = owned.hazard.map((r) => r.id);
    const pIds = owned.patrol.map((r) => r.id);
    const aIds = owned.attachment.map((r) => r.id);
    const bIds = owned.binding.map((r) => r.id);
    const uIds = owned.user.map((r) => r.id);
    const eIds = owned.employee.map((r) => r.id);
    const countOne = async (sql, params) => (await client.query(sql, params)).rows[0].n;
    residual.employees = eIds.length ? await countOne('SELECT count(*)::int AS n FROM public.employee WHERE id = ANY($1::bigint[])', [eIds]) : 0;
    residual.users = uIds.length ? await countOne('SELECT count(*)::int AS n FROM public.users WHERE id = ANY($1::int[])', [uIds]) : 0;
    residual.bindings = bIds.length ? await countOne('SELECT count(*)::int AS n FROM public.wechat_user_bindings WHERE id = ANY($1::bigint[])', [bIds]) : 0;
    residual.hazards = hIds.length ? await countOne('SELECT count(*)::int AS n FROM public.hazards WHERE id = ANY($1::bigint[])', [hIds]) : 0;
    residual.patrols = pIds.length ? await countOne('SELECT count(*)::int AS n FROM public.grid_inspection_records WHERE id = ANY($1::bigint[])', [pIds]) : 0;
    residual.attachments = aIds.length ? await countOne('SELECT count(*)::int AS n FROM public.biz_attachments WHERE id = ANY($1::bigint[])', [aIds]) : 0;
    residual.outbox = (hIds.length || pIds.length) ? await countOne("SELECT count(*)::int AS n FROM public.pg_sync_outbox WHERE (aggregate_type='hazard' AND aggregate_id = ANY($1::bigint[])) OR (aggregate_type='patrol' AND aggregate_id = ANY($2::bigint[]))", [hIds, pIds]) : 0;
    residual.versions = hIds.length ? await countOne('SELECT count(*)::int AS n FROM public.hazard_versions WHERE hazard_id = ANY($1::bigint[])', [hIds]) : 0;
    await client.query('COMMIT');
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  }
  const residualTotal = Object.values(residual).reduce((a, b) => a + b, 0);
  const manualReviewRequired = preservedUncertain.length > 0;
  return {
    skipped: false,
    runTag,
    deleted,
    ownedCounts: Object.fromEntries(Object.entries(owned).map(([k, v]) => [k, v.length])),
    skippedAbsent,
    discoveredUnrecorded: { total: discoveredUnrecorded.length, entries: discoveredUnrecorded },
    preservedUncertain,
    manualReviewRequired,
    residual,
    residualZero: residualTotal === 0,
    ok: residualTotal === 0 && !manualReviewRequired,
  };
}

function appendHistory(manifest, entry) {
  if (!Array.isArray(manifest.cleanupHistory)) manifest.cleanupHistory = [];
  manifest.cleanupHistory.push({ at: nowIso(), ...entry });
  if (manifest.cleanupHistory.length > 20) manifest.cleanupHistory = manifest.cleanupHistory.slice(-20);
}

function terminalResult(file, manifest, reason) {
  if (manifest.status === 'manual_review') {
    return {
      file, runTag: manifest.runTag, skipped: true, ok: false, manualReviewRequired: true,
      status: 'manual_review', reason: reason || 'status=manual_review',
      cleanup: manifest.lastCleanup || null,
    };
  }
  return {
    file, runTag: manifest.runTag, skipped: true, ok: true, manualReviewRequired: false,
    status: manifest.status, reason: reason || `status=${manifest.status}`,
  };
}

/**
 * Recover one manifest file. Caller must pass a connected pg client or null;
 * when config is passed, a fresh connection is opened. The database identity
 * is always re-verified against the manifest's whitelisted database.
 */
async function recoverManifestFile(file, options = {}) {
  const { Client } = require('../../node_modules/pg');
  let manifest = readManifest(file);
  if (TERMINAL_STATUSES.includes(manifest.status)) {
    return terminalResult(file, manifest);
  }
  const dbCfg = safety.validateTargetConfig(manifest.database);
  const client = options.client || new Client({ ...dbCfg, connectionTimeoutMillis: 5000 });
  const ownClient = !options.client;
  if (ownClient) await client.connect();
  let locked = false;
  try {
    const identity = await safety.verifyDatabaseIdentity(client, dbCfg);
    const lock = await client.query('SELECT pg_try_advisory_lock(hashtext($1)) AS ok', [`FIX02-RECOVER:${manifest.runTag}`]);
    locked = !!(lock.rows[0] && lock.rows[0].ok);
    if (!locked) {
      return { file, runTag: manifest.runTag, skipped: true, reason: 'concurrent_recovery_lock_busy', databaseIdentity: identity };
    }
    // Re-read under the advisory lock: another recovery may have finished.
    manifest = readManifest(file);
    if (TERMINAL_STATUSES.includes(manifest.status)) {
      const r = terminalResult(file, manifest, `status_after_lock=${manifest.status}`);
      r.databaseIdentity = identity;
      return r;
    }
    manifest.attempts = Number(manifest.attempts || 0) + 1;
    manifest.lastRecoveryAttemptAt = nowIso();
    try {
      const cleanup = await cleanupRunStrict(client, manifest);
      appendHistory(manifest, {
        action: 'recovery', ok: cleanup.ok, manualReviewRequired: cleanup.manualReviewRequired,
        deleted: cleanup.deleted, residual: cleanup.residual,
        discoveredUnrecorded: cleanup.discoveredUnrecorded.total,
        preservedUncertain: cleanup.preservedUncertain.length,
      });
      if (cleanup.manualReviewRequired) {
        // Data preservation is intentional, but this is NOT an automatic
        // success. Keep an explicit manual_review state and non-zero result.
        manifest.status = 'manual_review';
        manifest.manualReviewRequiredAt = nowIso();
        manifest.manualReviewReason = 'ownership proof mismatch; unproven rows preserved';
        delete manifest.lastError;
      } else if (!cleanup.ok) {
        manifest.status = 'active';
        manifest.lastError = 'residual rows remain after recovery';
      } else {
        manifest.status = 'recovered';
        manifest.recoveredAt = nowIso();
        delete manifest.lastError;
      }
      manifest.lastCleanup = cleanup;
      writeManifestAtomic(file, manifest);
      return {
        file, runTag: manifest.runTag, skipped: false,
        ok: cleanup.ok === true && cleanup.manualReviewRequired === false,
        manualReviewRequired: cleanup.manualReviewRequired === true,
        status: manifest.status, cleanup, databaseIdentity: identity,
      };
    } catch (e) {
      manifest.lastError = String(e && e.message || e);
      appendHistory(manifest, { action: 'recovery', ok: false, error: manifest.lastError, errorCode: e && e.code || null });
      if (manifest.status !== 'manual_review') manifest.status = 'active';
      try { writeManifestAtomic(file, manifest); } catch (writeErr) {
        manifest.lastError += `; manifest_persist_failed=${writeErr && writeErr.code || writeErr && writeErr.message}`;
      }
      return { file, runTag: manifest.runTag, skipped: false, ok: false, manualReviewRequired: false, error: manifest.lastError, errorCode: e && e.code || null, status: manifest.status, databaseIdentity: identity };
    }
  } finally {
    if (locked) await client.query('SELECT pg_advisory_unlock(hashtext($1))', [`FIX02-RECOVER:${manifest.runTag}`]).catch(() => {});
    if (ownClient) await client.end().catch(() => {});
  }
}

function isInputOrIdentityError(e) {
  const code = e && e.code;
  return typeof code === 'string' && (code.startsWith('MANIFEST_') || code.startsWith('TEST_DB_'));
}

function summarizeRecoveryResults(results, meta = {}) {
  const processed = results.filter((r) => !r.skipped);
  const inputErrors = results.filter((r) => r.inputError === true);
  const manual = results.filter((r) => r.manualReviewRequired === true);
  const failed = results.filter((r) => !r.skipped && r.ok !== true && r.manualReviewRequired !== true && r.inputError !== true);
  const recovered = results.filter((r) => !r.skipped && r.ok === true && r.manualReviewRequired !== true && r.inputError !== true);
  let overallStatus = OVERALL_STATUS.ALL_AUTO_SUCCESS;
  if (inputErrors.length > 0) overallStatus = OVERALL_STATUS.INPUT_OR_IDENTITY_ERROR;
  else if (failed.length > 0) overallStatus = OVERALL_STATUS.RECOVERY_FAILED;
  else if (manual.length > 0) overallStatus = OVERALL_STATUS.MANUAL_REVIEW_REQUIRED;
  const exitCode = RECOVERY_EXIT_CODES[overallStatus];
  return {
    generatedAt: nowIso(),
    ...meta,
    scanned: results.length,
    processed: processed.length,
    recovered: recovered.length,
    manualReviewRequired: manual.length,
    failed: failed.length,
    inputErrors: inputErrors.length,
    skipped: results.filter((r) => r.skipped === true).length,
    overallStatus,
    allOk: overallStatus === OVERALL_STATUS.ALL_AUTO_SUCCESS,
    exitCode,
    results,
  };
}

async function recoverPendingManifests({ manifestDir, tag = null }) {
  fs.mkdirSync(manifestDir, { recursive: true });
  const files = fs.readdirSync(manifestDir).filter((f) => f.endsWith('.json') && (!tag || f === `${tag}.json`)).sort().map((f) => path.join(manifestDir, f));
  const results = [];
  for (const file of files) {
    try {
      const r = await recoverManifestFile(file);
      results.push(r);
    } catch (e) {
      const inputError = isInputOrIdentityError(e);
      results.push({
        file, skipped: false, ok: false, manualReviewRequired: false,
        inputError, errorCode: e && e.code || null, error: String(e && e.message || e),
      });
    }
  }
  return summarizeRecoveryResults(results, { manifestDir });
}

module.exports = {
  MANIFEST_SCHEMA_VERSION,
  SUPPORTED_MANIFEST_SCHEMA_VERSIONS,
  MANIFEST_STATUSES,
  OVERALL_STATUS,
  RECOVERY_EXIT_CODES,
  resolveManifestDir,
  createManifest,
  validateManifest,
  manifestFilePath,
  writeManifestAtomic,
  readManifest,
  addRecord,
  cleanupRunStrict,
  recoverManifestFile,
  recoverPendingManifests,
  summarizeRecoveryResults,
  appendHistory,
};
