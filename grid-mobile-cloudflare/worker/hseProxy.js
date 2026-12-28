// ============================================================================
// hseProxy.js —— HSE-R05 WP-A Worker /hse-api/* → 后端统一底座代理（本地代码，未部署）
// ----------------------------------------------------------------------------
// 安全铁律：
//   1. 默认关闭：仅当 env.HSE_PROXY_ENABLED === 'true' 且 env.HSE_API_BASE_URL 为合法 http(s) 基址时启用。
//   2. 严格 method + path 白名单（精确匹配/严格锚定参数模式，拒绝 % 编码、反斜杠、双斜杠与点段），
//      非白名单路径本地 404，已知路径非白名单方法本地 405，绝不打上游、绝不回退飞书。
//      上游路径由服务端固定常量/受控参数生成，映射规则：
//        - auth 特例：POST /hse-api/auth/{login,refresh,logout} → <BASE>/api/h5/auth/{login,refresh,logout}
//        - 业务路由：/hse-api/<rest> → <BASE>/api/mobile/v1/<rest>（例外见 ROUTE_DEFS，如 /training/activities POST → /activities）
//   3. auth login/refresh/logout 为公开透传（无 Authorization 也可转发；logout 有 Authorization 则透传）；
//      业务路由本地要求非空 Bearer 头（真伪完全由后端 authMiddleware 裁决；Worker 自签 h5_session_token
//      不被 Worker 当作后端身份，直接交后端返回 401，绝不因 401 回退飞书）。
//   4. 请求头白名单透传：仅 Authorization、Accept、Content-Type（仅有 body 字节时）、Idempotency-Key；
//      绝不转发 Cookie / Host / Content-Length / X-User-Id / X-Employee-Id / X-Forwarded-* 等客户端伪造头。
//      multipart/form-data 等请求体按原始字节 arrayBuffer 透传，不重新序列化、不手设 content-length。
//   5. 回退铁律：
//      - 后端任何 HTTP 响应（含 400/401/403/404/409/423/500）一律原样透传，绝不回退飞书；
//      - 写请求（非 GET/HEAD）即使网络失败/超时/502/503/504 也绝不回退飞书，只返回 502/503/504 JSON
//        并标 `X-Data-Source: postgres-error`，防止双写/假成功；
//      - 仅 GET 只读请求在网络错误/超时/502/503/504 且回退开关未关闭时走飞书只读回退，
//        标 `X-Data-Source: feishu-fallback` 与 body `source: 'feishu_fallback'`。
//   6. redirect: 'manual'、cache: 'no-store'、AbortController 超时默认 5000ms（HSE_PROXY_TIMEOUT_MS 可配），
//      所有响应 `Cache-Control: no-store`；上游带 `X-HSE-Backend-Release` 则透传。
// 运行时：纯 Web API（fetch / Request / Response / Headers / AbortController），零 Node 依赖。
// ============================================================================

export const HSE_PROXY_PREFIX = '/hse-api';
export const DEFAULT_PROXY_TIMEOUT_MS = 5000;

// 上游可触发故障判定的 HTTP 状态码（非 GET 也绝不回退飞书，仅按 postgres-error 返回）
const UPSTREAM_UNAVAILABLE_STATUSES = new Set([502, 503, 504]);

const SAFE_ATTACHMENT_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const NUMERIC_ID_RE = /^[0-9]+$/;

function buildRoute(method, upstreamPath, opts = {}) {
  return Object.freeze({
    kind: opts.kind || 'business',
    key: opts.key || upstreamPath,
    method,
    upstreamPath,
    publicAuth: opts.publicAuth === true,
    queryParams: Object.freeze(opts.queryParams ? opts.queryParams.slice() : []),
  });
}

