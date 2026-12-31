/**
 * R03 WP2：微信小程序身份绑定核心服务（jscode2session、bindTicket、绑定/审计/黑名单 DB 助手）。
 * 安全红线：
 *   - session_key 绝不落库、绝不打印日志；日志只记录 openid 的 sha256 前 12 位。
 *   - 密码、完整 token 绝不写入日志或 sys_operation_log.detail。
 *   - 身份链只走 authenticatedEmployeeResolver（users.employee_id → employee.id），严禁姓名推断。
 */
'use strict';

const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const {
  generateAccessToken,
  generateRefreshToken,
  JWT_SECRET,
} = require('../middleware/auth');
const {
  WECHAT_APPID,
  ERRORS,
  ContractError,
} = require('../constants/r03Contracts');

const WX_CODE2SESSION_URL = 'https://api.weixin.qq.com/sns/jscode2session';
const WX_HTTP_TIMEOUT_MS = 5000;
const BIND_TICKET_EXPIRES_SECONDS = 300;
const ACCESS_TOKEN_EXPIRES_SECONDS = 7200;
const LOCKOUT_MINUTES = 15;
const MAX_FAILED_ATTEMPTS = 5;

/** 惰性获取默认连接池，避免 require 阶段触发数据库模块加载/连接 */
function getDefaultPool() {
  return require('../config/db').pool;
}

/** openid 脱敏哈希（前 12 位 hex），唯一允许出现在日志/审计中的 OpenID 形式 */
function hashOpenid12(openid) {
  return crypto.createHash('sha256').update(String(openid || '')).digest('hex').slice(0, 12);
}

/**
 * 默认 jscode2session 实现：Node 内置 fetch + 5s 超时；丢弃 session_key。
 * @param {string} [appid]
 * @returns {(code: string) => Promise<{ openid: string, unionid: string|null }>}
 */
function createDefaultWxCode2Session(appid = WECHAT_APPID) {
  return async function wxCode2Session(code) {
    // 仅本地/测试环境允许以 mock:<openid> 进行微信登录与绑定联调。
    // 生产环境 NODE_ENV=production 时该分支恒不生效，仍强制走真实微信 jscode2session。
    if (
      process.env.NODE_ENV !== 'production' &&
      process.env.WECHAT_MOCK_LOGIN_ENABLED === 'true' &&
      typeof code === 'string' &&
      /^mock:[A-Za-z0-9_.-]{1,80}$/.test(code)
    ) {
      return { openid: `mock_${code.slice(5)}`, unionid: null };
    }

    const secret = process.env.WX_MINIPROGRAM_SECRET || process.env.WX_MINIPROGRAM_APPSECRET;
    if (!secret) {
      throw new ContractError(503, ERRORS.WECHAT_CONFIG_MISSING, '微信小程序服务端密钥未配置');
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), WX_HTTP_TIMEOUT_MS);
    let response;
    try {
      const url = `${WX_CODE2SESSION_URL}?appid=${encodeURIComponent(appid)}&secret=${encodeURIComponent(secret)}&js_code=${encodeURIComponent(code)}&grant_type=authorization_code`;
      response = await fetch(url, { method: 'GET', signal: controller.signal });
    } catch (err) {
      throw new ContractError(502, ERRORS.WECHAT_UPSTREAM_ERROR, '微信登录服务暂不可用，请稍后重试');
    } finally {
      clearTimeout(timer);
    }

    if (!response || !response.ok) {
      throw new ContractError(502, ERRORS.WECHAT_UPSTREAM_ERROR, '微信登录服务暂不可用，请稍后重试');
    }

    let payload;
    try {
      payload = await response.json();
    } catch (err) {
      throw new ContractError(502, ERRORS.WECHAT_UPSTREAM_ERROR, '微信登录服务暂不可用，请稍后重试');
    }

    if (payload && payload.errcode) {
      throw new ContractError(401, ERRORS.WECHAT_CODE_INVALID, '微信登录凭证无效或已过期');
    }
    if (!payload || typeof payload.openid !== 'string' || !payload.openid) {
      throw new ContractError(401, ERRORS.WECHAT_CODE_INVALID, '微信登录凭证无效或已过期');
    }

    // 仅返回 openid/unionid，显式丢弃 session_key
    return {
      openid: payload.openid,
      unionid: typeof payload.unionid === 'string' && payload.unionid ? payload.unionid : null,
    };
  };
}

