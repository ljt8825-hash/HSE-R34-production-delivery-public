// CF-WPS-11 H5 前端公共请求封装（最小实现）
// CF-WPS-23 变更：
//   ① 会话从 sessionStorage 迁到 localStorage —— 关掉浏览器/微信重进仍然免登录；
//      兼容读取旧的 sessionStorage 数据，读到即迁走（无需用户重新登录）。
//   ② 新增「记住我」：显式勾选后在本机保存手机号+密码，会话过期时**静默重登**，
//      用户不再看到登录页。凭据仅存本机浏览器，退出登录时一并清除。
// - 绝不缓存/打印 token 与密码（唯一例外：用户主动勾选「记住我」时保存的登录凭据）
const H5_SESSION_KEY = 'h5_session_token';
const H5_SESSION_EXP_KEY = 'h5_session_exp';
const H5_CREDS_KEY = 'hse_login_creds_v1';
const H5_DEFAULT_TTL_MS = 7200 * 1000; // 与 Worker 默认 MOBILE_SESSION_TTL_SECONDS 一致

/* ---------------- 会话读写 ---------------- */
// 旧版（CF-WPS-11~22）把会话存在 sessionStorage：读到就迁移到 localStorage，
// 让升级前已登录的用户不用重新登录，也能享受「关掉浏览器仍免登录」。
function migrateLegacySession() {
  try {
    if (localStorage.getItem(H5_SESSION_KEY)) return;
    const legacy = sessionStorage.getItem(H5_SESSION_KEY);
    if (!legacy) return;
    localStorage.setItem(H5_SESSION_KEY, legacy);
    localStorage.setItem(H5_SESSION_EXP_KEY,
      sessionStorage.getItem(H5_SESSION_EXP_KEY) || String(Date.now() + H5_DEFAULT_TTL_MS));
    sessionStorage.removeItem(H5_SESSION_KEY);
    sessionStorage.removeItem(H5_SESSION_EXP_KEY);
  } catch { /* 隐私模式/存储被禁：保持原样，不影响读取 */ }
}
function getToken() {
  if (isHsePgMode()) {
    const s = getHsePgSession();
    return (s && s.getAccessToken()) || '';
  }
  migrateLegacySession();
  return localStorage.getItem(H5_SESSION_KEY) || sessionStorage.getItem(H5_SESSION_KEY) || '';
}
function getSessionExp() {
  migrateLegacySession();
  return Number(localStorage.getItem(H5_SESSION_EXP_KEY) || sessionStorage.getItem(H5_SESSION_EXP_KEY) || 0);
}
function setSession(token, expiresIn) {
  const ms = Number(expiresIn) > 0 ? Number(expiresIn) * 1000 : H5_DEFAULT_TTL_MS;
  try {
    localStorage.setItem(H5_SESSION_KEY, token);
    localStorage.setItem(H5_SESSION_EXP_KEY, String(Date.now() + ms));
  } catch { /* 隐私模式/存储被禁：降级为仅本次会话可用 */ }
  sessionStorage.removeItem(H5_SESSION_KEY);
  sessionStorage.removeItem(H5_SESSION_EXP_KEY);
}
function clearSession() {
  try {
    localStorage.removeItem(H5_SESSION_KEY);
    localStorage.removeItem(H5_SESSION_EXP_KEY);
  } catch { /* ignore */ }
  sessionStorage.removeItem(H5_SESSION_KEY);
  sessionStorage.removeItem(H5_SESSION_EXP_KEY);
}
function sessionExpiredLocally() {
  if (isHsePgMode()) {
    const s = getHsePgSession();
    return !(s && s.isAuthenticated());
  }
  const exp = getSessionExp();
  return !exp || Date.now() > exp;
}

/* ---------------- 回登录页（唯一出口） ---------------- */
// CF-WPS-24：一律用 location.replace —— 失效会话不得在历史栈里留下「回得去但已登出」的页面，
// 否则用户在 /check 上按返回键会退回一个已失效的页面，再被踢去登录，来回弹。
// Pages 启用了 pretty URL（线上是 /login，不是 /login.html），故守卫同时兼容两种写法。
function redirectToLogin() {
  if (/\/login(\.html)?$/.test(location.pathname)) return;   // 已在登录页，别自跳
  location.replace('./login.html');
}

/* ---------------- 「记住我」凭据（仅本机） ---------------- */
// 密码口径 = 姓名拼音首字母(小写) + 手机号后 4 位（台账派生，非高价值凭据）
function saveLoginCreds(phone, password) {
  try { localStorage.setItem(H5_CREDS_KEY, JSON.stringify({ phone, password })); } catch { /* ignore */ }
}
function loadLoginCreds() {
  try {
    const s = localStorage.getItem(H5_CREDS_KEY);
    if (!s) return null;
    const o = JSON.parse(s);
    return o && o.phone && o.password ? o : null;
  } catch { return null; }
}
function clearLoginCreds() {
  try { localStorage.removeItem(H5_CREDS_KEY); } catch { /* ignore */ }
}