// 静态精确路径 → 允许的方法及上游路由定义
const STATIC_ROUTES = Object.freeze({
  '/hse-api/auth/login': Object.freeze({
    POST: buildRoute('POST', '/api/h5/auth/login', { kind: 'auth', key: 'auth/login', publicAuth: true }),
  }),
  '/hse-api/auth/refresh': Object.freeze({
    POST: buildRoute('POST', '/api/h5/auth/refresh', { kind: 'auth', key: 'auth/refresh', publicAuth: true }),
  }),
  '/hse-api/auth/logout': Object.freeze({
    POST: buildRoute('POST', '/api/h5/auth/logout', { kind: 'auth', key: 'auth/logout', publicAuth: true }),
  }),
  '/hse-api/patrol/records': Object.freeze({
    GET: buildRoute('GET', '/api/mobile/v1/patrol/records', {
      key: 'patrol/records',
      queryParams: ['page', 'pageSize', 'from', 'to', 'townshipCode'],
    }),
    POST: buildRoute('POST', '/api/mobile/v1/patrol/records', { key: 'patrol/records' }),
  }),
  '/hse-api/training/activities': Object.freeze({
    GET: buildRoute('GET', '/api/mobile/v1/training/activities', {
      key: 'training/activities',
      queryParams: ['page', 'pageSize', 'kind', 'from', 'to'],
    }),
    // 后端已挂载的批次提交入口为 POST /api/mobile/v1/activities（写门禁仍由后端 RBAC 裁决）
    POST: buildRoute('POST', '/api/mobile/v1/activities', { key: 'activities:submit' }),
  }),
  '/hse-api/activities': Object.freeze({
    POST: buildRoute('POST', '/api/mobile/v1/activities', { key: 'activities:submit' }),
  }),
  '/hse-api/attachments': Object.freeze({
    POST: buildRoute('POST', '/api/mobile/v1/attachments', { key: 'attachments:upload' }),
  }),
  '/hse-api/me': Object.freeze({
    GET: buildRoute('GET', '/api/mobile/v1/me', { key: 'me', queryParams: [] }),
  }),
  '/hse-api/summary': Object.freeze({
    GET: buildRoute('GET', '/api/mobile/v1/summary', { key: 'summary', queryParams: [] }),
  }),
});

// 兼容 P06 导出（GET 只读映射表），新增完整白名单见 WORKER_PROXY_ALLOWED_ROUTES
export const HSE_PROXY_ROUTES = Object.freeze({
  '/hse-api/patrol/records': STATIC_ROUTES['/hse-api/patrol/records'].GET,
  '/hse-api/training/activities': STATIC_ROUTES['/hse-api/training/activities'].GET,
});

export const WORKER_PROXY_ALLOWED_ROUTES = Object.freeze([
  'POST /hse-api/auth/login -> /api/h5/auth/login',
  'POST /hse-api/auth/refresh -> /api/h5/auth/refresh',
  'POST /hse-api/auth/logout -> /api/h5/auth/logout',
  'GET /hse-api/patrol/records -> /api/mobile/v1/patrol/records',
  'POST /hse-api/patrol/records -> /api/mobile/v1/patrol/records',
  'PUT /hse-api/patrol/records/:id(digits) -> /api/mobile/v1/patrol/records/:id',
  'GET /hse-api/training/activities -> /api/mobile/v1/training/activities',
  'POST /hse-api/training/activities -> /api/mobile/v1/activities',
  'POST /hse-api/activities -> /api/mobile/v1/activities',
  'POST /hse-api/attachments -> /api/mobile/v1/attachments',
  'GET /hse-api/attachments/:id/url -> /api/mobile/v1/attachments/:id/url',
  'GET /hse-api/me -> /api/mobile/v1/me',
  'GET /hse-api/summary -> /api/mobile/v1/summary',
  'GET /hse-api/attachments/:id/content -> /api/mobile/v1/attachments/:id/content',
]);

export function isHseProxyPath(pathname) {
  return pathname === HSE_PROXY_PREFIX || pathname.startsWith(HSE_PROXY_PREFIX + '/');
}

