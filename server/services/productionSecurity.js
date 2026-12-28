/**
 * 生产跨域 / HTTPS / 密钥配置安全校验（HSE-R05 WP-A）
 *
 * 纯函数 + Express 中间件，供唯一集成负责人在 app.js 接线：
 *   const {
 *     validateProductionSecurityConfig, assertProductionSecurityConfig,
 *     createCorsOriginValidator, httpsEnforcementMiddleware, securityHeadersMiddleware,
 *   } = require('./services/productionSecurity');
 *
 * 约定：
 *   - validateProductionSecurityConfig(env) 仅在 NODE_ENV === 'production' 时执行强制阻断项；
 *     非生产环境返回 { ok: true, errors: [], warnings: [] }（不干扰本地开发/测试）。
 *   - assertProductionSecurityConfig(env) 在 production 配置不合法时抛错阻断启动。
 *   - httpsEnforcementMiddleware(env)：HSE_ENFORCE_HTTPS === 'true' 时，
 *     未携带可信代理 X-Forwarded-Proto: https（且 socket 非 TLS）的非健康检查请求一律返回
 *     426 JSON（errorCode: 'HTTPS_REQUIRED'，附 Location 提示头但不自动 3xx 重定向，避免写请求体重放）。
 *   - securityHeadersMiddleware：补充 nosniff / DENY / Referrer-Policy（不覆盖 helmet 已设值），
 *     仅在请求确为 HTTPS 时设置 HSTS，绝不覆盖 helmet 已有的 HSTS。
 */
'use strict';

const WEAK_SECRET_EXACT = new Set([
  'secret',
  'secretkey',
  'secret-key',
  'secret_key',
  'your-secret',
  'your_secret',
  'your-secret-key',
  'your_secret_key',
  'your-secret-key-here',
  'jwt-secret',
  'jwt_secret',
  'jwt-secret-key',
  'jwtsecret',
  'changeme',
  'change-me',
  'change_me',
  'password',
  'password123',
  '12345678',
  '1234567890',
  '0123456789abcdef',
  'replace-me',
  'replace-with-random-secret',
  'hse-safety-dashboard-secret-key-2024',
  'hse-refresh-secret-key-2024',
  'please_change_this_to_a_strong_random_key_32_chars_min',
  'change_me_generate_with_crypto_randombytes_64',
  'change_me_generate_with_crypto_randombytes_64_another',
  'please_change_this_to_a_strong_random_secret',
  'please_change_this_to_a_strong_random_refresh_secret',
]);

const WEAK_SECRET_PATTERN = /please[-_]change|your[-_](secret|jwt|key)|change[-_]?me|replace[-_](me|with)|placeholder|example[-_]?(secret|key)|default[-_]?(secret|key)/i;

function isTrueFlag(value) {
  return String(value == null ? '' : value).trim().toLowerCase() === 'true';
}

function checkJwtSecretStrength(name, rawValue, errors) {
  const value = typeof rawValue === 'string' ? rawValue : '';
  if (!value || !value.trim()) {
    errors.push(`${name} 未配置或为空白`);
    return;
  }
  if (value !== value.trim()) {
    errors.push(`${name} 首尾包含空白字符，疑似复制粘贴错误`);
  }
  if (value.length < 32) {
    errors.push(`${name} 长度不足 32 字符（当前 ${value.length}）`);
  }
  if (
    WEAK_SECRET_EXACT.has(value.toLowerCase()) ||
    WEAK_SECRET_PATTERN.test(value) ||
    /^(.)\1+$/.test(value) ||
    new Set(value).size < 8
  ) {
    errors.push(`${name} 为默认值、常见占位串或低熵弱口令，必须使用密码学随机密钥`);
  }
}

function validateDbName(env, errors) {
  const dbNameRaw = (env.DB_NAME != null ? String(env.DB_NAME).trim() : '') ||
    (env.DB_DATABASE != null ? String(env.DB_DATABASE).trim() : '');
  if (!dbNameRaw) {
    errors.push('生产环境 DB_NAME 必须显式配置且非空');
    return;
  }
  if (/^test_/i.test(dbNameRaw)) {
    errors.push(`生产环境 DB_NAME 严禁指向测试库（test_ 前缀）: ${dbNameRaw}`);
  }
  if (/^(postgres|template0|template1)$/i.test(dbNameRaw)) {
    errors.push(`生产环境 DB_NAME 不得使用 PostgreSQL 系统默认库: ${dbNameRaw}`);
  }
  if (/(?:^|_)(?:dev|development|test|staging)$/i.test(dbNameRaw)) {
    errors.push(`生产环境 DB_NAME 不得指向开发/测试/预发默认库名: ${dbNameRaw}`);
  }
  if (/your[-_]|change[-_]?me|placeholder|example|xxx/i.test(dbNameRaw)) {
    errors.push(`生产环境 DB_NAME 包含占位/误导字样: ${dbNameRaw}`);
  }
}