/* ---------------- 静默重登 ---------------- */
// token 缺失/过期时，用已保存凭据换新 token（用户无感）。
// force=true：忽略本地 exp 判断，直接换新 token（用于服务端返回 401 后重试）。
// 返回 true = 已拿到可用会话；false = 需人工登录。
// CF-WPS-33：失败原因，供调用方区分「网络不通」与「凭据被拒」
//   'nocreds'  本机没有记住的凭据 → 必须人工登录
//   'network'  超时/断网 → 可凭本机身份快照离线进入
//   'rejected' 服务端明确拒绝（密码规则变更/账号停用）→ 必须人工登录
let lastAuthFail = null;
async function ensureSession(force) {
  if (isHsePgMode()) {
    const s = getHsePgSession();
    if (s && s.getAccessToken() && !force) { lastAuthFail = null; if (typeof window !== 'undefined') window.lastAuthFail = null; return true; }
    const ok = s ? await s.refresh() : false;
    lastAuthFail = ok ? null : (s && (s.getRefreshToken() || s.getAccessToken()) ? 'network' : 'nocreds');
    if (typeof window !== 'undefined') window.lastAuthFail = lastAuthFail;
    return !!ok;
  }
  if (!force && getToken() && !sessionExpiredLocally()) { lastAuthFail = null; return true; }
  const c = loadLoginCreds();
  if (!c) { lastAuthFail = 'nocreds'; return false; }
  try {
    const res = await fetchWithTimeout(API_BASE + '/api/mobile/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: c.phone, password: c.password }),
    }, H5_LOGIN_TIMEOUT_MS);
    let json = null;
    try { json = await res.json(); } catch { /* ignore */ }
    if (res.status === 200 && json && json.success && json.token) {
      setSession(json.token, json.expiresIn);
      lastAuthFail = null;
      return true;
    }
    // 凭据已失效（密码规则变更 / 账号停用）→ 丢弃并回登录页
    clearLoginCreds();
    clearSession();
    lastAuthFail = 'rejected';
    return false;
  } catch {
    lastAuthFail = 'network';
    return false; // 网络异常/超时：保留凭据，下次网络恢复再试
  }
}

/* ---------------- 超时保护（CF-WPS-33） ----------------
   现场 4G/乡镇信号差，Worker 冷启动又要回源飞书，登录实测冷启 3s、弱网可达 10s+。
   原实现 fetch 无超时：一旦请求悬挂，启动页会**永久停在「正在验证登录状态…」**。
   统一走 fetchWithTimeout：超时按失败处理（status 0），调用方按未同步/稍后重试处理，
   绝不再让界面无出口地干等。 */
const H5_LOGIN_TIMEOUT_MS = 15000;   // 登录宽容一些（冷启动 + 飞书 token）
const H5_API_TIMEOUT_MS = 20000;     // 业务接口（提交带照片时更慢）
function fetchWithTimeout(url, opt, timeoutMs) {
  if (typeof AbortController === 'undefined') return fetch(url, opt); // 老 WebView 无 AbortController：保持原行为
  const ac = new AbortController();
  const t = setTimeout(() => { try { ac.abort(); } catch { /* ignore */ } }, timeoutMs);
  return fetch(url, Object.assign({}, opt, { signal: ac.signal })).finally(() => clearTimeout(t));
}

/* ---------------- 请求封装 ---------------- */
async function legacyMobileApi(path, body, method) {
  const isLogin = path.endsWith('/auth/login');
  const send = (tk) => fetchWithTimeout(API_BASE + path, {
    method: method || (body ? 'POST' : 'GET'),
    headers: tk ? { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + tk }
                : { 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  }, H5_API_TIMEOUT_MS);

  let res;
  try {
    res = await send(getLegacyToken());
  } catch (e) {
    return { status: 0, body: {}, timeout: true };   // 超时/断网：调用方视为未成功，稍后重试
  }

  // 401 = 登录态失效 → 先尝试静默重登并重试一次；仍失败才回登录页
  if (res.status === 401 && !isLogin) {
    const ok = await ensureLegacySession(true);
    if (ok) {
      try { res = await send(getLegacyToken()); } catch (e) { return { status: 0, body: {}, timeout: true }; }
    }
    if (!ok || res.status === 401) {
      clearSession();
      redirectToLogin();
    }
  }

  let json = null;
  try { json = await res.json(); } catch { /* ignore */ }
  return { status: res.status, body: json || {} };
}

async function mobileApi(path, body, method) {
  if (isHsePgMode()) return hsePgMobileApi(path, body, method);
  return legacyMobileApi(path, body, method);
}

// HSE-R08 WP-C × WP-D（人工合并去重）：PG 模式下的旧只读兼容请求。
// 唯一实现：绝不触发旧登录/清会话/跳登录页——不让旧通道 401 反向清理 PG 会话或跳登录页。
// 与 legacyMobileApi 的区别：
//   - 不调用 ensureLegacySession，不 clearSession，不 redirectToLogin；
//   - 只在本机已存在未过期的旧 h5_session_token 时携带它；没有就明确返回 compat_unavailable；
//   - 返回体显式带 _dataSource:'feishu_fallback'，调用方不得把它当 pg 数据。
async function legacyCompatReadNoRedirect(path) {
  if (!getLegacyToken() || sessionExpiredLocallyLegacy()) {
    return { status: 503, body: { success: false, code: 'LEGACY_COMPAT_SESSION_UNAVAILABLE', message: '旧只读兼容通道无有效会话，未发起请求', _source: 'feishu_fallback_failed', _dataSource: 'feishu_fallback_failed', dataSource: 'feishu_fallback_failed' } };
  }
  let res;
  try {
    res = await fetchWithTimeout(API_BASE + path, {
      method: 'GET',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + getLegacyToken() },
    }, H5_API_TIMEOUT_MS);
  } catch (e) {
    return { status: 0, body: { success: false, code: 'LEGACY_COMPAT_NETWORK_ERROR', message: '旧只读兼容通道不可达', _source: 'feishu_fallback_failed', _dataSource: 'feishu_fallback_failed', dataSource: 'feishu_fallback_failed' }, timeout: true };
  }
  let json = null;
  try { json = await res.json(); } catch { /* ignore */ }
  return { status: res.status, body: json || {} };
}

