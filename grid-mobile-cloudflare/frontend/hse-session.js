/**
 * HSE-R05 WP-D：H5 统一底座（PG / Express /api/mobile/v1）会话与业务请求客户端。
 *
 * 边界与铁律：
 * - 只读写 hse_backend_access_token / hse_backend_refresh_token，绝不读写或携带旧 h5_session_token 到 /hse-api；
 * - baseUrl 默认 '/hse-api'（由 Pages Function 同源代理直连后端；也可配置为完整同源前缀）；
 * - 401 单飞刷新（并发共享同一 refresh Promise）后仅重试 1 次；刷新失败/重试仍 401 → 清除 hse_backend_* 并通知 onAuthExpired；
 * - 403 / 409 / 5xx 绝不重试、绝不清会话跳登录；网络失败/超时与 HTTP 错误严格区分（status=0, isNetworkError=true）；
 * - 写请求（submitPatrol / submitTrainingActivity）通过 Idempotency-Key + body.clientRequestId 幂等，同键在飞去重，
 *   网络失败/超时绝不自动改投飞书或旧 Worker 写通道（调用方可显式重试，重试必须复用同一 clientRequestId）；
 * - multipart 上传交给 fetch 自动生成 Content-Type（带 boundary），绝不手工覆写。
 */
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.HseSession = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const ACCESS_TOKEN_KEY = 'hse_backend_access_token';
  const REFRESH_TOKEN_KEY = 'hse_backend_refresh_token';
  const DEFAULT_TIMEOUT_MS = 15000;
  const DEFAULT_UPLOAD_TIMEOUT_MS = 60000;

  function createMemoryStorage() {
    const m = new Map();
    return {
      getItem(k) { return m.has(k) ? m.get(k) : null; },
      setItem(k, v) { m.set(String(k), String(v)); },
      removeItem(k) { m.delete(k); },
    };
  }

  function createBrowserStorage() {
    return {
      getItem(k) { try { return globalThis.localStorage.getItem(k); } catch (_) { return null; } },
      setItem(k, v) { try { globalThis.localStorage.setItem(k, String(v)); } catch (_) { /* ignore */ } },
      removeItem(k) { try { globalThis.localStorage.removeItem(k); } catch (_) { /* ignore */ } },
    };
  }

  function isPlainObject(v) {
    if (!v || typeof v !== 'object' || Array.isArray(v)) return false;
    const proto = Object.getPrototypeOf(v);
    // 跨 realm（iframe / vm / Worker）安全判定：普通对象的原型链仅 Object.prototype -> null
    return proto === null || Object.getPrototypeOf(proto) === null;
  }

  function isBodyContainer(v) {
    if (v == null || typeof v !== 'object') return false;
    if (typeof FormData !== 'undefined' && v instanceof FormData) return true;
    if (typeof Blob !== 'undefined' && v instanceof Blob) return true;
    if (typeof ArrayBuffer !== 'undefined' && v instanceof ArrayBuffer) return true;
    if (typeof ArrayBuffer !== 'undefined' && ArrayBuffer.isView && ArrayBuffer.isView(v)) return true;
    if (typeof URLSearchParams !== 'undefined' && v instanceof URLSearchParams) return true;
    if (typeof ReadableStream !== 'undefined' && v instanceof ReadableStream) return true;
    return false;
  }

  function headerSet(obj, key, value) {
    const lower = key.toLowerCase();
    for (const k of Object.keys(obj)) {
      if (k.toLowerCase() === lower) delete obj[k];
    }
    obj[key] = value;
  }

  function headerHas(obj, key) {
    const lower = key.toLowerCase();
    return Object.keys(obj).some((k) => k.toLowerCase() === lower);
  }

  function buildHeaders(input) {
    const out = {};
    if (!input) return out;
    if (typeof Headers !== 'undefined' && input instanceof Headers) {
      input.forEach((v, k) => { out[k] = v; });
      return out;
    }
    if (Array.isArray(input)) {
      input.forEach((pair) => { if (pair && pair.length === 2) headerSet(out, String(pair[0]), String(pair[1])); });
      return out;
    }
    Object.keys(input).forEach((k) => {
      if (input[k] !== undefined && input[k] !== null) headerSet(out, k, String(input[k]));
    });
    return out;
  }

  function buildQuery(params) {
    if (!params || typeof params !== 'object') return '';
    const parts = [];
    Object.keys(params).forEach((k) => {
      const v = params[k];
      if (v === undefined || v === null || v === '') return;
      parts.push(encodeURIComponent(k) + '=' + encodeURIComponent(String(v)));
    });
    return parts.length ? '?' + parts.join('&') : '';
  }

  function newClientRequestId() {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
    return 'h5_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 10);
  }

  function classifyHttpKind(status) {
    if (status === 401) return 'unauthorized';
    if (status === 403) return 'forbidden';
    if (status === 409) return 'conflict';
    if (status === 404) return 'not_found';
    if (status === 400 || status === 422) return 'validation';
    if (status >= 500) return 'server';
    return 'http';
  }

  class HseApiError extends Error {
    constructor(message, info) {
      super(message || (info && info.message) || '请求失败');
      this.name = 'HseApiError';
      const i = info || {};
      this.status = typeof i.status === 'number' ? i.status : 0;
      this.kind = i.kind || classifyHttpKind(this.status);
      this.code = i.code !== undefined ? i.code : (i.errorCode || this.status);
      this.errorCode = i.errorCode || (typeof i.code === 'string' ? i.code : undefined) || (this.kind === 'network' ? 'NETWORK_ERROR' : this.kind === 'timeout' ? 'UPSTREAM_TIMEOUT' : undefined);
      this.body = i.body !== undefined ? i.body : null;
      this.isNetworkError = !!i.isNetworkError;
      this.isTimeout = !!i.isTimeout;
      if (i.cause) this.cause = i.cause;
    }
  }

  async function parseResponseBody(res) {
    let text = '';
    try {
      text = await res.text();
    } catch (_) {
      return {};
    }
    if (!text) return {};
    try {
      return JSON.parse(text);
    } catch (_) {
      return { _rawText: text.slice(0, 500) };
    }
  }

  function createHseSession(options) {
    const opts = options || {};
    const storage = opts.storage || (typeof globalThis !== 'undefined' && globalThis.localStorage ? createBrowserStorage() : createMemoryStorage());
    const fetchImpl = opts.fetchImpl || (typeof globalThis !== 'undefined' && typeof globalThis.fetch === 'function' ? globalThis.fetch.bind(globalThis) : null);
    const baseUrl = String(opts.baseUrl || '/hse-api').replace(/\/+$/, '');
    const timeoutMs = Number(opts.timeoutMs) > 0 ? Number(opts.timeoutMs) : DEFAULT_TIMEOUT_MS;
    const onAuthExpired = typeof opts.onAuthExpired === 'function' ? opts.onAuthExpired : function () {};

    let refreshPromise = null;
    let lastExpiredTokenKey = null;
    const patrolInFlight = new Map();
    const trainingInFlight = new Map();

    if (!fetchImpl) throw new Error('HseSession: 当前环境不支持 fetch');

    function getAccessToken() {
      try { return storage.getItem(ACCESS_TOKEN_KEY) || null; } catch (_) { return null; }
    }
    function getRefreshToken() {
      try { return storage.getItem(REFRESH_TOKEN_KEY) || null; } catch (_) { return null; }
    }
    function saveTokens(accessToken, refreshToken) {
      storage.setItem(ACCESS_TOKEN_KEY, String(accessToken));
      if (refreshToken) storage.setItem(REFRESH_TOKEN_KEY, String(refreshToken));
    }
    function clearTokens() {
      try { storage.removeItem(ACCESS_TOKEN_KEY); } catch (_) { /* ignore */ }
      try { storage.removeItem(REFRESH_TOKEN_KEY); } catch (_) { /* ignore */ }
    }
    function isAuthenticated() {
      return !!getAccessToken();
    }

    function notifyAuthExpired(tokenSnapshot) {
      const key = tokenSnapshot || '__anonymous__';
      if (lastExpiredTokenKey === key) return;
      lastExpiredTokenKey = key;
      try { onAuthExpired({ status: 401 }); } catch (_) { /* 回调异常不影响主流程 */ }
    }

    async function rawHttp(path, init, timeoutOverride, externalSignal) {
      const url = /^https?:\/\//i.test(path) ? path : baseUrl + (String(path).charAt(0) === '/' ? path : '/' + path);
      const tms = Number(timeoutOverride) > 0 ? Number(timeoutOverride) : timeoutMs;
      const ac = typeof AbortController !== 'undefined' ? new AbortController() : null;
      let timedOut = false;
      let timer = null;
      const onExtAbort = () => { if (ac) { try { ac.abort(); } catch (_) { /* ignore */ } } };

      if (externalSignal) {
        if (externalSignal.aborted) onExtAbort();
        else if (typeof externalSignal.addEventListener === 'function') externalSignal.addEventListener('abort', onExtAbort, { once: true });
      }
      if (ac) {
        timer = setTimeout(() => { timedOut = true; try { ac.abort(); } catch (_) { /* ignore */ } }, tms);
      }

      try {
        const finalInit = Object.assign({}, init || {});
        if (ac) finalInit.signal = ac.signal;
        if (finalInit.redirect === undefined) finalInit.redirect = 'manual';
        const res = await fetchImpl(url, finalInit);
        return res;
      } catch (e) {
        throw new HseApiError(timedOut ? '请求超时，请检查网络后重试' : '网络连接异常，请稍后重试', {
          status: 0,
          kind: timedOut ? 'timeout' : 'network',
          isTimeout: timedOut,
          isNetworkError: true,
          code: timedOut ? 'UPSTREAM_TIMEOUT' : 'NETWORK_ERROR',
          cause: e,
        });
      } finally {
        if (timer) clearTimeout(timer);
        if (externalSignal && typeof externalSignal.removeEventListener === 'function') {
          externalSignal.removeEventListener('abort', onExtAbort);
        }
      }
    }

    async function login(username, password) {
      const u = String(username || '').trim();
      const p = String(password || '');
      if (!u || !p) {
        throw new HseApiError('请输入账号和密码', { status: 400, kind: 'validation', code: 400 });
      }
      const res = await rawHttp('/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ username: u, password: p }),
      });
      const body = await parseResponseBody(res);
      const d = body && body.data !== undefined ? body.data : body;
      const accessToken =
        (typeof d === 'string' ? d : d && (d.accessToken || d.token)) || body.accessToken || body.token || null;
      const refreshToken =
        (d && typeof d === 'object' && d.refreshToken) || body.refreshToken || null;

      if (res.status >= 200 && res.status < 300 && body && body.success !== false && accessToken) {
        saveTokens(accessToken, refreshToken || undefined);
        lastExpiredTokenKey = null;
        return (d && typeof d === 'object' && (d.user || d.employee)) || body.user || (typeof d === 'object' ? d : {}) || {};
      }
      throw new HseApiError((body && body.message) || '登录失败（HTTP ' + res.status + '）', {
        status: res.status || 401,
        kind: classifyHttpKind(res.status || 401),
        code: body && body.code !== undefined ? body.code : (res.status || 401),
        errorCode: body && body.errorCode,
        body,
      });
    }

    function refresh() {
      if (refreshPromise) return refreshPromise;
      const rt = getRefreshToken();
      if (!rt) return Promise.resolve(false);

      const p = (async () => {
        try {
          const res = await rawHttp('/auth/refresh', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
            body: JSON.stringify({ refreshToken: rt }),
          });
          if (res.status < 200 || res.status >= 300) return false;
          const body = await parseResponseBody(res);
          if (!body || body.success === false) return false;
          const d = body.data;
          // 兼容真实后端 /api/auth/refresh 返回 { code:0, data: '<newAccessToken>' } 及对象包络两种形态
          const accessToken = (typeof d === 'string' ? d : d && d.accessToken) || body.accessToken || null;
          const nextRefresh = (d && typeof d === 'object' && d.refreshToken) || body.refreshToken || rt;
          if (!accessToken) return false;
          saveTokens(accessToken, nextRefresh);
          lastExpiredTokenKey = null;
          return true;
        } catch (_) {
          return false;
        }
      })();

      refreshPromise = p.then(
        (ok) => { refreshPromise = null; return ok; },
        () => { refreshPromise = null; return false; },
      );
      return refreshPromise;
    }

    async function logout() {
      const access = getAccessToken();
      const rt = getRefreshToken();
      const headers = { 'Content-Type': 'application/json', Accept: 'application/json' };
      if (access) headers.Authorization = 'Bearer ' + access;
      try {
        const res = await rawHttp('/auth/logout', {
          method: 'POST',
          headers,
          body: JSON.stringify(rt ? { refreshToken: rt } : {}),
        });
        return { ok: res.status >= 200 && res.status < 300, status: res.status };
      } catch (e) {
        return { ok: false, status: 0, message: (e && e.message) || '网络异常，本地凭证已清除' };
      } finally {
        clearTokens();
      }
    }

    async function apiFetch(path, options) {
      const o = options || {};
      const method = String(o.method || 'GET').toUpperCase();
      const useAuth = o.auth !== false;
      const skipAuthRetry = !!o.skipAuthRetry;
      const headers = buildHeaders(o.headers);

      let body = o.body;
      if (o.json !== undefined) {
        body = JSON.stringify(o.json);
        if (!headerHas(headers, 'Content-Type')) headerSet(headers, 'Content-Type', 'application/json');
      } else if (body !== undefined && body !== null && isPlainObject(body) && !isBodyContainer(body)) {
        body = JSON.stringify(body);
        if (!headerHas(headers, 'Content-Type')) headerSet(headers, 'Content-Type', 'application/json');
      }
      if (o.idempotencyKey && !headerHas(headers, 'Idempotency-Key')) {
        headerSet(headers, 'Idempotency-Key', String(o.idempotencyKey));
      }
      if (!headerHas(headers, 'Accept')) headerSet(headers, 'Accept', 'application/json');

      const startToken = getAccessToken();
      const attempt = async (tokenSnapshot, isRetryAfterRefresh) => {
        const reqHeaders = Object.assign({}, headers);
        if (useAuth && tokenSnapshot) headerSet(reqHeaders, 'Authorization', 'Bearer ' + tokenSnapshot);
        else if (!useAuth) {
          for (const k of Object.keys(reqHeaders)) {
            if (k.toLowerCase() === 'authorization') delete reqHeaders[k];
          }
        }

        const res = await rawHttp(path, { method, headers: reqHeaders, body }, o.timeoutMs, o.signal);
        if (res.status === 401 && useAuth && !skipAuthRetry && !isRetryAfterRefresh) {
          const refreshed = await refresh();
          if (refreshed) {
            return attempt(getAccessToken(), true);
          }
          clearTokens();
          notifyAuthExpired(tokenSnapshot || startToken);
        }

        const parsed = await parseResponseBody(res);
        if (res.status >= 200 && res.status < 300 && !(parsed && parsed.success === false)) {
          return parsed;
        }
        const b = parsed && typeof parsed === 'object' ? parsed : {};
        throw new HseApiError(b.message || ('请求失败（HTTP ' + res.status + '）'), {
          status: res.status,
          kind: classifyHttpKind(res.status),
          code: b.code !== undefined ? b.code : res.status,
          errorCode: b.errorCode,
          body: parsed,
        });
      };

      return attempt(startToken, false);
    }

    function submitPatrol(payload, options) {
      const p = payload || {};
      const o = options || {};
      const key = String(o.idempotencyKey || p.clientRequestId || p.client_request_id || '').trim() || newClientRequestId();
      if (patrolInFlight.has(key)) return patrolInFlight.get(key);

      const body = Object.assign({}, p, { clientRequestId: key });
      delete body.client_request_id;

      const promise = apiFetch('/patrol/records', {
        method: 'POST',
        body,
        idempotencyKey: key,
        timeoutMs: o.timeoutMs || timeoutMs,
        signal: o.signal,
      });
      patrolInFlight.set(key, promise);
      return promise.then(
        (v) => { patrolInFlight.delete(key); return v; },
        (e) => { patrolInFlight.delete(key); throw e; },
      );
    }

    function submitTrainingActivity(payload, options) {
      const p = payload || {};
      const o = options || {};
      const key = String(o.idempotencyKey || p.clientRequestId || '').trim() || newClientRequestId();
      if (trainingInFlight.has(key)) return trainingInFlight.get(key);

      const body = Object.assign({}, p, { clientRequestId: key });
      const promise = apiFetch('/activities', {
        method: 'POST',
        body,
        idempotencyKey: key,
        timeoutMs: o.timeoutMs || timeoutMs,
        signal: o.signal,
      });
      trainingInFlight.set(key, promise);
      return promise.then(
        (v) => { trainingInFlight.delete(key); return v; },
        (e) => { trainingInFlight.delete(key); throw e; },
      );
    }

    function getPatrolList(params) {
      return apiFetch('/patrol/records' + buildQuery(params || {}), { method: 'GET' });
    }

    function getTrainingList(params) {
      return apiFetch('/training/activities' + buildQuery(params || {}), { method: 'GET' });
    }

    function uploadAttachment(fileBlob, filename, slot) {
      if (typeof FormData === 'undefined') throw new Error('当前环境不支持 FormData');
      const fd = new FormData();
      const defaultExt = fileBlob && fileBlob.type === 'image/png' ? 'photo.png' : 'photo.jpg';
      const name = filename || (fileBlob && fileBlob.name) || defaultExt;
      fd.append('file', fileBlob, name);
      if (slot) fd.append('slot', String(slot));
      return apiFetch('/attachments', {
        method: 'POST',
        body: fd,
        timeoutMs: DEFAULT_UPLOAD_TIMEOUT_MS,
      });
    }

    function getMe() {
      return apiFetch('/me', { method: 'GET' });
    }

    function getSummary() {
      return apiFetch('/summary', { method: 'GET' });
    }

    // HSE-R08 WP-B：PG 附件内容（二进制）。始终携带底座 access token；
    // 401 时仅按既有 refresh 机制刷新一次后重试，绝不把 token 拼进 URL、不回退旧通道。
    // 服务端 /attachments/:id/content 执行统一的附件归属 + 业务对象 ACL（attachmentService）。
    async function getAttachmentContent(attachmentId, options) {
      const o = options || {};
      const id = String(attachmentId || '').trim();
      if (!/^\d+$/.test(id)) {
        throw new HseApiError('附件 ID 无效', { status: 400, kind: 'validation', code: 400 });
      }
      const path = '/attachments/' + encodeURIComponent(id) + '/content';
      const doFetch = async (token) => {
        const headers = { Accept: '*/*' };
        if (token) headers.Authorization = 'Bearer ' + token;
        return rawHttp(path, { method: 'GET', headers, redirect: 'follow' }, o.timeoutMs, o.signal);
      };
      let res = await doFetch(getAccessToken());
      if (res.status === 401) {
        const refreshed = await refresh();
        if (refreshed) res = await doFetch(getAccessToken());
      }
      if (res.status === 401) notifyAuthExpired(getAccessToken());
      if (res.status < 200 || res.status >= 300) {
        let body = {};
        try { body = await parseResponseBody(res); } catch (_) { /* ignore */ }
        throw new HseApiError((body && body.message) || ('附件读取失败（HTTP ' + res.status + '）'), {
          status: res.status || 500,
          kind: classifyHttpKind(res.status || 500),
          code: res.status || 500,
          errorCode: body && body.errorCode,
          body,
        });
      }
      return res;
    }

    function getAccessTokenSafe() {
      return getAccessToken();
    }

    return {
      baseUrl,
      login,
      logout,
      refresh,
      apiFetch,
      submitPatrol,
      submitTrainingActivity,
      getPatrolList,
      getTrainingList,
      uploadAttachment,
      getMe,
      getSummary,
      getAttachmentContent,
      getAccessToken: getAccessTokenSafe,
      getRefreshToken,
      isAuthenticated,
      clearTokens,
      saveTokens,
    };
  }

  let defaultInstance = null;
  function getDefaultSession() {
    if (!defaultInstance) defaultInstance = createHseSession({ baseUrl: '/hse-api' });
    return defaultInstance;
  }

  return {
    ACCESS_TOKEN_KEY,
    REFRESH_TOKEN_KEY,
    HseApiError,
    createHseSession,
    getDefaultSession,
    resetDefaultSession() { defaultInstance = null; },
    login: (u, p) => getDefaultSession().login(u, p),
    logout: () => getDefaultSession().logout(),
    refresh: () => getDefaultSession().refresh(),
    apiFetch: (p, o) => getDefaultSession().apiFetch(p, o),
    submitPatrol: (b, o) => getDefaultSession().submitPatrol(b, o),
    submitTrainingActivity: (b, o) => getDefaultSession().submitTrainingActivity(b, o),
    getPatrolList: (p) => getDefaultSession().getPatrolList(p),
    getTrainingList: (p) => getDefaultSession().getTrainingList(p),
    uploadAttachment: (f, n, s) => getDefaultSession().uploadAttachment(f, n, s),
    getMe: () => getDefaultSession().getMe(),
    getSummary: () => getDefaultSession().getSummary(),
    getAttachmentContent: (id, o) => getDefaultSession().getAttachmentContent(id, o),
    isAuthenticated: () => getDefaultSession().isAuthenticated(),
  };
});