function parseCorsOrigins(env) {
  return String((env && env.CORS_ORIGINS) || '')
    .split(',')
    .map((s) => s.trim().replace(/\/+$/, ''))
    .filter(Boolean);
}

function validateCorsOriginsInProd(env, errors, warnings) {
  if (isTrueFlag(env.CORS_ALLOW_ALL)) {
    errors.push('生产环境禁止开启 CORS_ALLOW_ALL=true');
  }
  const origins = parseCorsOrigins(env);
  if (origins.length === 0) {
    errors.push('生产环境 CORS_ORIGINS 必须配置显式非空白名单');
    return;
  }
  const allowHttpException = env.ALLOW_HTTP_ORIGIN_IN_PROD === 'true';
  for (const origin of origins) {
    if (origin === '*' || origin.includes('*')) {
      errors.push(`生产环境 CORS_ORIGINS 禁止使用通配符: ${origin}`);
      continue;
    }
    let u = null;
    try {
      u = new URL(origin);
    } catch (_e) {
      errors.push(`生产环境 CORS_ORIGINS 含非法 URL: ${origin}`);
      continue;
    }
    if (u.username || u.password || (u.pathname && u.pathname !== '/') || u.search || u.hash) {
      errors.push(`生产环境 CORS_ORIGINS 必须为纯 origin（不含凭据/路径/查询串）: ${origin}`);
      continue;
    }
    if (u.protocol === 'https:') continue;
    if (u.protocol === 'http:' && allowHttpException) {
      warnings.push(`ALLOW_HTTP_ORIGIN_IN_PROD=true 例外放行非 HTTPS origin（明文风险）: ${origin}`);
      continue;
    }
    errors.push(`生产环境 CORS_ORIGINS 必须为 https:// origin（例外需显式 ALLOW_HTTP_ORIGIN_IN_PROD=true）: ${origin}`);
  }
}

/**
 * @param {object} [env=process.env]
 * @returns {{ ok: boolean, errors: string[], warnings: string[] }}
 */
function validateProductionSecurityConfig(env) {
  const e = env || process.env;
  const errors = [];
  const warnings = [];

  if (!e || e.NODE_ENV !== 'production') {
    return { ok: true, errors, warnings };
  }

  checkJwtSecretStrength('JWT_SECRET', e.JWT_SECRET, errors);
  checkJwtSecretStrength('JWT_REFRESH_SECRET', e.JWT_REFRESH_SECRET, errors);
  if (e.JWT_SECRET && e.JWT_REFRESH_SECRET && e.JWT_SECRET === e.JWT_REFRESH_SECRET) {
    errors.push('JWT_SECRET 与 JWT_REFRESH_SECRET 必须互不相同');
  }

  validateDbName(e, errors);
  validateCorsOriginsInProd(e, errors, warnings);

  if (isTrueFlag(e.HSE_ENFORCE_HTTPS)) {
    warnings.push('已启用 HSE_ENFORCE_HTTPS=true：请确保反向代理正确传递 X-Forwarded-Proto 且健康检查路径可达');
  } else {
    warnings.push('生产环境建议启用 HSE_ENFORCE_HTTPS=true 强制 HTTPS');
  }

  return { ok: errors.length === 0, errors, warnings };
}

/**
 * 生产启动强校验：production 下配置不合法则抛错阻断启动。
 * @param {object} [env=process.env]
 * @returns {{ ok: boolean, errors: string[], warnings: string[] }}
 */
function assertProductionSecurityConfig(env) {
  const result = validateProductionSecurityConfig(env || process.env);
  if (!result.ok) {
    const err = new Error('[ProductionSecurity] 生产安全配置校验失败，拒绝启动: ' + result.errors.join('; '));
    err.code = 'PRODUCTION_SECURITY_CONFIG_INVALID';
    err.errors = result.errors.slice();
    throw err;
  }
  return result;
}