// 照片上传（multipart；employee_code 由 Worker 从 Session 注入，前端不传）
// CF-WPS-103：原实现用裸 fetch 且无超时，乡镇弱网下上传会悬挂几分钟，
// 把补传队列整个堵死（单飞锁在途、40s 兜底轮询进不来）→ 用户以为失败、关页面走人。
// 现在统一走 fetchWithTimeout（60s：照片较大，宁可多等也不能无限悬挂）；
// 超时/断网按 {status:0} 返回（与 mobileApi 同口径），调用方交给补传队列重试。
const H5_UPLOAD_TIMEOUT_MS = 60000;
async function legacyMobileUpload(file, clientRequestId) {
  const token = getLegacyToken();
  const fd = new FormData();
  fd.append('file', file, file.name);
  if (clientRequestId) fd.append('client_request_id', clientRequestId);
  let res;
  try {
    res = await fetchWithTimeout(API_BASE + '/api/mobile/upload', {
      method: 'POST',
      headers: token ? { 'Authorization': 'Bearer ' + token } : {},
      body: fd,
    }, H5_UPLOAD_TIMEOUT_MS);
  } catch (e) {
    return { status: 0, body: {}, timeout: true };
  }
  let json = null;
  try { json = await res.json(); } catch { /* ignore */ }
  if (res.status === 401) {
    clearSession();
    redirectToLogin();
  }
  return { status: res.status, body: json || {} };
}

async function mobileUpload(file, clientRequestId) {
  if (isHsePgMode()) return hsePgMobileUpload(file, clientRequestId);
  return legacyMobileUpload(file, clientRequestId);
}

/* ---------------- HSE-R05 WP-D：统一底座 PG 模式（localStorage.hse_data_mode === 'pg'） ----------------
   仅当显式开启 hse_data_mode='pg' 时生效；默认（未开启）保持上述 legacyMobileApi/legacyMobileUpload 原行为 100% 不变。
   PG 模式规则：
   - 写请求（巡查提交 / 活动提交 / 附件上传）只走统一底座 /hse-api → /api/mobile/v1/*，绝不写入旧 Worker / 飞书；
   - 巡查提交与培训列表等读请求：仅在「网络不可达 / 超时 / 502 / 503 / 504」时允许旧只读查询回退（标记 _source:'feishu_fallback'）；
     401 / 403 / 409 / 400 一律不回退、不清会话；403 WRITE_ENDPOINT_BLOCKED 如实上抛；
   - 后端 access/refresh token 独立存放在 hse_backend_access_token / hse_backend_refresh_token，绝不携带旧 h5_session_token 到 /hse-api。
*/
function getLegacyToken() {
  migrateLegacySession();
  return localStorage.getItem(H5_SESSION_KEY) || sessionStorage.getItem(H5_SESSION_KEY) || '';
}

