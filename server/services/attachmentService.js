/**
 * R03 WP4 附件元数据与授权服务（PG biz_attachments + 私有 COS 预签名）
 */
'use strict';

const crypto = require('crypto');
const path = require('path');
const { getPermissionsForRole } = require('../middleware/auth');
const orgMapping = require('./orgMapping');
const failClosedObs = require('./failClosedObservability');
const {
  ATTACHMENT_MAX_BYTES,
  ATTACHMENT_MIME_TO_EXT,
  ATTACHMENT_SLOTS,
  ATTACHMENT_BIZ_TYPES,
  PRESIGN_EXPIRES_SECONDS,
  ERRORS,
  ContractError,
  normalizeAttachmentId,
  hasAnyPermission,
} = require('../constants/r03Contracts');

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const EXT_FORMAT_TO_MIME = Object.freeze({
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
});
const ALLOWED_IMAGE_MIMES = Object.freeze(['image/jpeg', 'image/png']);

// HSE-R03-CLOSURE-FIX01 WP-A：业务类型权限严格隔离（巡查与隐患审核权限绝不混用）
const GLOBAL_BUSINESS_ROLES = new Set(['admin', 'system_admin', 'hse_manager']);
const PATROL_REVIEW_PERMISSIONS = Object.freeze(['hse:mobile:patrol:review']);
const HAZARD_REVIEW_PERMISSIONS = Object.freeze(['hse:mobile:hazard:review', 'hse:hazard:review']);
// 注意：不含 PC 端 hse:hazard:view（viewer 角色持有该码但无移动端隐患业务权限）
const PATROL_UPLOADER_VIEW_PERMISSIONS = Object.freeze([
  'hse:mobile:patrol:view',
  'hse:mobile:patrol:submit',
  'hse:mobile:patrol:rectify',
  'hse:mobile:patrol:assign',
  'hse:mobile:patrol:review',
]);
const HAZARD_UPLOADER_VIEW_PERMISSIONS = Object.freeze([
  'hse:mobile:hazard:view',
  'hse:mobile:hazard:report',
  'hse:mobile:hazard:rectify',
  'hse:mobile:hazard:assign',
  'hse:mobile:hazard:review',
  'hse:hazard:review',
]);
const ACTIVITY_REVIEW_PERMISSIONS = Object.freeze(['hse:mobile:activity:review']);
const ACTIVITY_VIEW_PERMISSIONS = Object.freeze([
  'hse:mobile:activity:view',
  'hse:mobile:activity:submit-town',
]);

const PATROL_RECORD_SELECT_SQL = 'SELECT * FROM public.grid_inspection_records WHERE id = $1';
const R04_PATROL_RECORD_SELECT_SQL = 'SELECT * FROM public.r04_grid_inspection_records WHERE id = $1';
const HAZARD_RECORD_SELECT_SQL = 'SELECT * FROM public.hazards WHERE id = $1';
const USER_EMPLOYEE_ID_SELECT_SQL = 'SELECT employee_id FROM public.users WHERE id = $1';
const EMPLOYEE_INDUCTION_SELECT_SQL = 'SELECT id, department, is_deleted FROM public.employee WHERE id = $1';
const ACTIVITY_PARTICIPANTS_SELECT_SQL =
  'SELECT submitter_user_id, submitter_employee_id, subject_employee_id FROM public.training_activity_records WHERE id = $1';
const ACTIVITY_TOWN_SELECT_SQL =
  'SELECT town, submitter_dept FROM public.training_activity_records WHERE id = $1';

// 兼容保留的纯字符串工具（供旧调用方/单测断言引用）；FIX01 起附件 ACL 绝不调用它们推导员工乡镇归属
function townOfDept(value) {
  return String(value == null ? '' : value).replace(/(片区|[\d一二三四五六七八九十百]+班)$/u, '').trim();
}