/** 签发 5 分钟一次性绑定票据（与 access token 完全隔离） */
function signBindTicket({ appid, openid, unionid }) {
  return jwt.sign(
    {
      type: 'wx_bind_ticket',
      appid,
      openid,
      unionid: unionid || null,
    },
    JWT_SECRET,
    { expiresIn: BIND_TICKET_EXPIRES_SECONDS, jwtid: crypto.randomUUID() }
  );
}

/** 校验绑定票据，失败抛 ContractError(401, BIND_TICKET_EXPIRED | BIND_TICKET_INVALID) */
function verifyBindTicket(bindTicket, appid) {
  let decoded;
  try {
    decoded = jwt.verify(bindTicket, JWT_SECRET);
  } catch (err) {
    if (err && err.name === 'TokenExpiredError') {
      throw new ContractError(401, ERRORS.BIND_TICKET_EXPIRED, '绑定凭证已过期，请重新获取微信登录凭证');
    }
    throw new ContractError(401, ERRORS.BIND_TICKET_INVALID, '绑定凭证无效，请重新获取微信登录凭证');
  }
  if (!decoded || decoded.type !== 'wx_bind_ticket' || decoded.appid !== appid || !decoded.openid) {
    throw new ContractError(401, ERRORS.BIND_TICKET_INVALID, '绑定凭证无效，请重新获取微信登录凭证');
  }
  return { openid: decoded.openid, unionid: decoded.unionid || null };
}

/** 与 PC 登录完全一致的 JWT payload（不塞 employee_id / openid 等自定义字段） */
function buildTokenPayload(userRow) {
  return {
    id: userRow.id,
    username: userRow.username,
    role: userRow.role,
    realName: userRow.real_name,
  };
}

function issueTokenPair(userRow) {
  const payload = buildTokenPayload(userRow);
  return {
    accessToken: generateAccessToken(payload),
    refreshToken: generateRefreshToken(payload),
  };
}

function buildLoginSuccessData({ userRow, identity, accessToken, refreshToken }) {
  return {
    bound: true,
    token: accessToken,
    accessToken,
    refreshToken,
    expiresIn: ACCESS_TOKEN_EXPIRES_SECONDS,
    user: {
      id: userRow.id,
      username: userRow.username,
      realName: userRow.real_name,
      role: userRow.role,
      department: userRow.department,
    },
    employeeCode: identity.employeeCode,
  };
}

async function findActiveBindingByOpenid(db, appid, openid) {
  const result = await db.query(
    `SELECT b.id, b.appid, b.openid, b.user_id, b.employee_id, b.bind_status,
            u.username, u.real_name, u.role, u.department, u.is_active
       FROM wechat_user_bindings b
       JOIN users u ON u.id = b.user_id
      WHERE b.appid = $1 AND b.openid = $2 AND b.bind_status = 'active'`,
    [appid, openid]
  );
  return result.rows[0] || null;
}

async function findActiveBindingByUserId(db, appid, userId) {
  const result = await db.query(
    `SELECT id, user_id, employee_id, bind_status, bound_at
       FROM wechat_user_bindings
      WHERE appid = $1 AND user_id = $2 AND bind_status = 'active'
      ORDER BY updated_at DESC, id DESC
      LIMIT 1`,
    [appid, userId]
  );
  return result.rows[0] || null;
}

