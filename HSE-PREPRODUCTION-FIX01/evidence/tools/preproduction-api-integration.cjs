'use strict';

/**
 * HSE-PREPRODUCTION-02-FIX01
 * Full isolated HTTP + PostgreSQL integration rehearsal for mini-program API adaptation.
 * Safety: localhost only, isolated test DB only, synthetic data only.
 */

const path = require('path');
const crypto = require('crypto');
const ROOT = 'F:\\hse-preproduction-fix01';
const CODE = path.join(ROOT, 'worktrees', 'code');
const SERVER_NODE_MODULES = path.join(CODE, 'server', 'node_modules');
const { Client } = require(path.join(SERVER_NODE_MODULES, 'pg'));
const bcrypt = require(path.join(SERVER_NODE_MODULES, 'bcryptjs'));

const BASE = process.env.PREPROD_BASE_URL || 'http://127.0.0.1:5699';
const DB = {
  host: '127.0.0.1',
  port: 55432,
  user: 'postgres',
  database: 'test_hse_fix01_api_01',
};
const APPID = 'wx_local_fix01_mock';
const PASSWORD = 'Preprod!2026Local';
const RUN = 'FIX01-' + Date.now();
// Local-only module import config (never used for production).
process.env.JWT_SECRET = process.env.JWT_SECRET || 'local-preprod-only-jwt-secret-2026-12-31-32chars';
process.env.JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || 'local-preprod-only-refresh-secret-2026-12-31-32chars';