export function isHseProxyEnabled(env) {
  if (!env) return false;
  const flag = String(env.HSE_PROXY_ENABLED == null ? '' : env.HSE_PROXY_ENABLED).trim().toLowerCase();
  if (flag !== 'true') return false;
  const base = String(env.HSE_API_BASE_URL || '').trim();
  if (!/^https?:\/\/[^\s/]+/i.test(base)) return false;
  try {
    const u = new URL(base);
    return (u.protocol === 'http:' || u.protocol === 'https:') && Boolean(u.hostname) && !u.username && !u.password;
  } catch {
    return false;
  }
}

function isFallbackEnabled(env) {
  const raw = String(env && env.HSE_PROXY_FALLBACK_TO_FEISHU != null ? env.HSE_PROXY_FALLBACK_TO_FEISHU : '').trim().toLowerCase();
  // 保持 P06 只读回退语义：默认开启，显式 false/0/off 关闭（写请求永不回退）
  return !(raw === 'false' || raw === '0' || raw === 'off');
}

function resolveTimeoutMs(env) {
  const n = Number(env && env.HSE_PROXY_TIMEOUT_MS);
  if (!Number.isFinite(n) || n <= 0) return DEFAULT_PROXY_TIMEOUT_MS;
  return Math.min(Math.max(Math.floor(n), 50), 30000);
}

function resolveCorsOrigin(request, env) {
  const origin = request.headers.get('Origin') || '';
  if (!origin) return null;
  const allow = String(env && env.CF_ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return allow.includes(origin) ? origin : null;
}

function buildBaseHeaders(request, env) {
  const headers = {
    'Cache-Control': 'no-store',
    'Access-Control-Expose-Headers': 'X-Data-Source, X-Fallback-Reason, X-HSE-Backend-Release',
  };
  const origin = resolveCorsOrigin(request, env);
  if (origin) {
    headers['Access-Control-Allow-Origin'] = origin;
    headers['Access-Control-Allow-Methods'] = 'GET, POST, PUT, OPTIONS';
    headers['Access-Control-Allow-Headers'] = 'Authorization, Content-Type, Idempotency-Key, Accept';
    headers['Access-Control-Max-Age'] = '600';
    headers.Vary = 'Origin';
  }
  return headers;
}

function jsonResponse(obj, status, baseHeaders, extraHeaders = {}) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: {
      ...baseHeaders,
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...extraHeaders,
    },
  });
}

// 规范化路径：去尾部斜杠后精确比对；拒绝编码字符、反斜杠、双斜杠与点段
function normalizeAndValidatePath(rawPath) {
  if (!rawPath || typeof rawPath !== 'string') return null;
  if (rawPath.includes('%') || rawPath.includes('\\') || rawPath.includes('//')) return null;
  const p = rawPath.length > 1 ? rawPath.replace(/\/+$/, '') : rawPath;
  const segs = p.split('/');
  for (const seg of segs) {
    if (seg === '.' || seg === '..') return null;
  }
  return p;
}