function normalizeValidTown(value) {
  if (typeof value !== 'string') return '';
  const raw = value.trim();
  if (!raw || /[\x00-\x1f]/.test(raw)) return '';
  const t = townOfDept(raw);
  if (t.length < 2 || t.length > 30) return '';
  if (/[\\/:*?"<>|]/.test(t) || !/[一-龥]/.test(t)) return '';
  return t;
}

function firstNonEmptyText(obj, keys) {
  if (!obj || typeof obj !== 'object') return '';
  for (const key of keys) {
    const v = obj[key];
    if (v != null && String(v).trim() !== '') return String(v).trim();
  }
  return '';
}

function isActiveBusinessRecord(rec) {
  return Boolean(
    rec &&
      typeof rec === 'object' &&
      isPositiveInt(rec.id) &&
      rec.is_deleted !== true &&
      rec.is_deleted !== 't' &&
      rec.deleted_at == null
  );
}

// 仅校验解析器返回的已批准/有效映射对象；townshipCode 为权威编码，不做部门文字后缀转换
function normalizeMappedTown(m, employeeId) {
  if (!m || typeof m !== 'object') return null;
  if (m.employeeId != null && Number(m.employeeId) !== Number(employeeId)) return null;
  if (m.reviewStatus != null && m.reviewStatus !== 'approved') return null;
  if (m.recordStatus != null && m.recordStatus !== 'active') return null;
  if (m.employmentStatus != null && m.employmentStatus !== 'active') return null;
  if (typeof m.townshipCode !== 'string') return null;
  const code = m.townshipCode.trim();
  if (!code || code.length > 64) return null;
  return code;
}

async function resolveMappedTownStrict(db, employeeId, mappingResolver) {
  if (!isPositiveInt(employeeId)) return null;
  const empId = Number(employeeId);
  try {
    let m = null;
    if (typeof mappingResolver === 'function') {
      m = await mappingResolver(empId, { db });
    } else if (mappingResolver && typeof mappingResolver.resolveMapping === 'function') {
      m = await mappingResolver.resolveMapping(empId, { db });
    } else if (mappingResolver && typeof mappingResolver.resolveEmployeeTownship === 'function') {
      m = await mappingResolver.resolveEmployeeTownship(empId, { db });
    } else {
      m = await orgMapping.resolveEmployeeTownship(empId, { db, source: 'service:attachment_acl' });
    }
    return normalizeMappedTown(m, empId);
  } catch (e) {
    failClosedObs.emitFailClosedLog({
      component: 'org_mapping',
      operation: 'resolve_mapped_town_strict',
      errorCode: 'ORG_MAP_RESOLVER_FAILED',
      outcome: 'query_failed',
      failureCategory: failClosedObs.classifyFailureCategory(e),
      sqlState: failClosedObs.extractSqlState(e),
      level: 'warn',
      source: 'service:attachment_acl',
    });
    return null; // 缺表/冲突/查询异常一律 fail-closed
  }
}

// 审核者乡镇严格解析：始终按库内 users.employee_id（不采信参数 employeeId 或 department）解析权威映射
async function resolveUserMappedTownStrict({ db, user, mappingResolver }) {
  if (!user || !isPositiveInt(user.id)) return null;
  const uid = Number(user.id);
  let row;
  try {
    const r = await db.query(USER_EMPLOYEE_ID_SELECT_SQL, [uid]);
    row = r && r.rows && r.rows[0];
  } catch (e) {
    failClosedObs.emitFailClosedLog({
      component: 'org_mapping',
      operation: 'resolve_user_employee_lookup',
      errorCode: 'USER_EMPLOYEE_LOOKUP_FAILED',
      outcome: 'query_failed',
      failureCategory: failClosedObs.classifyFailureCategory(e),
      sqlState: failClosedObs.extractSqlState(e),
      level: failClosedObs.classifyFailureCategory(e) === 'infrastructure' ? 'error' : 'warn',
      source: 'service:attachment_acl',
    });
    return null;
  }
  if (!row || !isPositiveInt(row.employee_id)) return null;
  return resolveMappedTownStrict(db, Number(row.employee_id), mappingResolver);
}

// 仅接受非空且长度 ≤64 的 canonical township_code；crosswalk 解析异常一律 null（fail-closed）
function normalizeCrosswalkTarget(value) {
  if (typeof value !== 'string') return null;
  const s = value.trim();
  return s && s.length <= 64 ? s : null;
}

/**
 * 只读查询显式配置的 crosswalk 表（生产代码绝不建表/写表）：
 * 契约列：source_code（中文乡镇名 / TOWN-* / 别名）、township_code（批准的 canonical 编码）、
 *         review_status='approved'、record_status='active'。
 * 同一 source_code 出现 ≥2 条有效行（即便目标相同）视为冲突/重复 → null；
 * 若输入本身未命中 source_code，仅当它是 crosswalk 中已批准的 township_code 时才视为 canonical 返回自身。
 */
async function resolveViaCrosswalkTable(db, tableName, value, obsContext = {}) {
  const ctx = obsContext || {};
  const baseMeta = {
    component: 'crosswalk',
    operation: 'resolve_via_crosswalk_table',
    source: ctx.source || 'service:crosswalk',
    logger: ctx.logger,
    requestId: ctx.requestId,
    tableConfigured: typeof tableName === 'string' && tableName.trim() !== '',
  };
  const tableValid = orgMapping.isValidIdentifierTableName(tableName);
  if (!tableValid) {
    failClosedObs.emitFailClosedLog({
      ...baseMeta,
      errorCode: 'CROSSWALK_NOT_CONFIGURED',
      outcome: 'not_configured',
      failureCategory: 'data_mapping',
      level: 'warn',
      tableConfigured: Boolean(tableValid === false && typeof tableName === 'string' && tableName.trim() !== ''),
    });
    return null;
  }
  const qtable = tableName.split('.').map((part) => `"${part}"`).join('.');
  const source = String(value);
  try {
    const bySource = await db.query(
      `SELECT township_code FROM ${qtable} WHERE source_code = $1 AND review_status = 'approved' AND record_status = 'active' LIMIT 2`,
      [source]
    );
    const sRows = (bySource && bySource.rows) || [];
    if (sRows.length >= 2) {
      failClosedObs.emitFailClosedLog({
        ...baseMeta,
        errorCode: 'CROSSWALK_MULTIPLE_ACTIVE_ROWS',
        outcome: 'multiple_active_rows_conflict',
        failureCategory: 'data_conflict',
        level: 'warn',
        rowCountObserved: 2,
      });
      return null;
    }
    if (sRows.length === 1) {
      const norm = normalizeCrosswalkTarget(sRows[0] && sRows[0].township_code);
      if (!norm) {
        failClosedObs.emitFailClosedLog({
          ...baseMeta,
          errorCode: 'CROSSWALK_INVALID_RESULT_ROW',
          outcome: 'invalid_result_row',
          failureCategory: 'data_mapping',
          level: 'warn',
        });
      }
      return norm;
    }

    const byTarget = await db.query(
      `SELECT DISTINCT township_code FROM ${qtable} WHERE township_code = $1 AND review_status = 'approved' AND record_status = 'active' LIMIT 2`,
      [source]
    );
    const tRows = (byTarget && byTarget.rows) || [];
    if (tRows.length === 1) {
      const norm = normalizeCrosswalkTarget(tRows[0] && tRows[0].township_code);
      if (!norm) {
        failClosedObs.emitFailClosedLog({
          ...baseMeta,
          errorCode: 'CROSSWALK_INVALID_RESULT_ROW',
          outcome: 'invalid_result_row',
          failureCategory: 'data_mapping',
          level: 'warn',
        });
      }
      return norm;
    }
    if (tRows.length >= 2) {
      failClosedObs.emitFailClosedLog({
        ...baseMeta,
        errorCode: 'CROSSWALK_MULTIPLE_ACTIVE_ROWS',
        outcome: 'multiple_active_rows_conflict',
        failureCategory: 'data_conflict',
        level: 'warn',
        rowCountObserved: 2,
      });
    } else {
      failClosedObs.emitFailClosedLog({
        ...baseMeta,
        errorCode: 'CROSSWALK_NO_APPROVED_ACTIVE_ROW',
        outcome: 'no_approved_active_row',
        failureCategory: 'data_mapping',
        level: 'warn',
        rowCountObserved: 0,
      });
    }
    return null;
  } catch (err) {
    const category = failClosedObs.classifyFailureCategory(err);
    failClosedObs.emitFailClosedLog({
      ...baseMeta,
      errorCode: 'CROSSWALK_QUERY_FAILED',
      outcome: 'query_failed',
      failureCategory: category,
      sqlState: failClosedObs.extractSqlState(err),
      level: category === 'infrastructure' ? 'error' : 'warn',
    });
    return null;
  }
}

async function resolveCanonicalTownViaCrosswalk(db, value, crosswalkResolver) {
  const v = typeof value === 'string' ? value.trim() : '';
  if (!v || !db || typeof db.query !== 'function') return null;
  if (typeof crosswalkResolver === 'function') {
    try {
      const resolved = await crosswalkResolver(v, { db });
      return normalizeCrosswalkTarget(resolved);
    } catch (err) {
      const category = failClosedObs.classifyFailureCategory(err);
      failClosedObs.emitFailClosedLog({
        component: 'crosswalk',
        operation: 'custom_crosswalk_resolver',
        errorCode: 'CROSSWALK_QUERY_FAILED',
        outcome: 'query_failed',
        failureCategory: category,
        sqlState: failClosedObs.extractSqlState(err),
        level: category === 'infrastructure' ? 'error' : 'warn',
        source: 'service:crosswalk',
      });
      return null;
    }
  }
  return resolveViaCrosswalkTable(db, process.env.R04_TOWNSHIP_CROSSWALK_TABLE, v);
}

// 培训记录 town 与审核者权威 townshipCode 比较：完全相等无需 crosswalk；否则仅经批准的 crosswalk 规范化后比较，绝不模糊匹配或回退部门
async function isTrainingTownAuthorized(db, recordTown, userTown, crosswalkResolver) {
  if (!recordTown || !userTown) return false;
  if (recordTown === userTown) return true;
  const recCanon = await resolveCanonicalTownViaCrosswalk(db, recordTown, crosswalkResolver);
  if (!recCanon) return false;
  const userCanon = await resolveCanonicalTownViaCrosswalk(db, userTown, crosswalkResolver);
  return Boolean(userCanon && recCanon === userCanon);
}

function isPositiveInt(v) {
  if (v == null || v === '') return false;
  const n = Number(v);
  return Number.isInteger(n) && n > 0;
}

function toNullableNumber(v) {
  if (v == null || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function sanitizeOriginalName(name) {
  if (name == null) return null;
  const cleaned = String(name).replace(/[\r\n]/g, '');
  const base = path.basename(cleaned).trim().slice(0, 200);
  return base.length > 0 ? base : null;
}

function validateImageBuffer({ buffer, originalName, mimetype, maxBytes = ATTACHMENT_MAX_BYTES } = {}) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new ContractError(400, ERRORS.ATTACHMENT_INVALID_TYPE, '文件内容为空或无效');
  }
  if (buffer.length > maxBytes) {
    throw new ContractError(413, ERRORS.ATTACHMENT_TOO_LARGE, '图片大小不能超过 5MB');
  }

  let magic = null;
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    magic = { ext: '.jpg', mimeType: 'image/jpeg' };
  } else if (buffer.length >= 8 && buffer.subarray(0, 8).equals(PNG_MAGIC)) {
    magic = { ext: '.png', mimeType: 'image/png' };
  }

  if (!magic) {
    throw new ContractError(400, ERRORS.ATTACHMENT_INVALID_TYPE, '仅支持 JPG/PNG 图片（魔数校验失败）');
  }

  if (!ALLOWED_IMAGE_MIMES.includes(mimetype) || mimetype !== magic.mimeType) {
    throw new ContractError(400, ERRORS.ATTACHMENT_INVALID_TYPE, '文件 MIME 与实际图片格式不一致（仅支持 JPG/PNG）');
  }

  const clientExt = path.extname(String(originalName == null ? '' : originalName)).toLowerCase();
  const allowedExts = ATTACHMENT_MIME_TO_EXT[magic.mimeType] || [];
  if (!allowedExts.includes(clientExt) || EXT_FORMAT_TO_MIME[clientExt] !== magic.mimeType) {
    throw new ContractError(400, ERRORS.ATTACHMENT_INVALID_TYPE, '文件扩展名与实际图片格式不一致（仅支持 JPG/PNG）');
  }

  return {
    ext: magic.ext,
    mimeType: magic.mimeType,
    sizeBytes: buffer.length,
    sha256: crypto.createHash('sha256').update(buffer).digest('hex'),
  };
}

function buildObjectKey({ env = 'test', ext, now = new Date(), uuid = crypto.randomUUID() } = {}) {
  const envStr = String(env == null ? '' : env);
  if (!/^[a-z0-9-]{1,16}$/.test(envStr)) {
    throw new ContractError(400, 'INVALID_ATTACHMENT_ENV', '非法附件环境标识');
  }
  const yyyy = String(now.getFullYear()).padStart(4, '0');
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const suffix = ext === '.png' ? 'png' : 'jpg';
  return `hse/${envStr}/${yyyy}/${mm}/${uuid}.${suffix}`;
}

async function uploadAttachment({ db, storage, actor, file, slot, env } = {}) {
  if (!actor || !isPositiveInt(actor.userId)) {
    throw new ContractError(400, 'INVALID_UPLOADER', '上传人身份无效');
  }

  let normalizedSlot = null;
  if (slot != null && String(slot).trim() !== '') {
    normalizedSlot = String(slot).trim();
    if (!ATTACHMENT_SLOTS.includes(normalizedSlot)) {
      throw new ContractError(400, ERRORS.ATTACHMENT_SLOT_INVALID, '非法附件槽位');
    }
  }

  const f = file || {};
  const originalNameRaw = f.originalname != null ? f.originalname : f.originalName;
  const { ext, mimeType, sizeBytes, sha256 } = validateImageBuffer({
    buffer: f.buffer,
    originalName: originalNameRaw,
    mimetype: f.mimetype,
  });

  const resolvedEnv = env || process.env.ATTACHMENT_ENV || (process.env.NODE_ENV === 'production' ? 'prod' : 'test');
  const objectKey = buildObjectKey({ env: resolvedEnv, ext });
  const bucket = storage.bucket;
  const provider = storage.provider || 'cos';
  const originalName = sanitizeOriginalName(originalNameRaw);

  await storage.put({ bucket, key: objectKey, body: f.buffer, contentType: mimeType });

  let row;
  try {
    const result = await db.query(
      `INSERT INTO public.biz_attachments (biz_type, biz_id, slot, storage_provider, bucket, object_key, original_name, mime_type, size_bytes, sha256, status, uploader_user_id, uploader_employee_id) VALUES (NULL, NULL, $1, $2, $3, $4, $5, $6, $7, $8, 'staging', $9, $10) RETURNING id, status, size_bytes, mime_type, sha256, slot, created_at`,
      [
        normalizedSlot,
        provider,
        bucket,
        objectKey,
        originalName,
        mimeType,
        sizeBytes,
        sha256,
        Number(actor.userId),
        toNullableNumber(actor.employeeId),
      ]
    );
    row = result.rows[0];
  } catch (dbErr) {
    try {
      await storage.delete({ bucket, key: objectKey });
    } catch (compErr) {
      console.error('[attachmentService] 上传落库失败后的对象补偿删除失败:', objectKey, compErr && compErr.message);
    }
    if (dbErr && typeof dbErr === 'object') {
      dbErr.orphanObjectKey = objectKey;
    }
    throw dbErr;
  }

  const previewUrl = await storage.getSignedUrl({
    bucket,
    key: objectKey,
    expiresInSeconds: PRESIGN_EXPIRES_SECONDS,
  });

  return {
    attachmentId: String(row.id),
    size: Number(row.size_bytes),
    sizeBytes: Number(row.size_bytes),
    mimeType: row.mime_type,
    sha256: row.sha256,
    status: row.status,
    slot: row.slot,
    previewUrl,
    previewExpiresInSeconds: PRESIGN_EXPIRES_SECONDS,
  };
}

async function bindAttachments(client, { attachmentIds, bizType, bizId, slotAssignments, userId } = {}) {
  if (!Array.isArray(attachmentIds)) {
    throw new ContractError(400, 'INVALID_ATTACHMENT_IDS', '附件 ID 列表格式错误');
  }
  if (attachmentIds.length === 0) {
    return { boundCount: 0, attachmentIds: [] };
  }

  if (!Object.values(ATTACHMENT_BIZ_TYPES).includes(bizType)) {
    throw new ContractError(400, 'INVALID_ATTACHMENT_BIZ_TYPE', '非法附件业务类型');
  }
  if (!isPositiveInt(bizId) || !isPositiveInt(userId)) {
    throw new ContractError(400, 'INVALID_ATTACHMENT_BIND_PARAMS', '业务 ID 或用户 ID 无效');
  }

  const ids = attachmentIds.map((raw) => normalizeAttachmentId(raw));
  if (ids.some((id) => !id)) {
    throw new ContractError(400, 'INVALID_ATTACHMENT_ID', '非法附件 ID');
  }
  const dedup = new Set(ids);
  if (dedup.size !== ids.length) {
    throw new ContractError(400, 'DUPLICATE_ATTACHMENT_ID', '附件 ID 列表存在重复');
  }

  const selectResult = await client.query(
    'SELECT * FROM public.biz_attachments WHERE id = ANY($1::bigint[]) FOR UPDATE',
    [ids]
  );
  const foundRows = selectResult.rows || [];
  if (foundRows.length !== ids.length) {
    throw new ContractError(404, ERRORS.ATTACHMENT_NOT_FOUND, '部分附件不存在');
  }

  const byId = new Map(foundRows.map((r) => [normalizeAttachmentId(r.id), r]));
  const ordered = ids.map((id) => {
    const row = byId.get(id);
    if (!row) throw new ContractError(404, ERRORS.ATTACHMENT_NOT_FOUND, '部分附件不存在');
    return row;
  });

  const targetSlots = [];
  for (let i = 0; i < ordered.length; i++) {
    const id = ids[i];
    const row = ordered[i];
    if (Number(row.uploader_user_id) !== Number(userId)) {
      throw new ContractError(403, ERRORS.ATTACHMENT_FORBIDDEN, '不能绑定他人上传的附件');
    }
    if (row.status !== 'staging') {
      throw new ContractError(400, ERRORS.ATTACHMENT_INVALID_STATE, '附件已被绑定或已失效');
    }
    const targetSlot = slotAssignments && slotAssignments[String(id)] != null
      ? slotAssignments[String(id)]
      : (row.slot || 'scene');
    if (!ATTACHMENT_SLOTS.includes(targetSlot)) {
      throw new ContractError(400, ERRORS.ATTACHMENT_SLOT_INVALID, '非法附件槽位');
    }
    targetSlots.push(targetSlot);
  }

  // 业务槽位约束：在 ATTACHMENT_SLOTS 全局枚举内收敛到各业务允许使用的槽位子集
  // training_activity 覆盖日常/月度签到(scene/sign/rectify)与入职 ONBOARD_SLOTS 全部槽位
  const BUSINESS_ALLOWED_SLOTS = {
    training_activity: ['sign', 'scene', 'rectify', 'duty', 'companyExam', 'deptExam', 'teamExam', 'threeViol', 'induction'],
    employee_induction: ['duty', 'companyExam', 'deptExam', 'teamExam', 'threeViol', 'induction'],
  };
  const allowedForBiz = BUSINESS_ALLOWED_SLOTS[bizType] || ATTACHMENT_SLOTS;
  for (const slot of targetSlots) {
    if (!allowedForBiz.includes(slot)) {
      throw new ContractError(400, ERRORS.ATTACHMENT_SLOT_INVALID, `附件槽位 ${slot} 不适用于业务类型 ${bizType}`);
    }
  }

  // training_activity 绑定必须指向已存在的业务记录（与调用方处于同一事务 client 内查询）
  if (bizType === 'training_activity') {
    const bizRes = await client.query(
      'SELECT submitter_user_id, submitter_employee_id, subject_employee_id FROM public.training_activity_records WHERE id = $1',
      [Number(bizId)]
    );
    if (!bizRes.rows || bizRes.rows.length === 0) {
      throw new ContractError(404, ERRORS.ATTACHMENT_NOT_FOUND, '目标培训业务记录不存在，无法绑定附件');
    }
  }

  for (let i = 0; i < ordered.length; i++) {
    await client.query(
      `UPDATE public.biz_attachments SET status='bound', biz_type=$2, biz_id=$3, slot=$4, bound_at=now(), updated_at=now() WHERE id=$1`,
      [ids[i], bizType, Number(bizId), targetSlots[i]]
    );
  }

  return { boundCount: ordered.length, attachmentIds: ids };
}

async function canViewBoundBusiness({ db, user, employeeId, row, visibilityChecker, mappingResolver, crosswalkResolver } = {}) {
  if (typeof visibilityChecker === 'function') {
    return Boolean(await visibilityChecker({ db, user, employeeId, row }));
  }

  if (!user || typeof user !== 'object' || !row || typeof row !== 'object') return false;
  if (!db || typeof db.query !== 'function') return false;
  if (!isPositiveInt(user.id)) return false;
  const uid = Number(user.id);
  const eidRaw = employeeId != null && employeeId !== '' ? employeeId : user.employeeId;
  const eid = isPositiveInt(eidRaw) ? Number(eidRaw) : null;

  // HTTP 请求的 req.user 经服务端白名单构造，不含 permissions；单测可通过显式 permissions 收敛权限验证最小权限
  const permissions = Array.isArray(user.permissions)
    ? user.permissions
    : getPermissionsForRole(user.role);

  // switch 避免 '__proto__'/'constructor' 等对象键特殊值造成原型查找误判
  switch (row.biz_type) {
    case 'training_activity': {
      if (!isPositiveInt(row.biz_id)) return false;
      const bizId = Number(row.biz_id);
      let record;
      try {
        const result = await db.query(ACTIVITY_PARTICIPANTS_SELECT_SQL, [bizId]);
        record = result && result.rows && result.rows[0];
      } catch (e) {
        return false; // fail-closed（含 42P01 与无 code 连接异常）
      }
      if (!record) return false; // 业务记录不存在：上传者/管理员同样拒绝

      if (record.submitter_user_id != null && Number(record.submitter_user_id) === uid) return true;
      if (eid != null && record.submitter_employee_id != null && Number(record.submitter_employee_id) === eid) return true;
      if (eid != null && record.subject_employee_id != null && Number(record.subject_employee_id) === eid) return true;

      const hasReviewPerm = hasAnyPermission(permissions, ACTIVITY_REVIEW_PERMISSIONS);
      if (hasReviewPerm && GLOBAL_BUSINESS_ROLES.has(user.role)) return true;

      const hasViewPerm = hasAnyPermission(permissions, ACTIVITY_VIEW_PERMISSIONS);
      if (!hasReviewPerm && !hasViewPerm) return false;

      // 非全局角色的审核/查看权限需限定在记录所属乡镇（且记录归属可判定）
      let townRow;
      try {
        const tRes = await db.query(ACTIVITY_TOWN_SELECT_SQL, [bizId]);
        townRow = tRes && tRes.rows && tRes.rows[0];
      } catch (e) {
        return false;
      }
      if (!townRow) return false;
      const recordTown = firstNonEmptyText(townRow, ['town']);
      if (!recordTown) return false;
      const userTown = await resolveUserMappedTownStrict({ db, user, mappingResolver });
      return isTrainingTownAuthorized(db, recordTown, userTown, crosswalkResolver);
    }

    case 'employee_induction': {
      // FIX02 WP-A：入职培训附件授权独立规则（不再仅凭 biz_id===employeeId 或宽泛 activity:review 放行）
      // 1. 有效登录身份与权限信息存在性前置守卫
      if (!user || user.is_active === false || !isPositiveInt(uid)) return false;
      if (!Array.isArray(permissions) || permissions.length === 0) return false;
      if (!db || typeof db.query !== 'function') return false;
      if (!isPositiveInt(row.biz_id)) return false;
      const bizId = Number(row.biz_id);

      // 2. 所有身份统一查 employee 表：必须存在、ID 精确匹配且未软删除（查询异常一律 fail-closed）
      let empRow;
      try {
        const empRes = await db.query(EMPLOYEE_INDUCTION_SELECT_SQL, [bizId]);
        empRow = empRes && empRes.rows && empRes.rows[0];
      } catch (e) {
        return false;
      }
      if (!empRow || !isPositiveInt(empRow.id) || Number(empRow.id) !== bizId) return false;
      if (empRow.is_deleted === true || empRow.is_deleted === 't') return false;

      // 3. 本人访问：登录用户绑定的 employeeId（user.employeeId 优先，缺失时回退参数 employeeId）必须与目标员工一致
      //    本人与全局审核均只依赖 employee 存在且未软删，不要求 employee.department 文字有效
      const selfEmpId = isPositiveInt(user.employeeId) ? Number(user.employeeId) : eid;
      if (isPositiveInt(selfEmpId) && selfEmpId === bizId) {
        return true;
      }

      // 4. 全局审核角色：必须同时具备全局业务角色身份与真实培训审核权限（受服务端/显式权限集合约束，非任意字符串）
      if (GLOBAL_BUSINESS_ROLES.has(user.role)) {
        return hasAnyPermission(permissions, ACTIVITY_REVIEW_PERMISSIONS);
      }

      // 5. 非全局审核角色：必须持有培训审核权限，且目标员工与审核者双方均有唯一有效权威乡镇映射并严格一致
      if (!hasAnyPermission(permissions, ACTIVITY_REVIEW_PERMISSIONS)) return false;
      const empTown = await resolveMappedTownStrict(db, bizId, mappingResolver);
      if (!empTown) return false;
      const reviewerTown = await resolveUserMappedTownStrict({ db, user, mappingResolver });
      if (!reviewerTown) return false;
      return reviewerTown === empTown;
    }

    case 'patrol': {
      if (!isPositiveInt(row.biz_id)) return false;
      const bizId = Number(row.biz_id);
      const reviewPerms = PATROL_REVIEW_PERMISSIONS;
      const uploaderViewPerms = PATROL_UPLOADER_VIEW_PERMISSIONS;

      const hasReviewPerm = hasAnyPermission(permissions, reviewPerms);
      const isUploader = row.uploader_user_id != null && Number(row.uploader_user_id) === uid;

      const hasUploaderViewPerm = hasAnyPermission(permissions, uploaderViewPerms);
      const isGlobalRole = GLOBAL_BUSINESS_ROLES.has(user.role);
      // 快速权限预筛（不替代记录存在性校验）：三类身份之外直接拒绝
      if (!hasReviewPerm && !(isUploader && hasUploaderViewPerm)) return false;

      // 先查 legacy grid_inspection_records：存在则按原 legacy 口径裁决；42P01（legacy 表未建）或查无此行时回退 R04 表。
      // 非 42P01 的 legacy 查询异常（连接中断等无 code 异常）一律 fail-closed 返回 false。
      let record = null;
      try {
        const result = await db.query(PATROL_RECORD_SELECT_SQL, [bizId]);
        record = result && result.rows && result.rows[0] ? result.rows[0] : null;
      } catch (e) {
        if (!e || e.code !== '42P01') return false;
        record = null;
      }

      if (record) {
        if (!isActiveBusinessRecord(record)) return false;
        if (isUploader && hasUploaderViewPerm) return true;
        if (isGlobalRole) return hasReviewPerm;

        const recordTown = firstNonEmptyText(record, ['township_code', 'town', 'township']);
        if (!recordTown) return false;
        const userTown = await resolveUserMappedTownStrict({ db, user, mappingResolver });
        return Boolean(userTown && userTown === recordTown);
      }

      // R05 WP-B：R04 巡查附件回退查 r04_grid_inspection_records.id（异常/无行一律 fail-closed）
      let r04Record = null;
      try {
        const r04Result = await db.query(R04_PATROL_RECORD_SELECT_SQL, [bizId]);
        r04Record = r04Result && r04Result.rows && r04Result.rows[0] ? r04Result.rows[0] : null;
      } catch (e) {
        return false;
      }
      if (!r04Record || !isActiveBusinessRecord(r04Record)) return false;
      if (eid != null && r04Record.inspector_employee_id != null && Number(r04Record.inspector_employee_id) === eid) {
        return hasUploaderViewPerm || hasReviewPerm;
      }
      if (isUploader && hasUploaderViewPerm) return true;
      if (isGlobalRole) return hasReviewPerm;
      if (!hasReviewPerm) return false;
      const r04Town = firstNonEmptyText(r04Record, ['township_code', 'town', 'township']);
      if (!r04Town) return false;
      const r04UserTown = await resolveUserMappedTownStrict({ db, user, mappingResolver });
      return Boolean(r04UserTown && r04UserTown === r04Town);
    }

    case 'hazard': {
      if (!isPositiveInt(row.biz_id)) return false;
      const bizId = Number(row.biz_id);
      const isPatrol = false;
      const reviewPerms = HAZARD_REVIEW_PERMISSIONS;
      const uploaderViewPerms = HAZARD_UPLOADER_VIEW_PERMISSIONS;

      const hasReviewPerm = hasAnyPermission(permissions, reviewPerms);
      const isUploader = row.uploader_user_id != null && Number(row.uploader_user_id) === uid;

      const hasUploaderViewPerm = hasAnyPermission(permissions, uploaderViewPerms);
      // 无任何隐患移动端权限（如仅持巡查审核权限）时 fail-fast，不查询隐患主表
      if (!hasReviewPerm && !hasUploaderViewPerm) return false;
      const isGlobalRole = GLOBAL_BUSINESS_ROLES.has(user.role);

      let record;
      try {
        const result = await db.query(
          isPatrol ? PATROL_RECORD_SELECT_SQL : HAZARD_RECORD_SELECT_SQL,
          [bizId]
        );
        record = result && result.rows && result.rows[0];
      } catch (e) {
        return false;
      }
      if (!isActiveBusinessRecord(record)) return false;

      if (isUploader && hasUploaderViewPerm) return true;
      // R27 WP-B：被指派整改/hazard 责任人必须能查看该隐患的上报照片以完成整改，不依赖属主或复核权限
      const isAssignedResponsible = eid != null && record.responsible_id != null && Number(record.responsible_id) === eid;
      if (isAssignedResponsible) return true;
      if (!hasReviewPerm) return false;
      if (isGlobalRole) return hasReviewPerm;

      const recordTown = firstNonEmptyText(record, ['township_code', 'town', 'township']);
      if (!recordTown) return false;

      const userTown = await resolveUserMappedTownStrict({ db, user, mappingResolver });
      return Boolean(userTown && userTown === recordTown);
    }

    default:
      return false;
  }
}

async function authorizeAttachmentRow({ db, user, employeeId, attachmentId, visibilityChecker, mappingResolver, crosswalkResolver } = {}) {
  const normalizedId = normalizeAttachmentId(attachmentId);
  if (!normalizedId) {
    throw new ContractError(400, 'INVALID_ATTACHMENT_ID', '非法附件 ID');
  }

  const result = await db.query(
    'SELECT * FROM public.biz_attachments WHERE id = $1',
    [normalizedId]
  );
  const row = result.rows && result.rows[0];

  if (!row || row.status === 'deleted' || row.status === 'orphan') {
    throw new ContractError(404, ERRORS.ATTACHMENT_NOT_FOUND, '附件不存在或不可用');
  }

  const uid = user && user.id != null ? Number(user.id) : null;

  if (row.status === 'staging') {
    if (uid == null || Number(row.uploader_user_id) !== uid) {
      throw new ContractError(403, ERRORS.ATTACHMENT_FORBIDDEN, '无权访问该附件');
    }
  } else if (row.status === 'bound') {
    const allowed = await canViewBoundBusiness({ db, user, employeeId, row, visibilityChecker, mappingResolver, crosswalkResolver });
    if (!allowed) {
      throw new ContractError(403, ERRORS.ATTACHMENT_FORBIDDEN, '无权访问该附件');
    }
  } else {
    throw new ContractError(403, ERRORS.ATTACHMENT_FORBIDDEN, '无权访问该附件');
  }

  return row;
}

async function getAttachmentDownloadUrl({ db, storage, user, employeeId, attachmentId, visibilityChecker, mappingResolver, crosswalkResolver } = {}) {
  const row = await authorizeAttachmentRow({ db, user, employeeId, attachmentId, visibilityChecker, mappingResolver, crosswalkResolver });

  if (storage && storage.provider === 'local') {
    return {
      attachmentId: String(row.id),
      url: `/api/mobile/v1/attachments/${row.id}/content`,
      expiresInSeconds: PRESIGN_EXPIRES_SECONDS,
      mimeType: row.mime_type,
      sha256: row.sha256,
      deliveryMode: 'authorized-content',
    };
  }

  const url = await storage.getSignedUrl({
    bucket: row.bucket,
    key: row.object_key,
    expiresInSeconds: PRESIGN_EXPIRES_SECONDS,
  });

  return {
    attachmentId: String(row.id),
    url,
    expiresInSeconds: PRESIGN_EXPIRES_SECONDS,
    mimeType: row.mime_type,
    sha256: row.sha256,
  };
}

async function getAttachmentContent({ db, storage, user, employeeId, attachmentId, visibilityChecker, mappingResolver, crosswalkResolver } = {}) {
  if (!storage || typeof storage.get !== 'function') {
    throw new ContractError(503, 'STORAGE_NOT_PROVISIONED', '附件存储未就绪');
  }
  const row = await authorizeAttachmentRow({ db, user, employeeId, attachmentId, visibilityChecker, mappingResolver, crosswalkResolver });

  let buffer;
  try {
    buffer = await storage.get({ bucket: row.bucket, key: row.object_key });
  } catch (err) {
    if (err && (err.code === 'NoSuchKey' || err.code === 'ENOENT')) {
      throw new ContractError(404, ERRORS.ATTACHMENT_NOT_FOUND, '附件内容不存在');
    }
    throw new ContractError(503, 'STORAGE_READ_FAILED', '附件内容读取暂不可用');
  }

  return {
    attachmentId: String(row.id),
    buffer: Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer),
    mimeType: row.mime_type,
    sizeBytes: Number(row.size_bytes),
    sha256: typeof row.sha256 === 'string' ? row.sha256.trim() : row.sha256,
    originalName: row.original_name || null,
  };
}

