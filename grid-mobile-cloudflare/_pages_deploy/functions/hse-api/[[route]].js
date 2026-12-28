// HSE-R05 WP-D：Pages Functions · /hse-api/* 同源反代
// 两种模式（互斥，绝不串联成「直连失败后回退飞书」）：
//   1. 直连统一底座后端（与 Worker isHseProxyEnabled 默认关闭语义对齐）：
//      仅当 env.HSE_PROXY_ENABLED trim+lowercase 后 === 'true'、HSE_PROXY_VIA_WORKER trim+lowercase !== 'true'
//      且 env.HSE_API_BASE_URL 为合法 http(s):// URL（无 username/password）时开启。
//      - 白名单映射到 Express 真实路由（认证走 H5 专用 /api/h5/auth/login|refresh|logout，签发 clientChannel='h5'；
//        业务走 /api/mobile/v1/*）
//      - 透传 Bearer Authorization、原始 Content-Type（含 multipart boundary）、Idempotency-Key 与原始请求字节
//      - 非白名单路径 404、白名单路径非授权方法 405，绝不发往后端
//      - 上游网络不可达/超时返回受控 502/504（X-Data-Source: hse-api），绝不回退飞书、绝不伪造 200
//   2. 未显式开启直连（默认，含只配置 HSE_API_BASE_URL 而未设 HSE_PROXY_ENABLED='true'）：保持原 proxyToWorker 行为，
//      由 Worker 的 /hse-api 白名单/回退策略裁决（与 HSE-R04-P06 WP-E WE-15 兼容）。

import { proxyToWorker } from '../_workerProxy.js';

const PASS_BACK_HEADERS = [
  'access-control-allow-origin',
  'access-control-allow-methods',
  'access-control-allow-headers',
  'access-control-expose-headers',
  'access-control-max-age',
  'vary',
  'content-disposition',
  'etag',
];

// publicAuth=true：登录/刷新/登出自身不要求 Bearer 访问令牌（后端自行校验 refreshToken / 幂等登出）
const WHITELIST = [
  { pattern: /^\/auth\/login$/, methods: ['POST'], target: () => '/api/h5/auth/login', publicAuth: true },
  { pattern: /^\/auth\/refresh$/, methods: ['POST'], target: () => '/api/h5/auth/refresh', publicAuth: true },
  { pattern: /^\/auth\/logout$/, methods: ['POST'], target: () => '/api/h5/auth/logout', publicAuth: true },
  { pattern: /^\/patrol\/records$/, methods: ['GET', 'POST'], target: () => '/api/mobile/v1/patrol/records' },
  {
    pattern: /^\/patrol\/records\/(\d+)$/,
    methods: ['PUT'],
    target: (m) => `/api/mobile/v1/patrol/records/${m[1]}`,
  },
  { pattern: /^\/training\/activities$/, methods: ['GET'], target: () => '/api/mobile/v1/training/activities' },
  { pattern: /^\/training\/activities$/, methods: ['POST'], target: () => '/api/mobile/v1/activities' },
  { pattern: /^\/activities$/, methods: ['POST'], target: () => '/api/mobile/v1/activities' },
  { pattern: /^\/summary$/, methods: ['GET'], target: () => '/api/mobile/v1/summary' },
  { pattern: /^\/me$/, methods: ['GET'], target: () => '/api/mobile/v1/me' },
  { pattern: /^\/attachments$/, methods: ['POST'], target: () => '/api/mobile/v1/attachments' },
  {
    pattern: /^\/attachments\/(\d+)\/url$/,
    methods: ['GET'],
    target: (m) => `/api/mobile/v1/attachments/${m[1]}/url`,
  },
  {
    pattern: /^\/attachments\/(\d+)\/content$/,
    methods: ['GET'],
    target: (m) => `/api/mobile/v1/attachments/${m[1]}/content`,
  },
];

function jsonResponse(status, payload) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Data-Source': 'hse-api',
    },
  });
}

function extractSubPath(requestUrl, params) {
  const u = new URL(requestUrl);
  const path = u.pathname || '/';
  const marker = '/hse-api';
  const idx = path.indexOf(marker);
  let sub = null;
  if (idx !== -1) {
    const after = path.slice(idx + marker.length);
    if (after === '' || after.startsWith('/')) sub = after;
  }
  if (sub === null && params && params.route) {
    const r = Array.isArray(params.route) ? params.route.join('/') : String(params.route);
    sub = '/' + r;
  }
  sub = sub || '/';
  try {
    sub = decodeURIComponent(sub);
  } catch (_) {
    // 非法编码路径交给白名单匹配失败返回 404
  }
  if (sub.length > 1) sub = sub.replace(/\/+$/, '');
  return { subPath: sub || '/', search: u.search || '' };
}

function buildTimeoutSignal(ms) {
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
    return AbortSignal.timeout(ms);
  }
  return undefined;
}