// 返回 { route } 或 { allowedMethods }（用于 405 区分）或 null（404）
function resolveProxyRoute(method, rawPathname) {
  const p = normalizeAndValidatePath(rawPathname);
  if (!p || !p.startsWith(HSE_PROXY_PREFIX + '/')) return null;

  if (Object.prototype.hasOwnProperty.call(STATIC_ROUTES, p)) {
    const table = STATIC_ROUTES[p];
    const route = table[method];
    if (route) return { route };
    return { allowedMethods: Object.keys(table) };
  }

  const patrolMatch = /^\/hse-api\/patrol\/records\/([^/]+)$/.exec(p);
  if (patrolMatch) {
    if (!NUMERIC_ID_RE.test(patrolMatch[1])) return null;
    if (method !== 'PUT') return { allowedMethods: ['PUT'] };
    return {
      route: buildRoute('PUT', '/api/mobile/v1/patrol/records/' + patrolMatch[1], { key: 'patrol/records' }),
    };
  }

  const attachmentUrlMatch = /^\/hse-api\/attachments\/([^/]+)\/url$/.exec(p);
  if (attachmentUrlMatch) {
    if (!SAFE_ATTACHMENT_ID_RE.test(attachmentUrlMatch[1])) return null;
    if (method !== 'GET') return { allowedMethods: ['GET'] };
    return {
      route: buildRoute('GET', '/api/mobile/v1/attachments/' + attachmentUrlMatch[1] + '/url', {
        key: 'attachments/url',
        queryParams: [],
      }),
    };
  }

  const attachmentContentMatch = /^\/hse-api\/attachments\/([^/]+)\/content$/.exec(p);
  if (attachmentContentMatch) {
    if (!SAFE_ATTACHMENT_ID_RE.test(attachmentContentMatch[1])) return null;
    if (method !== 'GET') return { allowedMethods: ['GET'] };
    return {
      route: buildRoute('GET', '/api/mobile/v1/attachments/' + attachmentContentMatch[1] + '/content', {
        key: 'attachments/content',
        queryParams: [],
      }),
    };
  }

  return null;
}

function buildUpstreamUrl(env, route, searchParams) {
  const base = String(env.HSE_API_BASE_URL || '').trim().replace(/\/+$/, '');
  const target = new URL(base + route.upstreamPath);
  const baseUrl = new URL(base);
  // 防御性断言：目标必须同源且落在 /api/ 下，杜绝任何 open-proxy / 路径逃逸
  if (target.origin !== baseUrl.origin || !target.pathname.startsWith('/api/')) {
    throw new Error('HSE_PROXY_INVALID_UPSTREAM_TARGET');
  }
  for (const key of route.queryParams) {
    if (searchParams.has(key)) {
      target.searchParams.set(key, searchParams.get(key));
    }
  }
  return target;
}

function buildUpstreamHeaders(request, hasBody) {
  const headers = new Headers();
  const auth = request.headers.get('Authorization');
  if (auth && auth.trim()) headers.set('Authorization', auth.trim());

  const accept = request.headers.get('Accept');
  headers.set('Accept', accept && accept.trim() ? accept : 'application/json');

  if (hasBody) {
    const ct = request.headers.get('Content-Type');
    if (ct && ct.trim()) headers.set('Content-Type', ct);
  }

  const idem = request.headers.get('Idempotency-Key');
  if (idem && idem.trim()) headers.set('Idempotency-Key', idem.trim());

  return headers;
}

async function runFallback(fbHandlers, route, request, env, ctx, baseHeaders, info) {
  const fbHandler = fbHandlers && fbHandlers[route.key];
  if (typeof fbHandler !== 'function') {
    return jsonResponse({
      ok: false,
      source: 'feishu_fallback',
      errorCode: 'FALLBACK_HANDLER_NOT_CONFIGURED',
      message: '未配置该资源的飞书只读回退处理器',
      proxyFallback: info,
    }, 503, baseHeaders, { 'X-Data-Source': 'feishu-fallback', 'X-Fallback-Reason': info.reason });
  }

  let fbStatus = 502;
  let fbText = '';
  try {
    const fbRes = await fbHandler(request, env, ctx, { routeKey: route.key, ...info });
    if (fbRes && typeof fbRes.text === 'function' && typeof fbRes.status === 'number') {
      fbStatus = fbRes.status;
      fbText = await fbRes.text();
    } else if (fbRes && typeof fbRes === 'object') {
      fbStatus = 200;
      fbText = JSON.stringify(fbRes);
    } else {
      fbText = String(fbRes == null ? '' : fbRes);
    }
  } catch {
    return jsonResponse({
      ok: false,
      source: 'feishu_fallback',
      errorCode: 'FEISHU_FALLBACK_ERROR',
      message: '飞书只读回退读取异常',
      proxyFallback: info,
    }, 502, baseHeaders, { 'X-Data-Source': 'feishu-fallback', 'X-Fallback-Reason': info.reason });
  }

  let parsed = null;
  try { parsed = fbText ? JSON.parse(fbText) : null; } catch { parsed = null; }

  const out = (parsed && typeof parsed === 'object' && !Array.isArray(parsed))
    ? { ...parsed, source: 'feishu_fallback', proxyFallback: info }
    : { ok: fbStatus >= 200 && fbStatus < 300, source: 'feishu_fallback', data: parsed !== null ? parsed : fbText, proxyFallback: info };

  return jsonResponse(out, fbStatus, baseHeaders, {
    'X-Data-Source': 'feishu-fallback',
    'X-Fallback-Reason': info.reason,
  });
}