async function countRecentFailedAttempts(executor, username) {
  const result = await executor.query(
    `SELECT COUNT(*) AS failed_count
       FROM login_attempts
      WHERE username = $1 AND success = false
        AND attempt_time > NOW() - INTERVAL '${LOCKOUT_MINUTES} minutes'`,
    [username]
  );
  const row = result.rows[0] || {};
  return parseInt(row.failed_count != null ? row.failed_count : row.count, 10) || 0;
}

async function recordLoginAttempt(executor, username, ipAddress, successFlag) {
  await executor.query(
    'INSERT INTO login_attempts (username, ip_address, success) VALUES ($1, $2, $3)',
    [username, ipAddress || null, !!successFlag]
  );
}

async function writeAuditLog(executor, {
  userId,
  username,
  action,
  description,
  ip,
  userAgent,
  statusCode = 200,
  detail = null,
}) {
  await executor.query(
    `INSERT INTO sys_operation_log
      (user_id, username, action, module, description, ip_address, user_agent, status_code, detail, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NOW())`,
    [
      userId || null,
      username || 'unknown',
      action,
      'wechat_auth',
      description || '',
      ip || null,
      userAgent ? String(userAgent).substring(0, 500) : null,
      statusCode,
      detail ? JSON.stringify(detail) : null,
    ]
  );
}

async function blacklistJti(executor, jti, userId, expiresAt) {
  return executor.query(
    `INSERT INTO token_blacklist (token_jti, user_id, expires_at)
     VALUES ($1, $2, $3)
     ON CONFLICT (token_jti) DO NOTHING`,
    [jti, userId, expiresAt]
  );
}

async function isJtiBlacklisted(db, jti) {
  if (!jti) return true;
  const result = await db.query(
    'SELECT 1 FROM token_blacklist WHERE token_jti = $1 LIMIT 1',
    [jti]
  );
  return result.rows.length > 0;
}

async function lockBindingsForUpdate(client, appid, openid, userId) {
  const result = await client.query(
    `SELECT * FROM wechat_user_bindings
      WHERE appid = $1 AND (openid = $2 OR (user_id = $3 AND bind_status = 'active'))
      FOR UPDATE`,
    [appid, openid, userId]
  );
  return result.rows;
}

async function insertBinding(client, { appid, openid, unionid, userId, employeeId }) {
  const result = await client.query(
    `INSERT INTO wechat_user_bindings
      (appid, openid, unionid, user_id, employee_id, bind_status, bind_method, bound_at, last_login_at, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, 'active', 'password', NOW(), NOW(), NOW(), NOW())
     RETURNING id`,
    [appid, openid, unionid || null, userId, employeeId]
  );
  return result.rows[0];
}

async function reactivateBinding(client, bindingId, { userId, employeeId }) {
  const result = await client.query(
    `UPDATE wechat_user_bindings
        SET bind_status = 'active',
            user_id = $2,
            employee_id = $3,
            bind_method = 'password',
            bound_at = NOW(),
            unbound_at = NULL,
            unbound_by = NULL,
            unbind_reason = NULL,
            session_invalid_before = NULL,
            last_login_at = NOW(),
            updated_at = NOW()
      WHERE id = $1
      RETURNING id`,
    [bindingId, userId, employeeId]
  );
  return result.rows[0];
}

module.exports = {
  LOCKOUT_MINUTES,
  MAX_FAILED_ATTEMPTS,
  ACCESS_TOKEN_EXPIRES_SECONDS,
  getDefaultPool,
  hashOpenid12,
  createDefaultWxCode2Session,
  signBindTicket,
  verifyBindTicket,
  buildTokenPayload,
  issueTokenPair,
  buildLoginSuccessData,
  findActiveBindingByOpenid,
  findActiveBindingByUserId,
  countRecentFailedAttempts,
  recordLoginAttempt,
  writeAuditLog,
  blacklistJti,
  isJtiBlacklisted,
  lockBindingsForUpdate,
  insertBinding,
  reactivateBinding,
};