function isDirectMode(env) {
  const e = env || {};
  const flag = String(e.HSE_PROXY_ENABLED == null ? '' : e.HSE_PROXY_ENABLED).trim().toLowerCase();
  if (flag !== 'true') return false;
  const viaWorker = String(e.HSE_PROXY_VIA_WORKER == null ? '' : e.HSE_PROXY_VIA_WORKER).trim().toLowerCase();
  if (viaWorker === 'true') return false;
  const base = String(e.HSE_API_BASE_URL || '').trim();
  if (!/^https?:\/\/[^\s/]+/i.test(base)) return false;
  try {
    const u = new URL(base);
    return (u.protocol === 'http:' || u.protocol === 'https:') && Boolean(u.hostname) && !u.username && !u.password;
  } catch (_) {
    return false;
  }
}

async function directProxyToHseBackend(context, env) {
  const { request } = context;
  const { subPath, search } = extractSubPath(request.url, context.params);
  const method = String(request.method || 'GET').toUpperCase();

  if (subPath.includes('..') || subPath.startsWith('//')) {
    return jsonResponse(404, { ok: false, success: false, errorCode: 'NOT_FOUND', message: '接口不存在（非白名单路径）' });
  }

  const matchedByPath = [];
  for (const entry of WHITELIST) {
    const m = subPath.match(entry.pattern);
    if (m) matchedByPath.push({ entry, match: m });
  }
  if (!matchedByPath.length) {
    return jsonResponse(404, {
      ok: false,
      success: false,
      code: 404,
      errorCode: 'HSE_PROXY_ROUTE_NOT_WHITELISTED',
      message: '接口未在 /hse-api 代理白名单内',
    });
  }

  const allowedEntry = matchedByPath.find((x) => x.entry.methods.includes(method));
  if (!allowedEntry) {
    return jsonResponse(405, {
      ok: false,
      success: false,
      code: 405,
      errorCode: 'HSE_PROXY_METHOD_NOT_ALLOWED',
      message: '该接口方法不被 /hse-api 代理允许',
    });
  }

  const entry = allowedEntry.entry;
  const headers = new Headers();
  const auth = request.headers.get('authorization');
  if (auth && auth.trim()) headers.set('Authorization', auth);

  if (!entry.publicAuth && !auth) {
    return jsonResponse(401, {
      ok: false,
      success: false,
      code: 401,
      errorCode: 'UNAUTHORIZED',
      message: '缺少 Bearer 认证令牌',
    });
  }

  const contentType = request.headers.get('content-type');
  if (contentType) headers.set('Content-Type', contentType);
  const idem = request.headers.get('idempotency-key');
  if (idem) headers.set('Idempotency-Key', idem);
  headers.set('Accept', 'application/json');

  // 仅透传后端 refresh_token Cookie（支持 cookie 刷新），不盲目转发其它 Cookie
  const cookieHeader = request.headers.get('cookie') || '';
  const refreshCookie = cookieHeader
    .split(';')
    .map((s) => s.trim())
    .find((s) => s.startsWith('refresh_token='));
  if (refreshCookie) headers.set('Cookie', refreshCookie);

  const bodyBytes = ['GET', 'HEAD'].includes(method) ? undefined : await request.arrayBuffer();
  const base = String(env.HSE_API_BASE_URL).replace(/\/+$/, '');
  const targetUrl = base + entry.target(allowedEntry.match) + search;
  const timeoutMs = Math.min(120000, Math.max(500, Number(env.HSE_PROXY_TIMEOUT_MS) || 25000));
  const signal = buildTimeoutSignal(timeoutMs);

  let upstreamRes;
  try {
    upstreamRes = await fetch(targetUrl, {
      method,
      headers,
      body: bodyBytes && bodyBytes.byteLength > 0 ? bodyBytes : undefined,
      redirect: 'manual',
      cache: 'no-store',
      ...(signal ? { signal } : {}),
    });
  } catch (e) {
    const isTimeout =
      (e && (e.name === 'TimeoutError' || e.name === 'AbortError')) ||
      /timeout|aborted/i.test(String((e && e.message) || ''));
    const status = isTimeout ? 504 : 502;
    return jsonResponse(status, {
      ok: false,
      success: false,
      code: status,
      errorCode: isTimeout ? 'UPSTREAM_TIMEOUT' : 'UPSTREAM_UNREACHABLE',
      message: isTimeout ? '统一底座后端响应超时，未写入旧通道' : '统一底座后端暂不可达，未写入旧通道',
    });
  }

  const resHeaders = new Headers();
  const upCt = upstreamRes.headers.get('content-type');
  if (upCt) resHeaders.set('Content-Type', upCt);
  for (const h of PASS_BACK_HEADERS) {
    const v = upstreamRes.headers.get(h);
    if (v) resHeaders.set(h, v);
  }
  if (typeof upstreamRes.headers.getSetCookie === 'function') {
    for (const c of upstreamRes.headers.getSetCookie()) resHeaders.append('Set-Cookie', c);
  } else {
    const sc = upstreamRes.headers.get('set-cookie');
    if (sc) resHeaders.set('Set-Cookie', sc);
  }
  resHeaders.set('Cache-Control', 'no-store');
  resHeaders.set('X-Data-Source', 'hse-api');

  return new Response(upstreamRes.body, { status: upstreamRes.status, headers: resHeaders });
}

export const onRequest = async (context) => {
  const env = (context && context.env) || {};
  if (isDirectMode(env)) {
    return directProxyToHseBackend(context, env);
  }
  return proxyToWorker(context);
};