/**
 * 处理 /hse-api/* 请求。
 * @param {Request} request
 * @param {object} env
 * @param {object} ctx
 * @param {{ fetchImpl?: Function, fallbackHandlers?: object, defaultFallbackHandlers?: object }} [deps]
 */
export async function handleHseProxy(request, env, ctx, deps = {}) {
  const baseHeaders = buildBaseHeaders(request, env);
  const method = String(request.method || 'GET').toUpperCase();

  if (method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: baseHeaders });
  }

  const url = new URL(request.url);

  // 1. 严格 method + path 白名单：未登记路径 404、已知路径未开放方法 405，绝不打上游、绝不回退
  const matched = resolveProxyRoute(method, url.pathname);
  if (!matched) {
    return jsonResponse({
      ok: false,
      code: 404,
      errorCode: 'ROUTE_NOT_WHITELISTED',
      message: '该路径未纳入 /hse-api 代理白名单',
    }, 404, baseHeaders, { 'X-Data-Source': 'worker-proxy' });
  }
  if (!matched.route) {
    const allowed = (matched.allowedMethods || []).concat('OPTIONS').join(', ');
    return jsonResponse({
      ok: false,
      code: 405,
      errorCode: 'METHOD_NOT_ALLOWED',
      message: '该路径不支持此请求方法',
    }, 405, baseHeaders, { Allow: allowed, 'X-Data-Source': 'worker-proxy' });
  }

  const route = matched.route;

  // 2. 业务路由要求客户端带 Bearer 头（真伪交后端裁决）；auth login/refresh/logout 公开透传
  const rawAuth = (request.headers.get('Authorization') || '').trim();
  const authMatch = /^Bearer\s+(\S+)$/i.exec(rawAuth);
  if (!route.publicAuth && !authMatch) {
    return jsonResponse({
      ok: false,
      code: 401,
      errorCode: 'BEARER_TOKEN_REQUIRED',
      message: '缺少有效的 Authorization: Bearer 令牌',
    }, 401, baseHeaders, { 'WWW-Authenticate': 'Bearer', 'X-Data-Source': 'worker-proxy' });
  }

  // 3. 读取原始 body 字节并构造上游请求（不转发伪造内部头、不手设 Content-Length）
  let bodyBytes = null;
  if (method !== 'GET' && method !== 'HEAD') {
    bodyBytes = await request.arrayBuffer();
  }
  const hasBody = Boolean(bodyBytes && bodyBytes.byteLength > 0);
  const targetUrl = buildUpstreamUrl(env, route, url.searchParams);
  const timeoutMs = resolveTimeoutMs(env);
  const fetchImpl = typeof deps.fetchImpl === 'function' ? deps.fetchImpl : fetch;

  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    try { controller.abort(); } catch { /* ignore */ }
  }, timeoutMs);

  let upstreamStatus = 0;
  let upstreamBody = null;
  let upstreamContentType = 'application/json; charset=utf-8';
  let upstreamRelease = null;
  let upstreamWwwAuthenticate = null;
  let networkError = false;

  try {
    const init = {
      method,
      headers: buildUpstreamHeaders(request, hasBody),
      redirect: 'manual',
      cache: 'no-store',
      signal: controller.signal,
    };
    if (hasBody) init.body = bodyBytes;
    const res = await fetchImpl(targetUrl.toString(), init);
    upstreamStatus = res.status;
    const ct = res.headers.get('content-type');
    if (ct) upstreamContentType = ct;
    upstreamRelease = res.headers.get('x-hse-backend-release');
    upstreamWwwAuthenticate = res.headers.get('www-authenticate');
    upstreamBody = await res.arrayBuffer();
  } catch {
    networkError = true;
  } finally {
    clearTimeout(timer); // 无论成功、超时还是网络异常均清理 timer
  }

  // 4. 非故障 HTTP 响应（含 400/401/403/404/409/500）：原样透传，绝不回退飞书
  let fallbackReason = null;
  let upstreamHttpStatus = null;
  if (networkError) {
    fallbackReason = timedOut ? 'UPSTREAM_TIMEOUT' : 'UPSTREAM_UNREACHABLE';
  } else {
    upstreamHttpStatus = upstreamStatus;
    if (UPSTREAM_UNAVAILABLE_STATUSES.has(upstreamStatus)) {
      fallbackReason = 'UPSTREAM_HTTP_' + upstreamStatus;
    }
  }

  if (!fallbackReason) {
    const passHeaders = {
      ...baseHeaders,
      'Content-Type': upstreamContentType,
      'Cache-Control': 'no-store',
      'X-Data-Source': 'hse-api',
    };
    if (upstreamRelease) passHeaders['X-HSE-Backend-Release'] = upstreamRelease;
    if (upstreamWwwAuthenticate) passHeaders['WWW-Authenticate'] = upstreamWwwAuthenticate;
    return new Response(upstreamBody, {
      status: upstreamStatus,
      headers: passHeaders,
    });
  }

  const unavailableStatus = upstreamHttpStatus || (fallbackReason === 'UPSTREAM_TIMEOUT' ? 504 : 502);
  const proxyInfo = {
    reason: fallbackReason,
    upstreamStatus: upstreamHttpStatus,
    timeoutMs,
  };

  // 5. 写请求安全铁律：绝不回退飞书（防双写/假成功），仅返回 502/503/504 + postgres-error
  if (method !== 'GET' && method !== 'HEAD') {
    return jsonResponse({
      ok: false,
      code: unavailableStatus,
      errorCode: fallbackReason,
      message: '统一底座写请求未完成确认（为防止双写不回退飞书），请查询确认后重试',
      source: 'postgres-error',
      writeFallbackBlocked: true,
      proxyError: proxyInfo,
    }, unavailableStatus, baseHeaders, {
      'X-Data-Source': 'postgres-error',
    });
  }

  // 6. GET 只读请求：仅在回退开关开启时走飞书只读回退；关闭则返回 postgres-error 不可用 JSON
  if (!isFallbackEnabled(env)) {
    return jsonResponse({
      ok: false,
      code: unavailableStatus,
      errorCode: fallbackReason,
      message: '统一底座暂时不可用，且飞书只读回退已关闭（HSE_PROXY_FALLBACK_TO_FEISHU=false）',
      source: 'postgres-error',
      proxyFallback: { ...proxyInfo, fallbackEnabled: false },
    }, unavailableStatus, baseHeaders, {
      'X-Data-Source': 'postgres-error',
    });
  }

  const fbHandlers = Object.assign(
    {},
    deps.defaultFallbackHandlers || null,
    (env && env.HSE_PROXY_FALLBACK_HANDLERS && typeof env.HSE_PROXY_FALLBACK_HANDLERS === 'object') ? env.HSE_PROXY_FALLBACK_HANDLERS : null,
    deps.fallbackHandlers || null,
  );
  return runFallback(fbHandlers, route, request, env, ctx, baseHeaders, proxyInfo);
}

export default { handleHseProxy, isHseProxyEnabled, isHseProxyPath, HSE_PROXY_ROUTES, WORKER_PROXY_ALLOWED_ROUTES };