async function cleanupOrphanAttachments({ db, storage, olderThanDays = 7, batchSize = 200 } = {}) {
  const result = await db.query(
    `SELECT * FROM public.biz_attachments WHERE status='staging' AND created_at < now() - ($1::int * interval '1 day') ORDER BY created_at ASC LIMIT $2`,
    [Number(olderThanDays), Number(batchSize)]
  );
  const rows = result.rows || [];
  let markedOrphan = 0;
  let failed = 0;

  for (const row of rows) {
    try {
      await storage.delete({ bucket: row.bucket, key: row.object_key });
      await db.query(
        `UPDATE public.biz_attachments SET status='orphan', updated_at=now() WHERE id=$1 AND status='staging'`,
        [row.id]
      );
      markedOrphan += 1;
    } catch (err) {
      failed += 1;
      console.error('[attachmentService] 孤立附件清理单行失败:', row && row.id, err && err.message);
    }
  }

  return { scanned: rows.length, markedOrphan, failed };
}

module.exports = {
  validateImageBuffer,
  buildObjectKey,
  uploadAttachment,
  bindAttachments,
  canViewBoundBusiness,
  authorizeAttachmentRow,
  getAttachmentDownloadUrl,
  getAttachmentContent,
  cleanupOrphanAttachments,
  townOfDept,
  normalizeValidTown,
  isActiveBusinessRecord,
  GLOBAL_BUSINESS_ROLES,
  PATROL_REVIEW_PERMISSIONS,
  HAZARD_REVIEW_PERMISSIONS,
  ACTIVITY_REVIEW_PERMISSIONS,
};
