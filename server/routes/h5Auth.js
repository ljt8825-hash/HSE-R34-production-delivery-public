/**
 * H5 浏览器专用后端认证路由（HSE-R05 WP-A）
 * 建议挂载：app.use('/api/h5/auth', require('./routes/h5Auth'))（全局 /api authMiddleware 之后）。
 *
 * 权威身份与安全边界：
 *   1. 账号密码校验使用 public.users + bcrypt（复用 users.password_hash），可选手机号仅精确匹配
 *      users.phone / users.username 且必须唯一，绝不按 real_name 或 employee.name 匹配。
 *   2. 内部员工身份闭环：必须经 resolveAuthenticatedEmployee 解析 users.employee_id → employee.id
 *      且 employee.is_deleted = false；无 employee_id 或员工已软删一律 fail-closed。
 *   3. 登录失败锁定复用 login_attempts（15 分钟窗口、最多 5 次失败 → 423），所有环境生效，
 *      与 mobileAuthGuard 的 5 次锁定阈值一致。
 *   4. 签发的 JWT 由 middleware/auth generateAccessToken / generateRefreshToken 生成（与后端同密钥、
 *      同过期时间、含 type 与 jti），额外携带 clientChannel: 'h5'，供 mobileAuthGuard 识别 H5 渠道。
 *   5. refresh 仅接受 clientChannel === 'h5' 的 refresh token，防止将小程序/PC refresh token
 *      换成 H5 token 绕过微信绑定门禁；刷新时实时查库最新 is_active / role / employee 状态。
 *   6. logout 独立验证 Access（JWT_SECRET, type=access, clientChannel='h5', jti, exp）与 Refresh（JWT_REFRESH_SECRET,
 *      type=refresh, clientChannel='h5', jti, exp）：Access 过期/缺失但携带本渠道有效 Refresh 时仍撤销
 *      该 Refresh；Access 有效时两个有效令牌必须属于同一用户，否则 403 且均不撤销。需撤销的 jti 以单条
 *      多行 INSERT（ON CONFLICT DO NOTHING）原子写入 token_blacklist；无有效令牌幂等返回 200，DB 撤销
 *      失败返回非 2xx 且绝不清 Cookie/伪造成功；成功登出清除 refresh_token Cookie。
 */
'use strict';

const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { pool: defaultPool } = require('../config/db');
const { success, error } = require('../middleware/response');
const {
  generateAccessToken,
  generateRefreshToken,
  JWT_SECRET,
  JWT_REFRESH_SECRET,
} = require('../middleware/auth');
const { resolveAuthenticatedEmployee } = require('../services/authenticatedEmployeeResolver');
const { ERRORS } = require('../constants/r03Contracts');
const { auditLog } = require('./audit');

const H5_CLIENT_CHANNEL = 'h5';
const MAX_LOGIN_ATTEMPTS = 5;
const LOCKOUT_DURATION_MINUTES = 15;

const USER_SELECT_COLUMNS =
  'id, username, password_hash, real_name, role, department, phone, email, avatar, is_active';

function extractRefreshToken(req) {
  const authHeader = req.headers && req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const fromHeader = authHeader.substring(7).trim();
    if (fromHeader) return fromHeader;
  }
  if (req.body && typeof req.body.refreshToken === 'string' && req.body.refreshToken.trim()) {
    return req.body.refreshToken.trim();
  }
  const cookieStr = (req.headers && req.headers.cookie) || '';
  const match = cookieStr.match(/refresh_token=([^;]+)/);
  if (match && match[1]) return match[1];
  return null;
}

// logout 专用 Refresh Token 提取：仅请求体 refreshToken 或 HttpOnly refresh_token Cookie（绝不把 Bearer Access 当 Refresh）
function extractLogoutRefreshToken(req) {
  const bodyToken = req.body && req.body.refreshToken;
  if (typeof bodyToken === 'string' && bodyToken.trim()) {
    const t = bodyToken.trim();
    return t.length <= 4096 ? t : null;
  }
  if (req.cookies && typeof req.cookies.refresh_token === 'string' && req.cookies.refresh_token.trim()) {
    const ct = req.cookies.refresh_token.trim();
    return ct.length <= 4096 ? ct : null;
  }
  const cookieStr = (req.headers && req.headers.cookie) || '';
  const match = cookieStr.match(/(?:^|;\s*)refresh_token=([^;]+)/);
  if (match && match[1]) {
    try {
      const t = decodeURIComponent(match[1]).trim();
      return t && t.length <= 4096 ? t : null;
    } catch (_e) {
      return null;
    }
  }
  return null;
}