const results = [];
function check(name, ok, detail) {
  results.push({ name, ok: !!ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail !== undefined ? ' :: ' + JSON.stringify(detail) : ''}`);
}

async function req(method, p, { token, body, headers } = {}) {
  const h = Object.assign({}, headers || {});
  if (body !== undefined && !(body instanceof FormData)) h['Content-Type'] = 'application/json';
  if (token) h.Authorization = 'Bearer ' + token;
  const res = await fetch(BASE + p, {
    method,
    headers: h,
    body: body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body),
  });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch (_) { json = null; }
  return { status: res.status, json, text };
}

async function main() {
  // 1) Production must never accept mock:<openid>, even if the flag is accidentally set.
  const originalEnv = { NODE_ENV: process.env.NODE_ENV, MOCK: process.env.WECHAT_MOCK_LOGIN_ENABLED, SECRET: process.env.WX_MINIPROGRAM_SECRET, APPSECRET: process.env.WX_MINIPROGRAM_APPSECRET };
  process.env.NODE_ENV = 'production';
  process.env.WECHAT_MOCK_LOGIN_ENABLED = 'true';
  delete process.env.WX_MINIPROGRAM_SECRET;
  delete process.env.WX_MINIPROGRAM_APPSECRET;
  const { createDefaultWxCode2Session } = require(path.join(CODE, 'server', 'services', 'wechatBindingService'));
  const prodCode2Session = createDefaultWxCode2Session(APPID);
  let prodMockBlocked = false;
  try {
    await prodCode2Session('mock:emp001');
  } catch (e) {
    prodMockBlocked = e && e.httpStatus === 503 && e.errorCode === 'WECHAT_CONFIG_MISSING';
  }
  process.env.NODE_ENV = originalEnv.NODE_ENV || 'development';
  process.env.WECHAT_MOCK_LOGIN_ENABLED = originalEnv.MOCK || 'true';
  if (originalEnv.SECRET !== undefined) process.env.WX_MINIPROGRAM_SECRET = originalEnv.SECRET;
  if (originalEnv.APPSECRET !== undefined) process.env.WX_MINIPROGRAM_APPSECRET = originalEnv.APPSECRET;
  check('wechat_mock_login_disabled_in_production', prodMockBlocked);

  const db = new Client(DB);
  await db.connect();

  // Synthetic seed
  await db.query('BEGIN');
  await db.query(`DELETE FROM public.hazard_versions WHERE hazard_id IN (SELECT id FROM public.hazards WHERE description LIKE 'FIX01%')`);
  await db.query(`DELETE FROM public.pg_sync_outbox WHERE aggregate_type = 'hazard' AND aggregate_id IN (SELECT id FROM public.hazards WHERE description LIKE 'FIX01%')`);
  await db.query(`DELETE FROM public.sys_operation_log WHERE target_id IN (SELECT id FROM public.hazards WHERE description LIKE 'FIX01%')`);
  await db.query(`DELETE FROM public.hazards WHERE description LIKE 'FIX01%'`);
  await db.query(`DELETE FROM public.grid_inspection_records WHERE client_request_id LIKE 'fix01%'`);
  await db.query(`DELETE FROM public.wechat_user_bindings WHERE (appid = $1 AND openid LIKE 'mock_%') OR user_id BETWEEN 9101 AND 9105`, [APPID]);
  await db.query(`DELETE FROM public.biz_attachments WHERE uploader_user_id BETWEEN 9101 AND 9105`);
  await db.query(`DELETE FROM public.users WHERE id BETWEEN 9101 AND 9105`);
  await db.query(`DELETE FROM public.employee WHERE id BETWEEN 9001 AND 9005`);
  await db.query(`DELETE FROM public.sys_operation_log WHERE username LIKE '1390000900%'`);

  const hash = bcrypt.hashSync(PASSWORD, 10);
  const employees = [
    [9001, 'E9001', '预演已绑定管理员', '13900009001', false],
    [9002, 'E9002', '预演停用员工', '13900009002', false],
    [9003, 'E9003', '预演新绑定员工', '13900009003', false],
    [9004, 'E9004', '预演绑定不一致员工', '13900009004', false],
    [9005, 'E9005', '预演未绑定普通员工', '13900009005', false],
  ];
  for (const e of employees) {
    await db.query(
      `INSERT INTO public.employee (id, employee_code, name, phone, is_deleted) VALUES ($1,$2,$3,$4,$5)`,
      e
    );
  }
  const users = [
    [9101, '13900009001', '预演已绑定管理员', 'admin', true, 9001],
    [9102, '13900009002', '预演停用员工', 'employee', false, 9002],
    [9103, 'bind_user_9003', '预演新绑定员工', 'employee', true, 9003],
    [9104, '13900009004', '预演绑定不一致员工', 'employee', true, 9004],
    [9105, '13900009005', '预演未绑定普通员工', 'employee', true, 9005],
  ];
  for (const u of users) {
    const phone = /^1[3-9]\d{9}$/.test(u[1]) ? u[1] : '13900009003';
    await db.query(
      `INSERT INTO public.users (id, username, password_hash, real_name, role, department, phone, is_active, employee_id)
       VALUES ($1,$2,$3,$4,$5,'安环部',$7,$6,$8)`,
      [u[0], u[1], hash, u[2], u[3], u[4], phone, u[5]]
    );
  }
  const bindings = [
    ['mock_bound', 9101, 9001, 'active', 'password'],
    ['mock_disabled', 9102, 9002, 'active', 'password'],
    ['mock_mismatch', 9104, 9005, 'active', 'password'],
  ];
  for (const b of bindings) {
    await db.query(
      `INSERT INTO public.wechat_user_bindings (appid, openid, user_id, employee_id, bind_status, bind_method)
       VALUES ($1,$2,$3,$4,$5,$6)`,
      [APPID, b[0], b[1], b[2], b[3], b[4]]
    );
  }
  await db.query(`SELECT setval('public.employee_id_seq', GREATEST((SELECT MAX(id) FROM public.employee), 9005))`);
  await db.query(`SELECT setval('public.users_id_seq', GREATEST((SELECT MAX(id) FROM public.users), 9105))`);
  await db.query('COMMIT');

  // 2) Health
  const health = await req('GET', '/api/health');
  check('health_200', health.status === 200 && health.json && health.json.success !== false, { status: health.status });

  // 3) Unbound WeChat login -> bindTicket
  const loginNew = await req('POST', '/api/wechat-auth/login', { body: { code: 'mock:new' } });
  const loginNewData = loginNew.json && loginNew.json.data;
  check('wechat_login_unbound_returns_bind_ticket',
    loginNew.status === 200 && loginNewData && loginNewData.bound === false && typeof loginNewData.bindTicket === 'string' && loginNewData.bindTicket.length > 20,
    { status: loginNew.status, bound: loginNewData && loginNewData.bound });

  // 4) Wrong password must not bind
  const badBind = await req('POST', '/api/wechat-auth/bind', {
    body: { bindTicket: loginNewData && loginNewData.bindTicket, username: '13900009003', password: 'WrongPassword!' },
  });
  const badBindCount = await db.query(`SELECT count(*)::int AS n FROM public.wechat_user_bindings WHERE openid='mock_new' AND bind_status='active'`);
  check('wechat_bind_wrong_password_rejected_no_binding', badBind.status === 401 && badBindCount.rows[0].n === 0, { status: badBind.status, bindings: badBindCount.rows[0].n });

  // 5) Correct bind
  const bind = await req('POST', '/api/wechat-auth/bind', {
    body: { bindTicket: loginNewData && loginNewData.bindTicket, username: '13900009003', password: PASSWORD },
  });
  const bindData = bind.json && bind.json.data;
  const bindToken = bindData && (bindData.token || bindData.accessToken);
  const bindRow = await db.query(`SELECT b.id, b.user_id, b.employee_id, b.bind_status, u.employee_id AS user_employee_id
    FROM public.wechat_user_bindings b JOIN public.users u ON u.id=b.user_id
    WHERE b.appid=$1 AND b.openid='mock_new'`, [APPID]);
  check('wechat_bind_success_employee_consistent',
    bind.status === 200 && !!bindToken && bindRow.rows[0] && bindRow.rows[0].bind_status === 'active' && Number(bindRow.rows[0].employee_id) === 9003 && Number(bindRow.rows[0].user_employee_id) === 9003,
    { status: bind.status, binding: bindRow.rows[0] || null });

  // 6) Bound login succeeds and returns server identity
  const loginBound = await req('POST', '/api/wechat-auth/login', { body: { code: 'mock:new' } });
  const loginBoundData = loginBound.json && loginBound.json.data;
  const token = loginBoundData && (loginBoundData.token || loginBoundData.accessToken);
  check('wechat_login_bound_success', loginBound.status === 200 && loginBoundData && loginBoundData.bound === true && !!token, { status: loginBound.status });
  const loginAdmin = await req('POST', '/api/wechat-auth/login', { body: { code: 'mock:bound' } });
  const adminToken = loginAdmin.json && loginAdmin.json.data && (loginAdmin.json.data.token || loginAdmin.json.data.accessToken);
  check('wechat_login_bound_admin_success', loginAdmin.status === 200 && !!adminToken, { status: loginAdmin.status });

  const me = await req('GET', '/api/mobile/v1/me', { token });
  const meEmp = me.json && me.json.employee;
  check('mobile_v1_me_server_identity',
    me.status === 200 && meEmp && meEmp.employeeCode === 'E9003' && meEmp.role === 'employee',
    { status: me.status, employeeCode: meEmp && meEmp.employeeCode, role: meEmp && meEmp.role });

  const meNoToken = await req('GET', '/api/mobile/v1/me');
  check('mobile_v1_me_no_token_401', meNoToken.status === 401, { status: meNoToken.status });

  // 7) Unbound account password token is rejected by v1 guard
  const oldLogin = await req('POST', '/api/mobile/auth/login', { body: { phone: '13900009005', password: PASSWORD } });
  const oldToken = oldLogin.json && oldLogin.json.data && (oldLogin.json.data.token || oldLogin.json.data.accessToken);
  const guardResp = await req('GET', '/api/mobile/v1/me', { token: oldToken });
  check('mobile_v1_unbound_password_token_rejected',
    oldLogin.status === 200 && !!oldToken && [401, 403].includes(guardResp.status) && guardResp.json && guardResp.json.errorCode === 'WECHAT_BINDING_REQUIRED',
    { loginStatus: oldLogin.status, guardStatus: guardResp.status, errorCode: guardResp.json && guardResp.json.errorCode, message: guardResp.json && guardResp.json.message });

  // 8) Disabled and mismatched identities rejected
  const disabledLogin = await req('POST', '/api/wechat-auth/login', { body: { code: 'mock:disabled' } });
  check('wechat_login_disabled_employee_403', disabledLogin.status === 403, { status: disabledLogin.status, message: disabledLogin.json && disabledLogin.json.message });
  const mismatchLogin = await req('POST', '/api/wechat-auth/login', { body: { code: 'mock:mismatch' } });
  check('wechat_login_employee_mismatch_409', mismatchLogin.status === 409 && mismatchLogin.json && mismatchLogin.json.errorCode === 'EMPLOYEE_MISMATCH', { status: mismatchLogin.status, errorCode: mismatchLogin.json && mismatchLogin.json.errorCode });

  // 9) Attachment upload + authorized URL + legacy token mapping
  const png1x1 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2n1cAAAAASUVORK5CYII=', 'base64');
  const fd = new FormData();
  fd.append('file', new Blob([png1x1], { type: 'image/png' }), 'fix01-photo.png');
  const upload = await req('POST', '/api/mobile/v1/attachments', { token, body: fd });
  const attachmentId = upload.json && upload.json.data && upload.json.data.attachmentId;
  check('attachment_upload_201', upload.status === 201 && !!attachmentId, { status: upload.status, attachmentId: attachmentId || null, message: upload.json && upload.json.message });

  const urlResp = await req('GET', `/api/mobile/v1/attachments/${attachmentId}/url`, { token });
  check('attachment_authorized_url_200', urlResp.status === 200 && urlResp.json && urlResp.json.data && /^http:\/\/127\.0\.0\.1:5698\//.test(urlResp.json.data.url), { status: urlResp.status, hasUrl: !!(urlResp.json && urlResp.json.data && urlResp.json.data.url) });

  const legacyToken = 'fld_synth_fix01_001';
  await db.query(`UPDATE public.biz_attachments SET legacy_feishu_file_token=$1, migration_batch_id='SYNTH-WP-E-02' WHERE id=$2`, [legacyToken, attachmentId]);
  const legacyUrl = await req('GET', `/api/mobile/v1/attachments/legacy/${legacyToken}/url`, { token });
  check('attachment_legacy_token_mapped_url_200', legacyUrl.status === 200 && legacyUrl.json && legacyUrl.json.data && !!legacyUrl.json.data.url, { status: legacyUrl.status });
  const legacyUnknown = await req('GET', '/api/mobile/v1/attachments/legacy/fld_unknown_xyz/url', { token });
  check('attachment_legacy_token_unknown_404', legacyUnknown.status === 404 && legacyUnknown.json && legacyUnknown.json.errorCode === 'LEGACY_ATTACHMENT_NOT_MIGRATED', { status: legacyUnknown.status, errorCode: legacyUnknown.json && legacyUnknown.json.errorCode });

  // 10) Mobile hazard submit with attachment ID; forged body role must not become DB actor.
  const clientRequestId = 'fix01-hazard-' + crypto.randomBytes(4).toString('hex');
  const submit = await req('POST', '/api/mobile/v1/hazard/submit', {
    token,
    body: {
      client_request_id: clientRequestId,
      description: `${RUN} 合成隐患：井盖破损`,
      town: '预演乡镇',
      category: '设施',
      level: '一般隐患',
      location: '合成点位A',
      photo_tokens: [String(attachmentId)],
      role: 'admin',
      user_id: 9101,
      employee_id: 9001,
    },
  });
  const submitData = submit.json && submit.json.data;
  const hid = submitData && (submitData.hazardId || submitData.record_id);
  const hRow = hid ? (await db.query('SELECT id, submitter_user_id, submitter_employee_id, submitter_name, status, description FROM public.hazards WHERE id=$1', [hid])).rows[0] : null;
  check('mobile_hazard_submit_preserves_ui_payload_and_actor',
    submit.status === 200 && !!hid && hRow && Number(hRow.submitter_user_id) === 9103 && Number(hRow.submitter_employee_id) === 9003 && hRow.submitter_name === '预演新绑定员工',
    { status: submit.status, hid: hid || null, actorUserId: hRow && hRow.submitter_user_id, actorEmployeeId: hRow && hRow.submitter_employee_id });

  const hVer = hid ? await db.query('SELECT version, changed_by, change_type FROM public.hazard_versions WHERE hazard_id=$1 ORDER BY id', [hid]) : { rows: [] };
  const hOutbox = hid ? await db.query(`SELECT count(*)::int AS n FROM public.pg_sync_outbox WHERE aggregate_type='hazard' AND aggregate_id=$1`, [hid]) : { rows: [{ n: 0 }] };
  check('mobile_hazard_submit_version_and_outbox_atomic',
    hVer.rows.length === 1 && Number(hVer.rows[0].version) === 1 && hVer.rows[0].changed_by === '预演新绑定员工' && hOutbox.rows[0].n >= 1,
    { versions: hVer.rows, outbox: hOutbox.rows[0].n });

  const idem = await req('POST', '/api/mobile/v1/hazard/submit', {
    token,
    body: { client_request_id: clientRequestId, description: '重复提交应幂等', photo_tokens: [] },
  });
  const hCount = await db.query('SELECT count(*)::int AS n FROM public.hazards WHERE client_request_id=$1', [clientRequestId]);
  check('mobile_hazard_submit_idempotent', idem.status === 200 && idem.json && idem.json.data && idem.json.data.idempotent === true && hCount.rows[0].n === 1, { status: idem.status, count: hCount.rows[0].n });

  // 11) Core read endpoints through legacy path mapping (server gets v1 path directly here)
  for (const [name, p, method] of [
    ['hazard_list', '/api/mobile/v1/hazard/list?scope=mine', 'GET'],
    ['hazard_detail', `/api/mobile/v1/hazard/detail?id=${hid}`, 'GET'],
    ['hazard_todos', '/api/mobile/v1/hazard/todos', 'GET'],
    ['hazard_assignable', '/api/mobile/v1/hazard/assignable', 'GET'],
    ['patrol_meta', '/api/mobile/v1/patrol/meta', 'GET'],
    ['patrol_records', '/api/mobile/v1/patrol/records', 'GET'],
    ['roster', '/api/mobile/v1/roster', 'GET'],
    ['org_subordinates', '/api/mobile/v1/org/subordinates', 'GET'],
    ['inbox', '/api/mobile/v1/inbox', 'GET'],
    ['dispatched', '/api/mobile/v1/dispatched', 'GET'],
    ['summary', '/api/mobile/v1/summary', 'GET'],
    ['training_list', '/api/mobile/v1/training/list', 'POST'],
    ['training_todos', '/api/mobile/v1/training/todos', 'POST'],
    ['training_summary', '/api/mobile/v1/training/summary', 'POST'],
  ]) {
    // hazard/assignable 属于安环管理部权限，普通员工必须 403；管理员须 200。
    const useToken = name === 'hazard_assignable' ? adminToken : token;
    const r = method === 'GET' ? await req('GET', p, { token: useToken }) : await req('POST', p, { token: useToken, body: {} });
    check('read_' + name + '_200', r.status === 200 && r.json && r.json.success === true, { status: r.status, message: r.json && r.json.message });
    if (name === 'hazard_assignable') {
      const denied = await req('GET', p, { token });
      check('hazard_assignable_non_admin_403', denied.status === 403, { status: denied.status });
    }
  }

  // 12) Patrol submit with attachment
  const patrolReq = 'fix01-patrol-' + crypto.randomBytes(4).toString('hex');
  const patrol = await req('POST', '/api/mobile/v1/patrol/submit', {
    token,
    body: {
      client_request_id: patrolReq,
      grid: '预演网格A',
      problem_type: '无异常',
      description: `${RUN} 合成巡查记录`,
      photo_tokens: [String(attachmentId)],
      town: '预演乡镇',
      role: 'admin',
    },
  });
  const patrolRow = (await db.query('SELECT id, submitter_employee_id, photos FROM public.grid_inspection_records WHERE client_request_id=$1', [patrolReq])).rows[0];
  check('mobile_patrol_submit_with_attachment',
    patrol.status === 200 && patrolRow && Number(patrolRow.submitter_employee_id) === 9003 && Array.isArray(patrolRow.photos) && patrolRow.photos.includes(String(attachmentId)),
    { status: patrol.status, recordId: patrolRow && patrolRow.id, photos: patrolRow && patrolRow.photos });

  // 13) Password change through unified v1 endpoint shape
  const pwd = await req('POST', '/api/mobile/auth/password', {
    token: token,
    body: { old_password: PASSWORD, new_password: 'Preprod!2026Changed', confirm_password: 'Preprod!2026Changed' },
  });
  // Above path is legacy; server does not mount legacy auth password here, so verify v1 directly.
  const pwdV1 = await req('POST', '/api/mobile/v1/account/password', {
    token,
    body: { old_password: PASSWORD, new_password: 'Preprod!2026Changed', confirm_password: 'Preprod!2026Changed' },
  });
  check('mobile_v1_password_change_changed_flag', pwdV1.status === 200 && pwdV1.json && pwdV1.json.success === true && pwdV1.json.data && pwdV1.json.data.changed === true, { legacyProbeStatus: pwd.status, v1Status: pwdV1.status });

  await db.end();

  const failed = results.filter((r) => !r.ok);
  console.log(`SUMMARY total=${results.length} passed=${results.length - failed.length} failed=${failed.length}`);
  if (failed.length) {
    console.log('FAILED: ' + failed.map((f) => f.name).join(', '));
    process.exitCode = 1;
  }
}

main().catch((e) => {
  console.error('FATAL', e && e.stack ? e.stack : e);
  process.exitCode = 2;
});