async function ensureLegacySession(force) {
  if (!force && getLegacyToken() && !sessionExpiredLocallyLegacy()) { return true; }
  const c = loadLoginCreds();
  if (!c) return false;
  try {
    const res = await fetchWithTimeout(API_BASE + '/api/mobile/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: c.phone, password: c.password }),
    }, H5_LOGIN_TIMEOUT_MS);
    let json = null;
    try { json = await res.json(); } catch { /* ignore */ }
    if (res.status === 200 && json && json.success && json.token) {
      localStorage.setItem(H5_SESSION_KEY, json.token);
      localStorage.setItem(H5_SESSION_EXP_KEY, String(Date.now() + (Number(json.expiresIn) > 0 ? Number(json.expiresIn) : 7200) * 1000));
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

function sessionExpiredLocallyLegacy() {
  migrateLegacySession();
  const exp = Number(localStorage.getItem(H5_SESSION_EXP_KEY) || sessionStorage.getItem(H5_SESSION_EXP_KEY) || 0);
  return !exp || Date.now() > exp;
}

function isHsePgMode() {
  try {
    return localStorage.getItem('hse_data_mode') === 'pg' &&
      typeof window !== 'undefined' &&
      !!(window.HseSession || (typeof HseSession !== 'undefined' && HseSession));
  } catch {
    return false;
  }
}

let hsePgSessionInst = null;
function getHsePgSession() {
  if (hsePgSessionInst) return hsePgSessionInst;
  const mod = (typeof window !== 'undefined' && window.HseSession) ? window.HseSession : HseSession;
  hsePgSessionInst = mod.createHseSession({
    baseUrl: '/hse-api',
    timeoutMs: H5_API_TIMEOUT_MS,
    onAuthExpired() {
      // HseSession 已自行清除 hse_backend_*；不动旧 h5_session_token。
      // 默认不在运行中断言强制跳转（H5 boot 自己会按 ensureSession 决策），如显式需要可开启：
      if (typeof window !== 'undefined' && window.__HSE_PG_AUTO_REDIRECT === true) {
        try { redirectToLogin(); } catch { /* ignore */ }
      }
    },
  });
  return hsePgSessionInst;
}

async function hsePgLogin(username, password) {
  try {
    const sess = getHsePgSession();
    const user = await sess.login(String(username || '').trim(), String(password || ''));
    return { ok: true, status: 200, user, accessToken: sess.getAccessToken() };
  } catch (e) {
    return { ok: false, status: (e && e.status) || 0, message: (e && e.message) || '登录失败' };
  }
}

async function hsePgLogout() {
  const sess = getHsePgSession();
  return sess.logout();
}

function parseQueryOf(path) {
  const out = {};
  const qi = String(path || '').indexOf('?');
  if (qi < 0) return out;
  String(path).slice(qi + 1).split('&').forEach((kv) => {
    if (!kv) return;
    const eq = kv.indexOf('=');
    const k = decodeURIComponent(eq < 0 ? kv : kv.slice(0, eq));
    const v = decodeURIComponent(eq < 0 ? '' : kv.slice(eq + 1));
    if (k) out[k] = v;
  });
  return out;
}

function isReadFallbackAllowed(err) {
  if (!err) return false;
  if (err.status === 401 || err.status === 403 || err.status === 400 || err.status === 404 || err.status === 409 || err.status === 422) return false;
  return !!(err.isNetworkError || err.isTimeout || err.status === 0 || err.status === 502 || err.status === 503 || err.status === 504);
}

function extractV1AttachmentIds(body) {
  const ids = [];
  const push = (v) => {
    const s = String(v == null ? '' : v).trim();
    if (s && /^\d+$/.test(s) && !ids.includes(s)) ids.push(s);
  };
  if (Array.isArray(body && body.attachmentIds)) body.attachmentIds.forEach(push);
  if (Array.isArray(body && body.attachment_ids)) body.attachment_ids.forEach(push);
  if (Array.isArray(body && body.photo_tokens)) {
    body.photo_tokens.forEach((t) => {
      const s = String(t || '');
      if (s.indexOf('v1:') === 0) push(s.slice(3));
      else if (/^\d+$/.test(s)) push(s);
    });
  }
  return ids;
}

async function hsePgPatrolWrite(body) {
  const sess = getHsePgSession();
  const b = body || {};
  const clientRequestId = String(b.clientRequestId || b.client_request_id || '').trim() ||
    ('h5_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 10));
  const rawTime = String(b.inspectedAt || b.inspection_time || '').trim();
  const tms = rawTime ? Date.parse(rawTime.replace(' ', 'T')) : NaN;
  const inspectedAt = Number.isFinite(tms) ? new Date(tms).toISOString() : new Date().toISOString();
  // R07 WP-C：不伪造乡镇编码，也不默认填充「未指定乡镇」；仅在客户端确有权重值时才携带 townshipCode。
  // 空值/占位符不传该字段，由服务端 R04 权威映射（employee -> township）裁决归属；不匹配时由服务端 403 fail-closed。
  const rawTownship = String(b.townshipCode || b.township_code || b.grid || '').trim().slice(0, 64);
  const townshipCode = rawTownship === '未指定乡镇' ? '' : rawTownship;
  const content = String(b.content || b.description || b.problem_type || '巡查记录');
  try {
    const payload = { clientRequestId, inspectedAt, content, attachmentIds: extractV1AttachmentIds(b) };
    if (townshipCode) payload.townshipCode = townshipCode;
    const res = await sess.submitPatrol(payload);
    const data = (res && res.data) || res || {};
    return {
      status: 200,
      body: {
        success: true,
        recordIds: [String(data.id || data.recordId || '')],
        deduplicated: !!(data.deduplicated || data.idempotent || data.idempotentReplay || (res && (res.deduplicated || res.idempotentReplay))),
        assigned: false,
        code: 'OK',
        message: (res && res.message) || '已提交至统一底座',
        _source: 'pg',
        _dataSource: 'pg',
      },
    };
  } catch (e) {
    return {
      status: (e && e.status) || 0,
      timeout: !!(e && e.isTimeout),
      body: {
        success: false,
        code: (e && (e.errorCode || e.code)) || ((e && e.status) ? e.status : 'PG_NETWORK_ERROR'),
        errorCode: e && e.errorCode,
        message: (e && e.message) || '提交失败',
        _source: 'pg',
      },
    };
  }
}

// HSE-R08 WP-D：PG 巡查列表/详情行 → H5 既有服务端记录视图（字段名与 Worker patrolRecordView 对齐）。
// 注意：PG 巡查底座记录不含飞书台账的「是否三违/违章描述」列，这里如实留空，不伪造三违内容；
// 详情附带的 PG 附件（slot=scene/rectify）映射为 v1:<id> 附件令牌（由底座鉴权接口取流）。
function mapPgPatrolRow(x) {
  const r = x || {};
  return {
    record_id: String(r.id != null ? r.id : (r.record_id || '')),
    is_violation: r.is_violation === '是' ? '是' : '否',
    violation_desc: r.violation_desc || '',
    checker_name: r.inspector_name || (r.inspector_employee_id ? '员工#' + r.inspector_employee_id : '—'),
    grid: r.township_code || r.grid || '',
    problem_type: r.problem_type || '',
    note: r.content || r.note || '',
    description: r.content || r.description || '',
    inspection_time: r.inspected_at || r.created_at || '',
    created_at: r.created_at || '',
    todo_status: r.todo_status || '',
    _dataSource: 'pg',
  };
}
function mapPgSummaryDto(d) {
  const raw = d || {};
  const today = (raw.todayStats && typeof raw.todayStats === 'object') ? raw.todayStats : {};
  const mod = (raw.moduleStatus && typeof raw.moduleStatus === 'object') ? raw.moduleStatus : {};
  const numOrNull = (v) => (v === null || v === undefined || v === '' || typeof v === 'boolean' || !Number.isFinite(Number(v)) ? null : Number(v));
  // PG 首页 DTO 只有今日三项（patrolCount/hazardOpen/trainingCompleted）+ 模块状态；
  // 旧 H5 首页卡片消费的本月六项（month_post/month_dispatch/pending/rectified/dispatch_pending/dispatch_done）
  // 在 PG 侧尚未提供口径 → 一律 null + fieldStatus 标明 not_provided/unavailable，绝不伪造 0。
  const fieldStatus = {
    month_post: 'not_provided', month_dispatch: 'not_provided',
    pending: (today.hazardOpen === null && mod.hazard === 'unavailable') ? 'unavailable' : 'not_provided',
    rectified: 'not_provided', dispatch_pending: 'not_provided', dispatch_done: 'not_provided',
  };
  const out = {
    success: true,
    month_post: null, month_dispatch: null, pending: null, rectified: null,
    dispatch_pending: null, dispatch_done: null,
    todayStats: {
      patrolCount: numOrNull(today.patrolCount),
      hazardOpen: numOrNull(today.hazardOpen),
      trainingCompleted: numOrNull(today.trainingCompleted),
    },
    moduleStatus: mod,
    unavailableReasons: Array.isArray(raw.unavailableReasons) ? raw.unavailableReasons : [],
    pendingTodos: raw.pendingTodos || { hazardRectifyDue: null, trainingDue: null },
    fieldStatus,
    fetchedAt: raw.fetchedAt || null,
    source: 'pg',
    dataSource: 'pg',
    _source: 'pg',
    _dataSource: 'pg',
    _rawV1: raw,
  };
  return out;
}
async function hsePgPatrolDetail(rawId) {
  const id = String(rawId == null ? '' : rawId).trim();
  if (!/^\d+$/.test(id) || Number(id) <= 0) {
    return { status: 400, body: { success: false, code: 'INVALID_RECORD_ID', message: '记录 ID 无效', _source: 'pg', _dataSource: 'pg', dataSource: 'pg' } };
  }
  const sess = getHsePgSession();
  try {
    const r = await sess.apiFetch('/patrol/records/' + encodeURIComponent(id), { method: 'GET' });
    const d = (r && r.data) || r || {};
    const row = d.record || null;
    if (!row) {
      return { status: 404, body: { success: false, code: 'PATROL_NOT_FOUND', message: '巡查记录不存在', _source: 'pg', _dataSource: 'pg', dataSource: 'pg' } };
    }
    const mapped = mapPgPatrolRow(row);
    const atts = Array.isArray(d.attachments) ? d.attachments : [];
    const scene = atts.filter((a) => String(a.slot || 'scene') === 'scene').map((a) => 'v1:' + String(a.id));
    const rectify = atts.filter((a) => String(a.slot || '') === 'rectify').map((a) => 'v1:' + String(a.id));
    mapped.scene_photo_tokens = scene;
    mapped.rectify_photo_tokens = rectify;
    mapped.photo_count = scene.length;
    mapped.rectify_photo_count = rectify.length;
    mapped.attachments = atts;
    return { status: 200, body: { success: true, record: mapped, _source: 'pg', _dataSource: 'pg', dataSource: 'pg' } };
  } catch (e) {
    const st = (e && e.status) || 0;
    const src = st === 0 ? 'pg_unavailable' : 'pg_error';
    return {
      status: st,
      body: {
        success: false,
        code: (e && (e.errorCode || e.code)) || (st ? String(st) : 'PG_NETWORK_ERROR'),
        message: (e && e.message) || '详情读取失败',
        pgAvailable: false,
        _source: src,
        _dataSource: src,
        dataSource: src,
      },
    };
  }
}

async function hsePgReadWithOptionalLegacyFallback(kind, query, legacyPath) {
  const sess = getHsePgSession();
  try {
    if (kind === 'patrol') {
      const r = await sess.getPatrolList(query);
      const d = (r && r.data) || r || {};
      const rows = Array.isArray(d.rows) ? d.rows : [];
      const pageSize = Number(d.pageSize || query.pageSize || 20);
const records = rows.map(mapPgPatrolRow);
      return { status: 200, body: { success: true, records, rows, page: d.page || 1, pageSize, has_more: rows.length >= pageSize, empty: rows.length === 0, _source: 'pg', _dataSource: 'pg', dataSource: 'pg' } };
    }
    if (kind === 'training') {
      const r = await sess.getTrainingList(query);
      const d = (r && r.data) || r || {};
      const rows = Array.isArray(d.rows) ? d.rows : (Array.isArray(r && r.rows) ? r.rows : []);
      const byBatch = new Map();
      rows.forEach((row) => {
        const k = String(row.batch_no || row.id || '未分批');
        if (!byBatch.has(k)) byBatch.set(k, []);
        byBatch.get(k).push(row);
      });
      const groups = Array.from(byBatch.entries()).map(([batch, items]) => ({
        batch,
        town: (items[0] && items[0].town) || '',
        month: (items[0] && items[0].month) || '',
        items,
      }));
return { status: 200, body: { success: true, ok: true, rows, groups, data: { rows }, empty: rows.length === 0, _source: 'pg', _dataSource: 'pg', dataSource: 'pg' } };
    }
    if (kind === 'summary') {
      const r = await sess.getSummary();
      const d = (r && r.data) || r || {};
return { status: 200, body: mapPgSummaryDto(d) };
    }
    const r = await sess.getMe();
    const d = (r && r.data) || r || {};
    const emp = Object.assign({}, d.employee || {});
    const sysRole = String((d.user && d.user.role) || '');
    const roleCn = sysRole === 'township_manager' || sysRole === 'manager' ? '经理'
      : (sysRole === 'group_admin' ? '公司管理'
      : (sysRole === 'grid_inspector' ? '管理员'
      : (sysRole === 'admin' || sysRole === 'system_admin' || sysRole === 'hse_manager' ? '管理员' : '')));
    emp.pgRole = sysRole;
    emp.pgEmployeeId = d.employee && d.employee.employeeId != null ? String(d.employee.employeeId) : '';
    if (!emp.position) emp.position = roleCn || sysRole || '';
    if (!emp.id && emp.employeeId) emp.id = String(emp.employeeId);
    return { status: 200, body: { success: true, employee: emp, user: d.user || null, _source: 'pg', _dataSource: 'pg', dataSource: 'pg' } };
  } catch (e) {
    if (!isReadFallbackAllowed(e)) {
      const st = (e && e.status) || 0;
      const src = st === 0 ? 'pg_unavailable' : 'pg_error';
      return {
        status: st,
        body: { success: false, message: (e && e.message) || '读取失败', code: e && (e.errorCode || e.code), pgAvailable: false, _source: src, _dataSource: src, dataSource: src },
      };
    }
    // 仅读查询在「网络不可达 / 超时 / 502 / 503 / 504」允许回退旧只读通道；绝不回退写请求、绝不在 401/403 回退
// HSE-R08 WP-D：回退请求不让旧通道 401 反向清理 PG 会话或跳登录页
    const fb = await legacyCompatReadNoRedirect(legacyPath);
    if (fb && fb.status === 200 && fb.body && fb.body.success !== false) {
      const upstream = fb.body.upstreamSource || fb.body.dataSource || fb.body._dataSource || fb.body._source || 'feishu_compat';
      fb.body._source = 'feishu_fallback';
      fb.body._dataSource = 'feishu_fallback';
      fb.body.dataSource = 'feishu_fallback';
      fb.body.upstreamSource = upstream === 'feishu_fallback' ? 'feishu_compat' : upstream;
      fb.body._fallbackReason = (e && (e.errorCode || e.message)) || 'upstream_network';
      return fb;
    }
    const pgSt = (e && typeof e.status === 'number') ? e.status : null;
    return {
      status: pgSt !== null ? pgSt : ((fb && fb.status) || 503),
      body: {
        success: false,
        message: '统一底座暂不可达（' + ((e && e.message) || '') + '），旧只读通道亦未返回有效数据',
        pgAvailable: false,
        _source: 'feishu_fallback_failed',
        _dataSource: 'feishu_fallback_failed',
        dataSource: 'feishu_fallback_failed',
      },
    };
  }
}

// R27 WP-C：H5 隐患排查/整改/复核在统一底座（PG）模式下的接口适配。
// 页面仍保留既有 UI 与字段，请求转换为 /api/mobile/v1/hazard/*，响应映射回既有页面 DTO。
function hzPgStatusToLegacy(st) {
  if (st === 'closed') return '已闭环';
  if (st === 'pending_review') return '待验收';
  return '待整改';
}
function hzPgRowToLegacy(x) {
  const row = x || {};
  const atts = Array.isArray(row.attachments) ? row.attachments : [];
  return {
    recordId: String(row.id),
    hazardNo: row.hazardNo || ('PG-' + row.id),
    category: row.hazard_type || '未分类',
    level: row.risk_level || '一般隐患',
    description: row.description || '',
    location: row.location || '',
    findTime: String(row.hazard_date || row.created_at || '').slice(0, 10),
    status: hzPgStatusToLegacy(row.status),
    rectifierId: row.responsible_id != null ? String(row.responsible_id) : '',
    rectifierName: row.responsible_name || '',
    finderName: row.checker_name || '',
    rectifyNote: row.rectification || '',
    rectifySubmittedAt: row.rectify_date ? String(row.rectify_date).slice(0, 10) : '',
    reviewResult: row.review_result === 'pass' ? '通过' : (row.review_result === 'fail' ? '打回' : ''),
    photoTokens: atts.filter((a) => a.slot !== 'rectify').map((a) => 'v1:' + a.id),
    rectifyPhotoTokens: atts.filter((a) => a.slot === 'rectify').map((a) => 'v1:' + a.id),
    _source: 'pg',
  };
}
function hzPgLegacyResult(e) {
  return {
    status: (e && e.status) || 503,
    body: {
      success: false,
      ok: false,
      message: (e && e.message) || '统一底座请求失败',
      code: e && (e.errorCode || e.code),
      errorCode: e && e.errorCode,
      _source: 'pg',
    },
  };
}
function hzPgExtractAttachmentIds(tokens) {
  const out = [];
  for (const tk of (Array.isArray(tokens) ? tokens : [])) {
    const s = String(tk || '');
    if (!s.startsWith('v1:') || !/^\d+$/.test(s.slice(3))) return null;
    out.push(Number(s.slice(3)));
  }
  return out;
}
async function hsePgHazardApi(path, body, verb) {
  const sess = getHsePgSession();
  const purePath = String(path || '').split('?')[0];
  const query = parseQueryOf(path);
  const b = body || {};
  try {
    if (purePath === '/api/mobile/hazard/ai-fill') {
      return { status: 501, body: { success: false, errorCode: 'PG_AI_NOT_MIGRATED', message: '统一底座模式下 AI 识别暂未接入，请手工填写隐患信息', _source: 'pg' } };
    }
    if (purePath === '/api/mobile/hazard/submit' && verb === 'POST') {
      const attIds = hzPgExtractAttachmentIds(b.photo_tokens);
      if (attIds === null) return { status: 400, body: { success: false, message: '照片附件不是统一底座附件，请重新拍摄上传', _source: 'pg' } };
      if (Array.isArray(b.rectify_photo_tokens) && b.rectify_photo_tokens.length) {
        return { status: 400, body: { success: false, message: '统一底座模式下请先登记隐患，再由整改人上传整改后照片并提交整改；登记时不能直接闭环', _source: 'pg' } };
      }
      const key = String(b.client_request_id || ('h5-hz-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8))).slice(0, 64);
      const payload = {
        hazardType: b.category || '其他',
        riskLevel: b.level || '一般',
        description: String(b.description || '').trim(),
        location: String(b.location || '').trim(),
        clientRequestId: key,
      };
      if (b.find_time) payload.hazardDate = String(b.find_time).slice(0, 10);
      if (attIds.length) payload.attachmentIds = attIds;
      const r = await sess.apiFetch('/hazard/report', { method: 'POST', body: payload, idempotencyKey: key });
      const d = (r && r.data) || r || {};
      return { status: 200, body: { success: true, ok: true, hazardNo: 'PG-' + (d.id != null ? d.id : ''), closed: false, deduplicated: !!d.idempotent, data: d, _source: 'pg' } };
    }
    if (purePath === '/api/mobile/hazard/list' && verb === 'GET') {
      const wantAll = String(query.scope || '') === 'all';
      let r;
      if (wantAll) {
        r = await sess.apiFetch('/hazard/list?page=1&pageSize=100&_=' + Date.now(), { method: 'GET' });
      } else {
        try { r = await sess.apiFetch('/hazard/self-list?page=1&pageSize=100');

        } catch (e) {
          if (e && (e.status === 403 || e.status === 401)) {
            return { status: (e && e.status) || 403, body: { success: false, message: (e && e.message) || '无权读取隐患列表', _source: 'pg' } };
          }
          throw e;
        }
      }
      const rows = (r && r.data && (r.data.rows || r.data.items)) || (Array.isArray(r && r.data) ? r.data : []);
      return { status: 200, body: { success: true, ok: true, items: rows.map(hzPgRowToLegacy), total: (r && r.data && r.data.total) || rows.length, _source: 'pg' } };
    }
    if (purePath === '/api/mobile/hazard/detail' && verb === 'GET') {
      const id = Number(query.id);
      if (!Number.isInteger(id) || id <= 0) return { status: 400, body: { success: false, message: '隐患 ID 非法', _source: 'pg' } };
      let r;
      try {
        r = await sess.apiFetch('/hazard/' + id, { method: 'GET' });
      } catch (e) {
        if (e && e.status === 403) r = await sess.apiFetch('/hazard/self/' + id, { method: 'GET' });
        else throw e;
      }
      const row = (r && r.data) || null;
      if (!row) return { status: 404, body: { success: false, message: '隐患不存在', _source: 'pg' } };
      return { status: 200, body: { success: true, ok: true, item: hzPgRowToLegacy(row), _source: 'pg' } };
    }
    if (purePath === '/api/mobile/hazard/todos' && verb === 'GET') {
      let rows = [];
      try {
        const r = await sess.apiFetch('/hazard/list?page=1&pageSize=100&_=' + Date.now(), { method: 'GET' });
        rows = (r && r.data && r.data.rows) || [];
      } catch (e) {
        if (!e || e.status !== 403) throw e;
        const r2 = await sess.apiFetch('/hazard/self-list?page=1&pageSize=100&_=' + Date.now(), { method: 'GET' });
        rows = (r2 && r2.data && r2.data.rows) || [];
      }
      const me = null;
      return { status: 200, body: { success: true, ok: true, items: rows.map(hzPgRowToLegacy), _source: 'pg' } };
    }
    if (purePath === '/api/mobile/hazard/assignable' && verb === 'GET') {
      const q = query.q ? '&q=' + encodeURIComponent(String(query.q)) : '';
      const r = await sess.apiFetch('/hazard/assignable?limit=100' + q, { method: 'GET' });
      const items = (r && r.data && (r.data.items || r.data.rows)) || [];
      return { status: 200, body: { success: true, ok: true, items, _source: 'pg' } };
    }
    if (purePath === '/api/mobile/hazard/assign' && verb === 'POST') {
      const id = Number(b.record_id);
      const assignee = Number(b.assignee_id);
      if (!Number.isInteger(id) || id <= 0 || !Number.isInteger(assignee) || assignee <= 0) {
        return { status: 400, body: { success: false, message: '隐患或整改人参数非法', _source: 'pg' } };
      }
      const payload = { assigneeEmployeeId: assignee, comment: 'H5指派整改' };
      if (b.deadline && /^\d{4}-\d{2}-\d{2}$/.test(String(b.deadline))) {
        const d = new Date(String(b.deadline) + 'T23:59:59');
        const days = Math.max(1, Math.ceil((d.getTime() - Date.now()) / 86400000));
        payload.deadlineDays = Math.min(3650, days);
      }
      const r = await sess.apiFetch('/hazard/' + id + '/assign', { method: 'POST', body: payload });
      return { status: 200, body: { success: true, ok: true, data: (r && r.data) || r, notify: 'local', _source: 'pg' } };
    }
    if (purePath === '/api/mobile/hazard/rectify' && verb === 'POST') {
      const id = Number(b.record_id);
      const note = String(b.note || '').trim();
      const attIds = hzPgExtractAttachmentIds(b.photo_tokens);
      if (!Number.isInteger(id) || id <= 0) return { status: 400, body: { success: false, message: '隐患 ID 非法', _source: 'pg' } };
      if (attIds === null) return { status: 400, body: { success: false, message: '照片附件不是统一底座附件，请重新拍摄上传', _source: 'pg' } };
      const payload = { rectification: note || '已完成整改', comment: note || 'H5提交整改' };
      if (attIds.length) payload.attachmentIds = attIds;
      const r = await sess.apiFetch('/hazard/' + id + '/rectify', { method: 'POST', body: payload });
      return { status: 200, body: { success: true, ok: true, data: (r && r.data) || r, _source: 'pg' } };
    }
    if (purePath === '/api/mobile/hazard/review' && verb === 'POST') {
      const id = Number(b.record_id);
      const action = String(b.action || '');
      const comment = String(b.comment || '').trim();
      if (!Number.isInteger(id) || id <= 0) return { status: 400, body: { success: false, message: '隐患 ID 非法', _source: 'pg' } };
      if (action !== 'pass' && action !== 'reject') return { status: 400, body: { success: false, message: '验收动作非法', _source: 'pg' } };
      if (action === 'reject' && !comment) return { status: 400, body: { success: false, message: '打回必须填写原因', _source: 'pg' } };
      const payload = { decision: action === 'pass' ? 'approved' : 'rejected', comment: comment || 'H5验收通过' };
      const r = await sess.apiFetch('/hazard/' + id + '/review', { method: 'POST', body: payload });
      return { status: 200, body: { success: true, ok: true, data: (r && r.data) || r, _source: 'pg' } };
    }
    return { status: 404, body: { success: false, message: '未支持的隐患接口: ' + purePath, _source: 'pg' } };
  } catch (e) {
    return hzPgLegacyResult(e);
  }
}

async function hsePgMobileApi(path, body, method) {
  const verb = String(method || (body ? 'POST' : 'GET')).toUpperCase();
  const purePath = String(path || '').split('?')[0];
  const query = parseQueryOf(path);

  if (purePath.indexOf('/api/mobile/hazard/') === 0) {
    return hsePgHazardApi(path, body, verb);
  }

  if (purePath === '/api/mobile/auth/login' || purePath === '/hse-api/auth/login') {
    const r = await hsePgLogin((body && (body.username || body.phone)) || '', (body && body.password) || '');
    if (r.ok) {
      const s = getHsePgSession();
      return { status: 200, body: { success: true, token: s.getAccessToken(), expiresIn: 7200, user: r.user, _source: 'pg' } };
    }
    return { status: r.status || 0, body: { success: false, message: r.message || '登录失败', _source: 'pg' }, timeout: !r.status };
  }
  if (purePath === '/api/mobile/logout' || purePath === '/api/auth/logout') {
    await hsePgLogout();
    return { status: 200, body: { success: true, _source: 'pg' } };
  }
  if (purePath === '/api/mobile/patrol/submit') {
    return hsePgPatrolWrite(body);
  }
  if (purePath === '/api/mobile/v1/patrol/records' && verb === 'POST') {
    return hsePgPatrolWrite(body);
  }
  if (purePath === '/api/mobile/v1/activities' && verb === 'POST') {
    const sess = getHsePgSession();
    try {
      const r = await sess.submitTrainingActivity(body || {});
      return { status: 200, body: Object.assign({ success: true, data: (r && r.data) || r }, (r && r.data) || {}, { _source: 'pg' }) };
    } catch (e) {
      return { status: (e && e.status) || 0, body: { success: false, message: (e && e.message) || '提交失败', code: e && (e.errorCode || e.code), _source: 'pg' } };
    }
  }
  if ((purePath === '/api/mobile/patrol/records' || purePath === '/api/mobile/v1/patrol/records') && verb === 'GET') {
    // HSE-R08 WP-D：详情请求 ?id= 不得被列表映射吞掉 —— 明确分流到 PG 单条详情端点
    if (query.id !== undefined && query.id !== null && String(query.id).trim() !== '') {
      return hsePgPatrolDetail(query.id);
    }
    return hsePgReadWithOptionalLegacyFallback('patrol', query, path);
  }
  // 其它 PG 详情接口（三违 / 隐患）：未迁移到 H5 详情页，明确返回未映射状态，不静默落回旧 Worker
  if ((purePath === '/api/mobile/v1/three-violations' || purePath === '/api/mobile/v1/hazard') && verb === 'GET') {
    return {
      status: 501,
      body: { success: false, code: 'PG_READ_ENDPOINT_NOT_MIGRATED', message: '统一底座 PG 模式下该读取接口尚未接入 H5：' + purePath, dataSource: 'not_migrated', _source: 'not_migrated', _dataSource: 'not_migrated' },
    };
  }
  if ((purePath === '/api/mobile/training/list' || purePath === '/api/mobile/v1/training/activities') && verb === 'GET') {
    return hsePgReadWithOptionalLegacyFallback('training', query, path);
  }
  if (purePath === '/api/mobile/summary' || purePath === '/api/mobile/v1/summary') {
    return hsePgReadWithOptionalLegacyFallback('summary', query, path);
  }
  if (purePath === '/api/mobile/me' || purePath === '/api/mobile/v1/me') {
    return hsePgReadWithOptionalLegacyFallback('me', query, path);
  }

  // PG 模式下未映射的写路径一律阻断，绝不落入旧 Worker / 飞书写通道
  if (verb !== 'GET') {
    return {
      status: 501,
      body: { success: false, code: 'PG_UNMAPPED_WRITE_BLOCKED', message: '统一底座模式下该写路径未接入，已阻止写入旧通道：' + purePath },
    };
  }
// HSE-R08 WP-C/WP-D：PG 模式下未映射的 GET 接口不得静默落回旧 Worker（旧 Worker 401 会被
  // legacyMobileApi 当作旧会话失效 → clearSession + redirectToLogin，导致 PG 登录后首屏被错误踢回登录页）。
  // 这里 fail-closed 返回明确的「未迁移」状态，不请求旧通道、不清理 PG 会话、不跳登录页。
  return {
    status: 501,
    body: {
      success: false,
      code: 'PG_READ_ENDPOINT_NOT_MIGRATED',
      message: '统一底座 PG 模式下该读取接口尚未迁移，暂不支持：' + purePath,
      dataSource: 'not_migrated',
      _source: 'not_migrated',
      _dataSource: 'not_migrated',
    },
  };
}

async function hsePgMobileUpload(file, clientRequestId) {
  const sess = getHsePgSession();
  try {
    const r = await sess.uploadAttachment(file, (file && file.name) || (file && file.type === 'image/png' ? 'photo.png' : 'photo.jpg'), 'scene');
    const d = (r && r.data) || r || {};
    const id = String(d.attachmentId || d.id || '');
    if (!id) return { status: 502, body: { success: false, message: '上传响应缺少 attachmentId', _source: 'pg' } };
    return {
      status: 200,
      body: { success: true, file_token: 'v1:' + id, attachment_id: id, _source: 'pg' },
    };
  } catch (e) {
    return {
      status: (e && e.status) || 0,
      timeout: !!(e && e.isTimeout),
      body: { success: false, code: e && (e.errorCode || e.code), message: (e && e.message) || '附件上传失败', _source: 'pg' },
    };
  }
}

// 供非模块 <script> 环境与 Node vm 测试直接访问
if (typeof window !== 'undefined') {
  window.hsePgMode = isHsePgMode;
  window.hsePgLogin = hsePgLogin;
  window.hsePgLogout = hsePgLogout;
  window.hsePgMobileApi = hsePgMobileApi;
  window.hsePgMobileUpload = hsePgMobileUpload;
  window.hsePgGetSession = getHsePgSession;
}