function buildUserInfo(user) {
  return {
    id: user.id,
    username: user.username,
    realName: user.real_name,
    role: user.role,
    department: user.department,
    phone: user.phone,
    email: user.email,
    avatar: user.avatar || null,
  };
}

function buildEmployeeInfo(identity) {
  return {
    id: identity.employeeId,
    employeeId: identity.employeeId,
    employeeCode: identity.employeeCode || '',
    employeeName: identity.employeeName || '',
    name: identity.employeeName || '',
  };
}

function createH5AuthRouter({ dbPool } = {}) {
  const router = express.Router();

  const getDb = () => dbPool || defaultPool;

  async function checkLockout(db, key) {
    const result = await db.query(
      `SELECT count(*) AS failed_count
         FROM login_attempts
        WHERE username = $1 AND success = false
          AND attempt_time > NOW() - INTERVAL '${LOCKOUT_DURATION_MINUTES} minutes'`,
      [key]
    );
    const failedCount = parseInt((result.rows[0] && result.rows[0].failed_count) || '0', 10) || 0;
    return {
      locked: failedCount >= MAX_LOGIN_ATTEMPTS,
      failedCount,
      remainingAttempts: Math.max(0, MAX_LOGIN_ATTEMPTS - failedCount),
    };
  }

  async function recordLoginAttempt(db, key, ipAddress, successFlag) {
    await db.query(
      'INSERT INTO login_attempts (username, ip_address, success) VALUES ($1, $2, $3)',
      [String(key).slice(0, 50), ipAddress || null, !!successFlag]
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

  async function blacklistTokensAtomic(db, entries) {
    if (!entries.length) return;
    const valuesSql = entries.map((_, i) => `($${i * 3 + 1}, $${i * 3 + 2}, $${i * 3 + 3})`).join(', ');
    const params = [];
    for (const e of entries) {
      params.push(e.jti, Number(e.id), new Date(Number(e.exp) * 1000));
    }
    await db.query(
      `INSERT INTO token_blacklist (token_jti, user_id, expires_at) VALUES ${valuesSql} ON CONFLICT (token_jti) DO NOTHING`,
      params
    );
  }

  // ─── POST /api/h5/auth/login ───
  router.post('/login', async (req, res) => {
    const db = getDb();
    const body = req.body || {};
    const rawUsername = typeof body.username === 'string' ? body.username.trim() : '';
    const password = typeof body.password === 'string' ? body.password : '';

    if (!rawUsername || !password) {
      return res.status(400).json(error(400, '用户名和密码不能为空'));
    }
    if (rawUsername.length > 50 || password.length > 128) {
      return res.status(400).json(error(400, '用户名或密码长度超出限制'));
    }

    try {
      const lockout = await checkLockout(db, rawUsername);
      if (lockout.locked) {
        return res.status(423).json({
          ...error(423, `登录失败次数过多，账户已锁定，请 ${LOCKOUT_DURATION_MINUTES} 分钟后重试`),
          errorCode: ERRORS.ACCOUNT_LOCKED,
        });
      }

      // 仅精确匹配 username 或 phone（绝不匹配 real_name / employee.name）；多条命中拒绝
      const userResult = await db.query(
        `SELECT ${USER_SELECT_COLUMNS} FROM public.users WHERE username = $1 OR phone = $1 LIMIT 5`,
        [rawUsername]
      );

      if (userResult.rows.length === 0) {
        await recordLoginAttempt(db, rawUsername, req.ip, false);
        return res.status(401).json(error(401, '用户名或密码错误'));
      }
      if (userResult.rows.length > 1) {
        await recordLoginAttempt(db, rawUsername, req.ip, false);
        return res.status(409).json({
          ...error(409, '该手机号匹配到多个账号，无法登录，请联系管理员处理'),
          errorCode: 'ACCOUNT_AMBIGUOUS',
        });
      }

      const user = userResult.rows[0];

      // 用库内规范 username 再核一次锁定（与 mobileAuthGuard 锁定键一致）
      if (user.username !== rawUsername) {
        const canonicalLock = await checkLockout(db, user.username);
        if (canonicalLock.locked) {
          return res.status(423).json({
            ...error(423, `登录失败次数过多，账户已锁定，请 ${LOCKOUT_DURATION_MINUTES} 分钟后重试`),
            errorCode: ERRORS.ACCOUNT_LOCKED,
          });
        }
      }

      if (!user.is_active) {
        return res.status(403).json(error(403, '账户已被禁用，请联系管理员'));
      }

      const validPassword = await bcrypt.compare(password, user.password_hash || '');
      if (!validPassword) {
        await recordLoginAttempt(db, user.username, req.ip, false);
        return res.status(401).json(error(401, '用户名或密码错误'));
      }

      const identity = await resolveAuthenticatedEmployee(user.id, { client: db });
      if (!identity.ok) {
        return res.status(identity.httpStatus || 403).json({
          ...error(identity.httpStatus || 403, identity.message),
          errorCode: identity.code,
        });
      }

      await recordLoginAttempt(db, user.username, req.ip, true);
      await db.query('UPDATE users SET last_login_at = NOW() WHERE id = $1', [user.id]);

      const tokenPayload = {
        id: user.id,
        username: user.username,
        role: user.role,
        realName: user.real_name,
        clientChannel: H5_CLIENT_CHANNEL,
      };
      const accessToken = generateAccessToken(tokenPayload);
      const refreshToken = generateRefreshToken(tokenPayload);

      res.cookie('refresh_token', refreshToken, {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax',
        maxAge: 7 * 24 * 60 * 60 * 1000,
        path: '/',
      });

      auditLog({
        userId: user.id,
        username: user.username,
        action: 'login',
        module: 'auth',
        description: 'H5 浏览器账号密码登录',
        ip: req.ip,
        userAgent: req.headers['user-agent'],
        statusCode: 200,
      }).catch(() => {});

      const data = {
        token: accessToken,
        accessToken,
        refreshToken,
        clientChannel: H5_CLIENT_CHANNEL,
        tokenType: 'Bearer',
        user: buildUserInfo(user),
        employee: buildEmployeeInfo(identity),
        employeeId: identity.employeeId,
        employeeCode: identity.employeeCode || '',
      };
      return res.json(success(data, '登录成功'));
    } catch (err) {
      console.error('[Auth/H5Login] 登录异常:', err && err.message);
      return res.status(500).json(error(500, '登录失败，服务器内部错误'));
    }
  });

  // ─── POST /api/h5/auth/refresh ───
  router.post('/refresh', async (req, res) => {
    const db = getDb();
    const refreshToken = extractRefreshToken(req);
    if (!refreshToken) {
      return res.status(401).json(error(401, '未提供刷新令牌'));
    }

    try {
      let decoded;
      try {
        decoded = jwt.verify(refreshToken, JWT_REFRESH_SECRET);
      } catch (err) {
        return res.status(401).json(
          error(401, err && err.name === 'TokenExpiredError' ? '刷新令牌已过期，请重新登录' : '刷新令牌无效')
        );
      }

      if (!decoded || decoded.type !== 'refresh' || !decoded.jti) {
        return res.status(401).json(error(401, '令牌类型错误或缺少 jti'));
      }
      // 渠道防升级：H5 刷新入口仅接受 H5 refresh token，避免非 H5 令牌换出免微信绑定 H5 token
      if (decoded.clientChannel !== H5_CLIENT_CHANNEL) {
        return res.status(401).json(error(401, '非 H5 渠道刷新令牌'));
      }

      try {
        if (await isJtiBlacklisted(db, decoded.jti)) {
          return res.status(401).json(error(401, '刷新令牌已注销'));
        }
      } catch (err) {
        console.error('[Auth/H5Refresh] 黑名单检查失败:', err && err.message);
        return res.status(503).json(error(503, '认证服务暂不可用，请稍后重试'));
      }

      const userResult = await db.query(
        `SELECT ${USER_SELECT_COLUMNS} FROM public.users WHERE id = $1`,
        [decoded.id]
      );
      const currentUser = userResult.rows[0];
      if (!currentUser) {
        return res.status(401).json(error(401, '用户不存在或已删除'));
      }
      if (!currentUser.is_active) {
        return res.status(403).json(error(403, '账户已被禁用，请联系管理员'));
      }

      const identity = await resolveAuthenticatedEmployee(currentUser.id, { client: db });
      if (!identity.ok) {
        return res.status(identity.httpStatus || 403).json({
          ...error(identity.httpStatus || 403, identity.message),
          errorCode: identity.code,
        });
      }

      const newAccessToken = generateAccessToken({
        id: currentUser.id,
        username: currentUser.username,
        role: currentUser.role,
        realName: currentUser.real_name,
        clientChannel: H5_CLIENT_CHANNEL,
      });

      res.cookie('refresh_token', refreshToken, {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax',
        maxAge: 7 * 24 * 60 * 60 * 1000,
        path: '/',
      });

      return res.json(success({
        token: newAccessToken,
        accessToken: newAccessToken,
        refreshToken,
        clientChannel: H5_CLIENT_CHANNEL,
        tokenType: 'Bearer',
        user: buildUserInfo(currentUser),
        employee: buildEmployeeInfo(identity),
        employeeId: identity.employeeId,
        employeeCode: identity.employeeCode || '',
      }, 'Token 刷新成功'));
    } catch (err) {
      console.error('[Auth/H5Refresh] 刷新异常:', err && err.message);
      return res.status(500).json(error(500, '刷新令牌失败'));
    }
  });

  // ─── POST /api/h5/auth/logout ───
  router.post('/logout', async (req, res) => {
    const db = getDb();
    try {
      const authHeader = req.headers && req.headers.authorization;
      let accessPayload = null;
      if (authHeader && authHeader.startsWith('Bearer ')) {
        try {
          const verified = jwt.verify(authHeader.substring(7).trim(), JWT_SECRET);
          if (
            verified && verified.type === 'access' &&
            verified.clientChannel === H5_CLIENT_CHANNEL &&
            typeof verified.jti === 'string' && verified.jti &&
            verified.exp && Number(verified.exp) * 1000 > Date.now() &&
            Number.isInteger(Number(verified.id)) && Number(verified.id) > 0
          ) {
            accessPayload = verified;
          }
        } catch (_err) {
          accessPayload = null;
        }
      }

      let refreshPayload = null;
      const rawRefresh = extractLogoutRefreshToken(req);
      if (rawRefresh) {
        try {
          const verified = jwt.verify(rawRefresh, JWT_REFRESH_SECRET);
          if (
            verified && verified.type === 'refresh' &&
            verified.clientChannel === H5_CLIENT_CHANNEL &&
            typeof verified.jti === 'string' && verified.jti &&
            verified.exp && Number(verified.exp) * 1000 > Date.now() &&
            Number.isInteger(Number(verified.id)) && Number(verified.id) > 0
          ) {
            refreshPayload = verified;
          }
        } catch (_verifyErr) {
          refreshPayload = null;
        }
      }

      const cookieClearOpts = {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax',
        path: '/',
      };

      // Access 有效时强制校验双令牌属于同一用户：不一致则拒绝且不撤销任何一方令牌
      if (accessPayload && refreshPayload && Number(accessPayload.id) !== Number(refreshPayload.id)) {
        res.clearCookie('refresh_token', cookieClearOpts);
        return res.status(403).json({
          ...error(403, '访问令牌与刷新令牌不属于同一用户'),
          errorCode: 'TOKEN_USER_MISMATCH',
        });
      }

      const revocations = [];
      const seenJti = new Set();
      for (const p of [accessPayload, refreshPayload]) {
        if (p && p.jti && !seenJti.has(p.jti)) {
          seenJti.add(p.jti);
          revocations.push(p);
        }
      }

      try {
        await blacklistTokensAtomic(db, revocations);
      } catch (err) {
        console.error('[Auth/H5Logout] 登出撤销失败:', err && err.message);
        return res.status(500).json({
          ...error(500, '登出失败：服务端会话撤销失败，请重试'),
          errorCode: 'LOGOUT_REVOKE_FAILED',
        });
      }

      const principal = accessPayload || refreshPayload;
      if (principal) {
        auditLog({
          userId: principal.id,
          username: principal.username,
          action: 'logout',
          module: 'auth',
          description: 'H5 用户登出',
          ip: req.ip,
          userAgent: req.headers['user-agent'],
        }).catch(() => {});
      }

      res.clearCookie('refresh_token', cookieClearOpts);
      return res.json(success(null, '登出成功'));
    } catch (err) {
      console.error('[Auth/H5Logout] 登出异常:', err && err.message);
      return res.status(500).json(error(500, '登出失败'));
    }
  });

  return router;
}

module.exports = createH5AuthRouter();
module.exports.createH5AuthRouter = createH5AuthRouter;