/**
 * CORS origin 判定函数工厂。
 * 返回的函数同时支持：
 *   1) cors({ origin: validator }) 回调签名：validator(origin, (err, allow) => ...)
 *   2) 直接布尔判定：validator(origin) === true/false
 * 规则：
 *   - 无 Origin 头（curl / 同源请求 / 服务端调用）放行；
 *   - CORS_ALLOW_ALL=true 仅在 NODE_ENV !== 'production' 时放行任意 origin；
 *   - 其余仅放行 CORS_ORIGINS 白名单中的精确 origin（拒绝一切非白名单 origin）。
 *
 * @param {object} [env=process.env]
 */
function createCorsOriginValidator(env) {
  const isAllowed = (origin) => {
    const e = env || process.env;
    if (!origin) return true;
    if (isTrueFlag(e.CORS_ALLOW_ALL) && e.NODE_ENV !== 'production') return true;
    const normalized = String(origin).trim().replace(/\/+$/, '');
    if (!normalized) return true;
    return parseCorsOrigins(e).includes(normalized);
  };

  function originValidator(origin, callback) {
    const ok = isAllowed(origin);
    if (typeof callback === 'function') {
      return callback(null, ok);
    }
    return ok;
  }
  originValidator.isAllowed = isAllowed;
  return originValidator;
}

function isHealthCheckRequest(req) {
  const rawUrl = (req && (req.originalUrl || req.url || req.path)) || '';
  const p = String(rawUrl).split('?')[0].replace(/\/+$/, '') || '/';
  return (
    p === '/health' ||
    p === '/healthz' ||
    p === '/readyz' ||
    p === '/livez' ||
    p === '/api/health' ||
    p.startsWith('/api/health/')
  );
}

function isHttpsRequest(req) {
  if (!req) return false;
  if (req.secure === true) return true;
  if (req.socket && req.socket.encrypted) return true;
  const headers = req.headers || {};
  const xfpRaw = headers['x-forwarded-proto'] || headers['X-Forwarded-Proto'];
  const first = Array.isArray(xfpRaw) ? xfpRaw[0] : String(xfpRaw || '').split(',')[0].trim();
  return first.toLowerCase() === 'https';
}

/**
 * HTTPS 强制中间件：HSE_ENFORCE_HTTPS === 'true' 时，
 * 非健康检查且非 HTTPS 的请求返回 426 JSON（不自动 308/301 重定向，防止写请求双发）。
 */
function httpsEnforcementMiddleware(env) {
  return function httpsEnforcement(req, res, next) {
    const e = env || process.env;
    if (!isTrueFlag(e.HSE_ENFORCE_HTTPS)) return next();
    if (isHealthCheckRequest(req)) return next();
    if (isHttpsRequest(req)) return next();

    const host = (req.headers && req.headers.host) || '';
    if (host && res.setHeader) {
      const targetPath = String((req && (req.originalUrl || req.url)) || '/');
      res.setHeader('Location', 'https://' + host + targetPath);
    }
    res.setHeader('Cache-Control', 'no-store');
    if (!res.getHeader('X-Content-Type-Options')) {
      res.setHeader('X-Content-Type-Options', 'nosniff');
    }
    return res.status(426).json({
      success: false,
      code: 426,
      errorCode: 'HTTPS_REQUIRED',
      message: '生产环境要求使用 HTTPS 访问该接口',
    });
  };
}

/**
 * 安全响应头中间件（与 helmet 兼容：已存在的头不覆盖；HSTS 仅在 HTTPS 请求添加）。
 */
function securityHeadersMiddleware(req, res, next) {
  if (typeof res.removeHeader === 'function') {
    res.removeHeader('X-Powered-By');
  }
  if (!res.getHeader('X-Content-Type-Options')) {
    res.setHeader('X-Content-Type-Options', 'nosniff');
  }
  if (!res.getHeader('X-Frame-Options')) {
    res.setHeader('X-Frame-Options', 'DENY');
  }
  if (!res.getHeader('Referrer-Policy')) {
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  }
  if (isHttpsRequest(req) && !res.getHeader('Strict-Transport-Security')) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  return next();
}

module.exports = {
  validateProductionSecurityConfig,
  assertProductionSecurityConfig,
  createCorsOriginValidator,
  httpsEnforcementMiddleware,
  securityHeadersMiddleware,
};
