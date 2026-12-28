/**
 * HSE-R04-PARALLEL-INTEGRATION-06 WP-E：手机 H5 本地渐进迁移 —— Worker /hse-api/* 只读代理本地原型真实链路测试
 *
 * 真实链路（REAL_HTTP_TO_ISOLATED_PG）：
 *   测试 HTTP 客户端
 *     → 本地 Worker HTTP 服务器（Web Request → grid-mobile-cloudflare/worker/index.js default.fetch(request, env, ctx)）
 *     → /hse-api/* 代理（worker/hseProxy.js）→ 本地后端 Express HTTP 服务器（127.0.0.1:5891 或随机空闲端口）
 *     → /api/mobile/auth/login（H5-GRID-LOGIN-02）/ authMiddleware / mobileAuthGuard / routeRbac / townshipScope / r04Read
 *     → 真实 PostgreSQL 隔离库 test_hse_r04_p06_wpe（断言 current_database()）。
 *
 * 回退通道验证（MOCK_FEISHU_FALLBACK）：
 *   上游超时/连接不可达/502/503/504 场景通过本地受控故障端口真实触发；回退 handler 使用注入的本地只读函数桩
 *   （显式标注 MOCK_FEISHU_FALLBACK=仅本地回退函数桩，不冒充飞书线上验证）。
 *   另测未注入桩时的默认真实回退接线：验证其保留 Worker Session 鉴权、不伪造培训飞书源、零外网请求。
 *
 * 红线：不连接任何非 test_hse_r04_p06_ 库；不访问真实飞书/微信/WxPusher 外网；不触碰 5876；不修改 server/ 代码。
 */
'use strict'

const assert = require('assert')
const http = require('http')
const path = require('path')
const { pathToFileURL } = require('url')
const { createRequire } = require('module')
const serverRequire = createRequire(path.resolve(__dirname, '..', '..', 'server', 'package.json'))

const EXPECTED_DB = process.env.R04_TEST_DB || 'test_hse_r04_p06_wpe'
assert(typeof EXPECTED_DB === 'string' && EXPECTED_DB.startsWith('test_hse_r04_p06_'), '目标库名必须以 test_hse_r04_p06_ 开头: ' + EXPECTED_DB)
assert(!/^(hse_db|ningjin_hse|safety_dashboard)/i.test(EXPECTED_DB), '严禁连接非 test_ 业务库: ' + EXPECTED_DB)

// 必须在 require 任何 server 模块之前注入环境变量（dotenv 不覆盖已存在 process.env）
process.env.NODE_ENV = 'test'
process.env.DB_HOST = '127.0.0.1'
process.env.DB_PORT = '5432'
process.env.DB_USER = 'postgres'
process.env.DB_NAME = EXPECTED_DB
process.env.DB_DATABASE = EXPECTED_DB
process.env.DB_PASSWORD = 'TEST_ONLY_p06e-TEST_ONLY_local-trust-nonempty-placeholder' // validateEnv 要求非空；trust 认证不校验密码
process.env.JWT_SECRET = 'TEST_ONLY_p06e-wpe-local-test-jwt-secret-0123456789abcdef-not-production'
process.env.JWT_REFRESH_SECRET = 'TEST_ONLY_p06e-wpe-local-test-refresh-secret-0123456789abcdef-not-production'
delete process.env.DATABASE_URL
delete process.env.POSTGRES_DB
delete process.env.POSTGRES_PASSWORD
delete process.env.PGHOST
delete process.env.PGPORT
delete process.env.PGUSER
delete process.env.PGPASSWORD
delete process.env.PGDATABASE
delete process.env.WX_MINIPROGRAM_APPID // 固定使用 r03Contracts 默认 APPID，保证前后一致

const express = serverRequire('express')
const bcryptjs = serverRequire('bcryptjs')
const jwt = serverRequire('jsonwebtoken')
const { Pool } = serverRequire('pg')

// 先加载 config/db 并同步断言其 Pool 配置（在任何 SQL 发出前拦截误配）
const { pool: serverPool } = require('../../server/config/db')
assert.strictEqual(serverPool.options.host, '127.0.0.1', 'server Pool host 必须 127.0.0.1')
assert.strictEqual(Number(serverPool.options.port), 5432, 'server Pool port 必须 5432')
assert.strictEqual(serverPool.options.database, EXPECTED_DB, 'server Pool database 必须为隔离测试库')
assert.strictEqual(serverPool.options.user, 'postgres')

const { authMiddleware, requireRole } = require('../../server/middleware/auth')
const { mobileAuthGuard } = require('../../server/middleware/mobileAuth')
const authRouter = require('../../server/routes/auth')
const mobileAuthRouter = require('../../server/routes/mobileAuth')
const r04Read = require('../../server/routes/mobileV1R04Read')
const hseV1AdminRead = require('../../server/routes/hseV1AdminRead')
const { WECHAT_APPID } = require('../../server/constants/r03Contracts')
const logger = require('../../server/utils/logger')

const REPO_ROOT = path.resolve(__dirname, '..', '..')
const WORKER_DIR = path.join(REPO_ROOT, 'grid-mobile-cloudflare', 'worker')
const WORKER_ENTRY_URL = pathToFileURL(path.join(WORKER_DIR, 'index.js')).href
const PAGES_PROXY_URL = pathToFileURL(path.join(REPO_ROOT, 'grid-mobile-cloudflare', 'pages', 'functions', 'hse-api', '[[route]].js')).href

const MOCK_FALLBACK_LABEL = 'MOCK_FEISHU_FALLBACK=仅本地回退函数桩，不冒充飞书线上验证'
const TEST_PASSWORD = 'TEST_ONLY_Aa1!bae9f790aea7d45d'
const PHONES = {
  giBound: '13955060101',
  adminBound: '13955060102',
  viewerBound: '13955060103',
  giNoBind: '13955060104',
}

const results = []
const categoryCounts = {
  REAL_HTTP_TO_ISOLATED_PG: { total: 0, pass: 0 },
  MOCK_FEISHU_FALLBACK: { total: 0, pass: 0 },
}

async function test(category, name, fn) {
  categoryCounts[category].total++
  try {
    await fn()
    results.push(['PASS', category, name])
    categoryCounts[category].pass++
    console.log(`  PASS  [${category}] ${name}`)
  } catch (e) {
    results.push(['FAIL', category, name + ' :: ' + (e && e.message)])
    console.error(`  FAIL  [${category}] ${name}\n        ${(e && e.stack) || e}`)
  }
}

function listenServer(server, preferredPort = 0) {
  return new Promise((resolve, reject) => {
    const tryListen = (port) => {
      const onError = (err) => {
        if (err && err.code === 'EADDRINUSE' && port !== 0) {
          server.removeListener('error', onError)
          tryListen(0)
          return
        }
        reject(err)
      }
      server.once('error', onError)
      server.listen(port, '127.0.0.1', () => {
        server.removeListener('error', onError)
        resolve(server.address().port)
      })
    }
    tryListen(preferredPort)
  })
}

async function closeServer(server) {
  if (!server || !server.listening) return
  if (typeof server.closeAllConnections === 'function') server.closeAllConnections()
  await new Promise((resolve) => server.close(() => resolve()))
}

async function httpJson(base, p, opts = {}) {
  const headers = { Accept: 'application/json', ...(opts.headers || {}) }
  if (opts.token) headers.Authorization = 'Bearer ' + opts.token
  let body
  if (opts.body !== undefined) {
    headers['Content-Type'] = 'application/json'
    body = JSON.stringify(opts.body)
  }
  const controller = new AbortController()
  const t = setTimeout(() => controller.abort(), opts.timeoutMs || 10000)
  try {
    const res = await fetch(base + p, { method: opts.method || 'GET', headers, body, redirect: 'manual', signal: controller.signal })
    const text = await res.text()
    let json = null
    try { json = text ? JSON.parse(text) : null } catch { json = null }
    const hdrs = {}
    res.headers.forEach((v, k) => { hdrs[k.toLowerCase()] = v })
    return { status: res.status, headers: hdrs, text, json }
  } finally {
    clearTimeout(t)
  }
}

async function main() {
  const adminPool = new Pool({ host: '127.0.0.1', port: 5432, user: 'postgres', database: EXPECTED_DB, max: 5 })

  // 外网安全网：任何指向真实飞书/微信/WxPusher 的 fetch 一律拦截并记数，确保本地测试零外网触碰
  const realFetch = globalThis.fetch.bind(globalThis)
  const externalBlocked = []
  globalThis.fetch = function (input, init) {
    const u = typeof input === 'string' ? input : (input && input.url) || ''
    if (/open\.feishu\.cn|api\.weixin\.qq\.com|wxpusher\.zjiecode\.com/i.test(String(u))) {
      externalBlocked.push(String(u))
      return Promise.reject(new Error('BLOCKED_EXTERNAL_NETWORK_IN_LOCAL_TEST'))
    }
    return realFetch(input, init)
  }

  const backendHits = []
  const openedServers = []
  let backendServer = null
  let workerServer = null
  let backendBase = ''
  let workerBase = ''
  let envOverrides = {}
  let workerModule = null
  let pagesRouteModule = null

  // 默认回退桩：所有真实上游链路用例都设置“若意外回退则立刻暴露并计数”的桩
  const fallbackSpy = { calls: [] }
  function makeSpyFallbackHandlers(tag) {
    return {
      'patrol/records': async () => ({
        success: true, code: 'OK', total: 1, has_more: false,
        records: [{ record_id: 'MOCK_FEISHU_FALLBACK_' + tag, note: MOCK_FALLBACK_LABEL }],
      }),
      'training/activities': async () => ({
        ok: true, data: { rows: [{ record_no: 'MOCK_FEISHU_FALLBACK_TRAIN_' + tag, remark: MOCK_FALLBACK_LABEL }] },
      }),
    }
  }

  async function cleanupSeed() {
    const phoneList = Object.values(PHONES)
    const safe = async (sql, params = []) => {
      try { await adminPool.query(sql, params) } catch (e) { console.warn('[cleanup warn]', e.message) }
    }
    await safe("DELETE FROM sys_operation_log WHERE username LIKE 'wp6e_%'")
    await safe("DELETE FROM login_attempts WHERE username LIKE 'wp6e_%' OR username = ANY($1)", [phoneList])
    await safe("DELETE FROM token_blacklist WHERE user_id IN (SELECT id FROM users WHERE username LIKE 'wp6e_%')")
    await safe("DELETE FROM wechat_user_bindings WHERE user_id IN (SELECT id FROM users WHERE username LIKE 'wp6e_%') OR openid LIKE 'wp6e-openid-%'")
    await safe("DELETE FROM r04_grid_inspection_records WHERE client_request_id LIKE 'wp6e_%'")
    await safe("DELETE FROM training_activity_records WHERE client_request_id LIKE 'wp6e_%' OR record_no LIKE 'P06E-%'")
    await safe("DELETE FROM users WHERE username LIKE 'wp6e_%'")
    await safe("DELETE FROM employee WHERE employee_code LIKE 'TEST_P06E_%'")
  }

  try {
    console.log('=== HSE-R04-P06 WP-E H5 /hse-api 本地代理原型测试 ===')
    console.log('TARGET_DB=' + EXPECTED_DB + '  NODE=' + process.version)

    await test('REAL_HTTP_TO_ISOLATED_PG', 'WE-00 隔离库身份断言：adminPool 与 server/config/db pool 的 current_database() 均为专属测试库', async () => {
      const r1 = await adminPool.query('SELECT current_database() AS db, inet_server_addr()::text AS ip')
      assert.strictEqual(r1.rows[0].db, EXPECTED_DB)
      assert(r1.rows[0].db.startsWith('test_hse_r04_p06_'))
      const r2 = await serverPool.query('SELECT current_database() AS db')
      assert.strictEqual(r2.rows[0].db, EXPECTED_DB)
      assert(r2.rows[0].db.startsWith('test_hse_r04_p06_'))
    })

    // —— Seed（幂等：先清理自有前缀残留，再插入）——
    await cleanupSeed()
    // 确认测试手机号未被其他既有账号占用（避免 H5-GRID-LOGIN-02 多命中 fail-closed）
    const phoneClash = await adminPool.query('SELECT id, username FROM users WHERE phone = ANY($1)', [Object.values(PHONES)])
    assert.strictEqual(phoneClash.rows.length, 0, '测试手机号被既有账号占用，终止以防误测: ' + JSON.stringify(phoneClash.rows))

    const empA = Number((await adminPool.query("INSERT INTO employee (employee_code, name, department) VALUES ('TEST_P06E_A','P06E网格长甲','P06E测试部') RETURNING id")).rows[0].id)
    const empB = Number((await adminPool.query("INSERT INTO employee (employee_code, name, department) VALUES ('TEST_P06E_B','P06E员工乙','P06E测试部') RETURNING id")).rows[0].id)
    const pwdHash = bcryptjs.hashSync(TEST_PASSWORD, 10)

    async function insertUser(key, username, role, phone, empId, realName) {
      const r = await adminPool.query(
        'INSERT INTO users (username, password_hash, role, real_name, phone, employee_id, is_active) VALUES ($1,$2,$3,$4,$5,$6,true) RETURNING id',
        [username, pwdHash, role, realName, phone, empId],
      )
      return Number(r.rows[0].id)
    }
    const userIds = {}
    userIds.giBound = await insertUser('giBound', 'wp6e_gi_bound', 'grid_inspector', PHONES.giBound, empA, 'P06E网格长甲')
    userIds.adminBound = await insertUser('adminBound', 'wp6e_admin_bound', 'admin', PHONES.adminBound, empA, 'P06E管理员')
    userIds.viewerBound = await insertUser('viewerBound', 'wp6e_viewer_bound', 'viewer', PHONES.viewerBound, empA, 'P06E只读访客')
    userIds.giNoBind = await insertUser('giNoBind', 'wp6e_gi_nobind', 'grid_inspector', PHONES.giNoBind, empB, 'P06E无绑定员工')

    // active 微信绑定：仅给 giBound / adminBound / viewerBound 绑定（giNoBind 刻意无绑定，验证真实边界）
    for (const key of ['giBound', 'adminBound', 'viewerBound']) {
      const empId = key === 'giNoBind' ? empB : empA
      await adminPool.query(
        `INSERT INTO wechat_user_bindings (appid, openid, user_id, employee_id, bind_status, bind_method, bound_at, last_login_at)
         VALUES ($1,$2,$3,$4,'active','admin_manual', now() - interval '1 hour', now())`,
        [WECHAT_APPID, 'wp6e-openid-' + key, userIds[key], empId],
      )
    }

    await adminPool.query(
      `INSERT INTO r04_grid_inspection_records (client_request_id, township_code, inspector_employee_id, inspected_at, content) VALUES
       ('wp6e_patrol_a1', 'TX001', $1, now() - interval '10 minutes', 'TEST_P06E_甲巡查记录V1'),
       ('wp6e_patrol_b1', 'TX002', $2, now() - interval '5 minutes', 'TEST_P06E_乙巡查记录B1')`,
      [empA, empB],
    )
    await adminPool.query(
      `INSERT INTO training_activity_records
       (client_request_id, record_no, batch_no, activity_kind, state_code, town, month, train_date, submitter_user_id, submitter_employee_id, submitter_name, submitter_dept, submitter_role_label, subject_employee_id, subject_code_snapshot, subject_name_snapshot, review_status, record_status, version, sync_revision)
       VALUES
       ('wp6e_act_weekly', 'P06E-WEEKLY-001', 'P06E-B1', 'weekly_meeting', 'uploaded', 'TX001', '2026-12', '2026-12-20', $1, $2, 'P06E网格长甲', 'P06E测试部', 'submitter', $2, 'TEST_P06E_A', 'TEST_P06E_周例会主题', 'pending', 'active', 1, 1),
       ('wp6e_act_sancha', 'P06E-SANCHA-001', 'P06E-B2', 'driver_three_check', 'uploaded', 'TX001', '2026-12', '2026-12-21', $1, $2, 'P06E网格长甲', 'P06E测试部', 'submitter', $2, 'TEST_P06E_A', 'TEST_P06E_三检主题', 'pending', 'active', 1, 1)`,
      [userIds.giBound, empA],
    )

    // —— 轻量真实后端 Express 子应用（挂载路径与中间件链对齐 server/app.js）——
    const app = express()
    app.use(express.json({ limit: '1mb' }))
    app.use((req, _res, next) => {
      backendHits.push({ method: req.method, url: req.originalUrl, path: req.path, hasAuth: Boolean(req.headers.authorization) })
      next()
    })
    app.use('/api', authMiddleware) // 与 server/app.js 第 253 行一致
    app.use('/api/auth', authRouter) // PC 登录对照（内部 req.path=/auth/login 公开）
    app.use('/api/mobile/auth', mobileAuthRouter) // H5-GRID-LOGIN-02 手机号+密码登录
    app.use('/api/mobile/v1', mobileAuthGuard, r04Read) // mobileV1 核心守卫 + R04 只读（不挂任何写路由）
    app.use('/api/hse/v1', requireRole('admin', 'hse_manager'), hseV1AdminRead) // 与 app.js 第 436 行同构，用于边界对照
    app.use((err, _req, res, _next) => { res.status(500).json({ ok: false, errorCode: 'TEST_APP_ERROR', message: String(err && err.message || err) }) })

    backendServer = http.createServer(app)
    openedServers.push(backendServer)
    const backendPort = await listenServer(backendServer, 5891) // 优先 5891，占用时回退随机空闲端口
    backendBase = 'http://127.0.0.1:' + backendPort
    console.log('BACKEND_LISTEN=' + backendBase + ' (隔离测试 API)')

    // —— 动态加载 ESM Worker（worker/package.json type=module）——
    workerModule = await import(WORKER_ENTRY_URL)
    pagesRouteModule = await import(PAGES_PROXY_URL)
    const workerDefault = workerModule.default

    // —— 本地 Worker HTTP 服务器：Node HTTP req → Web Request → worker.fetch(request, env, ctx) → Web Response → Node HTTP res ——
    workerServer = http.createServer(async (req, res) => {
      try {
        const chunks = []
        for await (const chunk of req) chunks.push(chunk)
        const bodyBuf = Buffer.concat(chunks)
        const headers = new Headers()
        for (const [k, v] of Object.entries(req.headers)) {
          if (v !== undefined) headers.set(k, Array.isArray(v) ? v.join(', ') : v)
        }
        const port = workerServer.address().port
        const wReq = new Request('http://127.0.0.1:' + port + req.url, {
          method: req.method,
          headers,
          body: (req.method === 'GET' || req.method === 'HEAD') ? undefined : bodyBuf,
        })
        const env = {
          CF_ALLOWED_ORIGINS: 'http://pages.local,https://grid-mobile-cloudflare.pages.dev',
          WORKER_SESSION_SECRET: 'TEST_ONLY_Aa1!9befe8743b70d5447c6da6a97221532b1a75a',
          MOBILE_LOGIN_ENABLED: 'true',
          MOBILE_SESSION_TTL_SECONDS: '7200',
          ...envOverrides,
        }
        const ctx = { waitUntil(p) { return p }, passThroughOnException() {} }
        const wRes = await workerDefault.fetch(wReq, env, ctx)
        const outHeaders = {}
        wRes.headers.forEach((v, k) => { if (k.toLowerCase() !== 'content-length') outHeaders[k] = v })
        const buf = Buffer.from(await wRes.arrayBuffer())
        res.writeHead(wRes.status, outHeaders)
        res.end(buf)
      } catch (e) {
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' })
        res.end(JSON.stringify({ ok: false, errorCode: 'LOCAL_WORKER_HARNESS_ERROR', message: String(e && e.message || e) }))
      }
    })
    openedServers.push(workerServer)
    const workerPort = await listenServer(workerServer, 0)
    workerBase = 'http://127.0.0.1:' + workerPort
    console.log('WORKER_LISTEN=' + workerBase + ' (本地 Worker fetch 原型)')

    const tokens = {}
    await test('REAL_HTTP_TO_ISOLATED_PG', 'WE-01 真实 H5-GRID-LOGIN-02 手机号+密码登录签发后端 JWT（bcrypt 校验，claims 无 employeeId）', async () => {
      for (const [key, phone] of Object.entries(PHONES)) {
        const r = await httpJson(backendBase, '/api/mobile/auth/login', { method: 'POST', body: { phone, password: TEST_PASSWORD } })
        assert.strictEqual(r.status, 200, key + ' 登录失败: ' + JSON.stringify(r.json))
        assert(r.json && r.json.data && typeof r.json.data.token === 'string')
        assert(r.json.data.employeeCode && r.json.data.employeeCode.startsWith('TEST_P06E_'), '登录响应应带 employeeCode')
        const decoded = jwt.decode(r.json.data.token)
        assert(decoded && decoded.type === 'access' && decoded.jti, '应为后端 access token 且含 jti')
        assert.strictEqual(Number(decoded.id), userIds[key])
        assert.strictEqual(decoded.role, r.json.data.user.role)
        assert(!('employeeId' in decoded) && !('employee_id' in decoded) && !('employee_id' in r.json.data), 'JWT 内不携带 employeeId')
        tokens[key] = r.json.data.token
      }
      // 对照 PC /api/auth/login 同一 JWT 体系
      const pc = await httpJson(backendBase, '/api/auth/login', { method: 'POST', body: { username: 'wp6e_gi_bound', password: TEST_PASSWORD } })
      assert.strictEqual(pc.status, 200)
      assert(jwt.decode(pc.json.data.token).type === 'access')
    })

    await test('REAL_HTTP_TO_ISOLATED_PG', 'WE-02 原型服务器启动与默认安全开关：未设 HSE_API_BASE_URL 时 /hse-api/* 保持原 404，原飞书路由行为不变', async () => {
      envOverrides = {}
      const r = await httpJson(workerBase, '/hse-api/patrol/records', { token: tokens.giBound })
      assert.strictEqual(r.status, 404)
      assert(r.json && r.json.code === 'NOT_FOUND', '未启用代理时应走原 Worker unknown route 404')
      assert.strictEqual(r.headers['x-data-source'], undefined)

      // 原路由仍走原 handler（未携带 Worker Session → 原 handleMobileMe 401）
      const orig = await httpJson(workerBase, '/api/mobile/me', { token: tokens.giBound })
      assert.strictEqual(orig.status, 401)
      assert(orig.json && orig.json.code === 'UNAUTHORIZED')
      assert.strictEqual(orig.headers['x-data-source'], undefined)

      // 显式关闭开关 HSE_PROXY_ENABLED=false 即便配了基址也不启用
      envOverrides = { HSE_API_BASE_URL: backendBase, HSE_PROXY_ENABLED: 'false' }
      const r2 = await httpJson(workerBase, '/hse-api/patrol/records', { token: tokens.giBound })
      assert.strictEqual(r2.status, 404)
      assert(r2.json && r2.json.code === 'NOT_FOUND')
      envOverrides = { HSE_PROXY_ENABLED: 'true', HSE_API_BASE_URL: backendBase, HSE_PROXY_TIMEOUT_MS: '3000' }
    })

    // 以下真实上游用例默认注入 spy 回退桩：一旦正常链路误触发飞书回退，会返回桩标记并被断言拦截
    const defaultSpyHandlers = {
      'patrol/records': async () => { fallbackSpy.calls.push({ key: 'patrol/records', unexpected: true }); return { success: true, records: [] } },
      'training/activities': async () => { fallbackSpy.calls.push({ key: 'training/activities', unexpected: true }); return { ok: true, data: { rows: [] } } },
    }
    function useSpyEnv(extra = {}) {
      envOverrides = {
        HSE_PROXY_ENABLED: 'true',
        HSE_API_BASE_URL: backendBase,
        HSE_PROXY_TIMEOUT_MS: '3000',
        HSE_PROXY_FALLBACK_TO_FEISHU: 'true',
        HSE_PROXY_FALLBACK_HANDLERS: defaultSpyHandlers,
        ...extra,
      }
    }

    await test('REAL_HTTP_TO_ISOLATED_PG', 'WE-03 经 Worker /hse-api/patrol/records 带真实 JWT 返回 200，数据来自隔离 PG 且 SELF 范围正确', async () => {
      fallbackSpy.calls.length = 0
      useSpyEnv()
      const beforeHits = backendHits.length
      const r = await httpJson(workerBase, '/hse-api/patrol/records?page=1&pageSize=20', { token: tokens.giBound })
      assert.strictEqual(r.status, 200, JSON.stringify(r.json))
      assert(r.json && r.json.ok === true && Array.isArray(r.json.data.rows))
      assert(r.json.data.rows.some((x) => x.client_request_id === 'wp6e_patrol_a1' && x.content === 'TEST_P06E_甲巡查记录V1'), '应含本人 PG 巡查行')
      assert(!r.json.data.rows.some((x) => x.client_request_id === 'wp6e_patrol_b1'), '非特权角色 SELF 范围不得带出 empB 行')
      assert.strictEqual(r.headers['x-data-source'], 'hse-api')
      assert.strictEqual(r.headers['cache-control'], 'no-store')
      assert.strictEqual(fallbackSpy.calls.length, 0, '上游正常时严禁走飞书回退')
      assert(backendHits.length === beforeHits + 1, '后端应恰好被命中 1 次')
    })

    await test('REAL_HTTP_TO_ISOLATED_PG', 'WE-04 非静态数据证明：修改隔离 PG 中测试行后再次经 Worker 查询立即变化（且无缓存）', async () => {
      useSpyEnv()
      await adminPool.query("UPDATE r04_grid_inspection_records SET content='TEST_P06E_甲巡查记录V2_实时改库' WHERE client_request_id='wp6e_patrol_a1'")
      const r = await httpJson(workerBase, '/hse-api/patrol/records', { token: tokens.giBound, headers: { 'Cache-Control': 'no-cache' } })
      assert.strictEqual(r.status, 200)
      const row = r.json.data.rows.find((x) => x.client_request_id === 'wp6e_patrol_a1')
      assert(row && row.content === 'TEST_P06E_甲巡查记录V2_实时改库', '必须立即读到 PG 最新值，证明非静态/未缓存')
      assert.strictEqual(fallbackSpy.calls.length, 0)
    })

    await test('REAL_HTTP_TO_ISOLATED_PG', 'WE-05 查询参数白名单转发与安全编码：白名单参数生效、非白名单参数被剥离、非特权伪造 townshipCode 被上游忽略', async () => {
      useSpyEnv()
      // admin 特权：townshipCode=TX002 生效，能看到 TX002 行
      backendHits.length = 0
      const rAdmin = await httpJson(workerBase, '/hse-api/patrol/records?townshipCode=TX002&page=1&pageSize=5&evil=drop&offset=999&limit=999', { token: tokens.adminBound })
      assert.strictEqual(rAdmin.status, 200)
      assert(rAdmin.json.data.rows.some((x) => x.client_request_id === 'wp6e_patrol_b1'), 'admin 显式 townshipCode=TX002 应过滤出 TX002 行')
      assert(rAdmin.json.data.rows.every((x) => x.township_code === 'TX002'))
      assert(rAdmin.json.data.pageSize === 5, '白名单 pageSize 应转发')
      const upHit = backendHits.find((h) => h.url.startsWith('/api/mobile/v1/patrol/records'))
      assert(upHit, '上游应收到 patrol/records 请求')
      const u = new URL('http://x' + upHit.url)
      assert(!u.searchParams.has('evil') && !u.searchParams.has('offset') && !u.searchParams.has('limit'), '非白名单查询参数必须剥离: ' + upHit.url)
      assert.strictEqual(u.searchParams.get('townshipCode'), 'TX002')

      // 非特权 grid_inspector 伪造 townshipCode=TX002 → 上游 townshipScope 强制 SELF，仍无 empB 行
      const rGi = await httpJson(workerBase, '/hse-api/patrol/records?townshipCode=TX002', { token: tokens.giBound })
      assert.strictEqual(rGi.status, 200)
      assert(!rGi.json.data.rows.some((x) => Number(x.inspector_employee_id) === Number(empB)), '非特权伪造 townshipCode 不得越权')
      assert.strictEqual(fallbackSpy.calls.length, 0)
    })

    await test('REAL_HTTP_TO_ISOLATED_PG', 'WE-06 培训活动 /hse-api/training/activities 返回 200 真实 PG 数据，kind 白名单与双向映射正确', async () => {
      fallbackSpy.calls.length = 0
      useSpyEnv()
      const r1 = await httpJson(workerBase, '/hse-api/training/activities?kind=weekly_meeting&page=1&pageSize=50', { token: tokens.giBound })
      assert.strictEqual(r1.status, 200, JSON.stringify(r1.json))
      assert(r1.json.ok && Array.isArray(r1.json.data.rows))
      assert(r1.json.data.rows.some((x) => x.record_no === 'P06E-WEEKLY-001' && x.kind === 'weekly_meeting'), '应含周例会行')
      assert(!r1.json.data.rows.some((x) => x.record_no === 'P06E-SANCHA-001'), 'kind=weekly_meeting 不应带出三检')

      const r2 = await httpJson(workerBase, '/hse-api/training/activities?kind=sancha&page=1&pageSize=50', { token: tokens.giBound })
      assert.strictEqual(r2.status, 200)
      const sRow = r2.json.data.rows.find((x) => x.record_no === 'P06E-SANCHA-001')
      assert(sRow && sRow.kind === 'sancha' && sRow.activity_kind === 'driver_three_check', 'sancha ↔ driver_three_check 映射正确: ' + JSON.stringify(sRow))
      assert.strictEqual(fallbackSpy.calls.length, 0)
      assert.strictEqual(r2.headers['x-data-source'], 'hse-api')
    })

    await test('REAL_HTTP_TO_ISOLATED_PG', 'WE-07 无 token / 空 Bearer / 非 Bearer scheme → 本地 401，上游未被打到、回退不触发', async () => {
      useSpyEnv()
      backendHits.length = 0
      const r1 = await httpJson(workerBase, '/hse-api/patrol/records')
      const r2 = await httpJson(workerBase, '/hse-api/training/activities', { headers: { Authorization: 'Bearer ' } })
      const r3 = await httpJson(workerBase, '/hse-api/patrol/records', { headers: { Authorization: 'Basic dGVzdDp0ZXN0' } })
      for (const r of [r1, r2, r3]) {
        assert.strictEqual(r.status, 401)
        assert.strictEqual(r.headers['x-data-source'], 'worker-proxy')
        assert(r.json && r.json.errorCode === 'BEARER_TOKEN_REQUIRED')
      }
      assert.strictEqual(backendHits.length, 0, '无 token 时代理不得向统一底座发出任何请求')
      assert.strictEqual(fallbackSpy.calls.length, 0)
    })

    await test('REAL_HTTP_TO_ISOLATED_PG', 'WE-08 真实边界：H5 用户无 active 微信绑定时，即便持 H5-GRID-LOGIN-02 真实后端 JWT 也被 mobileAuthGuard 401 拒绝（且不回退）', async () => {
      useSpyEnv()
      backendHits.length = 0
      const r1 = await httpJson(workerBase, '/hse-api/patrol/records', { token: tokens.giNoBind })
      const r2 = await httpJson(workerBase, '/hse-api/training/activities', { token: tokens.giNoBind })
      for (const r of [r1, r2]) {
        assert.strictEqual(r.status, 401, '无绑定应 401: ' + JSON.stringify(r.json))
        assert.strictEqual(r.json.errorCode, 'WECHAT_BINDING_REQUIRED', '应由 mobileAuthGuard 返回 WECHAT_BINDING_REQUIRED')
        assert.strictEqual(r.headers['x-data-source'], 'hse-api')
        assert(r.json.source !== 'feishu_fallback')
      }
      assert(backendHits.length === 2, '401 来自真实上游 mobileAuthGuard（后端被命中 2 次）')
      assert.strictEqual(fallbackSpy.calls.length, 0, '401 权限/认证拒绝严禁降级回退飞书')
    })

    await test('REAL_HTTP_TO_ISOLATED_PG', 'WE-09 真实边界：H5 现有 Worker Session JWT（WORKER_SESSION_SECRET 自签）透传至统一底座被 401 拒绝且不回退', async () => {
      useSpyEnv()
      const workerSecret = 'p06e-local-worker-session-secret-32bytes-min-abcdef'
      const nowSec = Math.floor(Date.now() / 1000)
      const workerSessionToken = await workerModule.signJwtHs256({
        iss: 'hse-worker-mobile', aud: 'hse-mobile-h5',
        sub: PHONES.giBound, name: 'P06E网格长甲', role: '管理员', pwd: 1,
        iat: nowSec, exp: nowSec + 3600,
      }, workerSecret)
      const r = await httpJson(workerBase, '/hse-api/patrol/records', { token: workerSessionToken })
      assert.strictEqual(r.status, 401, 'Worker Session JWT 不能被后端 JWT_SECRET 体系接受')
      assert.strictEqual(r.headers['x-data-source'], 'hse-api')
      assert.strictEqual(fallbackSpy.calls.length, 0)
    })

    await test('REAL_HTTP_TO_ISOLATED_PG', 'WE-10 越权角色 403 原样透传且不触发飞书回退；/api/hse/v1 仅限 admin/hse_manager 的边界对照', async () => {
      useSpyEnv()
      backendHits.length = 0
      // viewer 有 active 绑定 → 过 mobileAuthGuard，但被 routeRbac 拒绝 403 ROLE_NOT_PERMITTED
      const rViewer = await httpJson(workerBase, '/hse-api/patrol/records', { token: tokens.viewerBound })
      assert.strictEqual(rViewer.status, 403)
      assert(rViewer.json && rViewer.json.ok === false && rViewer.json.errorCode === 'ROLE_NOT_PERMITTED', JSON.stringify(rViewer.json))
      assert.strictEqual(rViewer.headers['x-data-source'], 'hse-api')
      assert.strictEqual(fallbackSpy.calls.length, 0, '403 越权拒绝绝不回退飞书')

      // /api/hse/v1 边界：grid_inspector 403，admin 200（但 /api/hse/v1 根本没有 /patrol/records → admin 也是 404）
      const directGi = await httpJson(backendBase, '/api/hse/v1/training/activities', { token: tokens.giBound })
      assert.strictEqual(directGi.status, 403)
      const directAdminTrain = await httpJson(backendBase, '/api/hse/v1/training/activities', { token: tokens.adminBound })
      assert.strictEqual(directAdminTrain.status, 200)
      // P06 集成状态演进：WP-E 分支基线时 /api/hse/v1/patrol/records 未挂载(404)，集成 WP-C 后已挂载且仍限 admin/hse_manager
      const directAdminPatrol = await httpJson(backendBase, '/api/hse/v1/patrol/records', { token: tokens.adminBound })
      assert.strictEqual(directAdminPatrol.status, 200, '/api/hse/v1 巡查列表端点经 WP-C 集成后对 admin 开放只读 200')
      const directGiPatrolAdmin = await httpJson(backendBase, '/api/hse/v1/patrol/records', { token: tokens.giBound })
      assert.strictEqual(directGiPatrolAdmin.status, 403, '普通角色访问 /api/hse/v1/patrol/records 仍须 403')
      assert.strictEqual(fallbackSpy.calls.length, 0)
    })

    await test('REAL_HTTP_TO_ISOLATED_PG', 'WE-11 非白名单路径拒绝（含隐患 /hse-api/hazard/list 与路径穿越变形）→ 404，不打上游、不回退', async () => {
      useSpyEnv()
      backendHits.length = 0
      fallbackSpy.calls.length = 0
      // 注：R05 起 /hse-api/patrol/records/:id(digits) 已登记 PUT 参数路由（WORKER_PROXY_ALLOWED_ROUTES），
      // R06 WP-C 起 /hse-api/me 亦已纳入 GET 白名单；
      // 非数字段 /patrol/records/abc、超段 /patrol/records/123/extra 与未登记子路径 /me/extra 仍须本地 404。
      for (const p of ['/hse-api/hazard/list', '/hse-api/hazard/1', '/hse-api/three-violations', '/hse-api/me/extra', '/hse-api/admin/users', '/hse-api', '/hse-api/patrol/records/abc', '/hse-api/patrol/records/123/extra', '/hse-api//patrol/records']) {
        const r = await httpJson(workerBase, p, { token: tokens.adminBound })
        assert.strictEqual(r.status, 404, p + ' 应返回 404，实际 ' + r.status)
        assert(r.json && r.json.errorCode === 'ROUTE_NOT_WHITELISTED', p + ' 应由本地白名单拒绝: ' + JSON.stringify(r.json))
        assert.strictEqual(r.headers['x-data-source'], 'worker-proxy')
      }
      // 已登记参数路由对未开放方法返回 405（含 Allow 头）且不触达上游
      const wrongMethod = await httpJson(workerBase, '/hse-api/patrol/records/123', { method: 'GET', token: tokens.adminBound })
      assert.strictEqual(wrongMethod.status, 405)
      assert(wrongMethod.json && wrongMethod.json.errorCode === 'METHOD_NOT_ALLOWED')
      assert(wrongMethod.headers.allow && wrongMethod.headers.allow.includes('PUT'))
      assert.strictEqual(wrongMethod.headers['x-data-source'], 'worker-proxy')
      assert.strictEqual(backendHits.length, 0, '非白名单路径/方法不得触达上游后端')
      assert.strictEqual(fallbackSpy.calls.length, 0)
    })

    await test('REAL_HTTP_TO_ISOLATED_PG', 'WE-12 未开放写方法拒绝 405（含 PATCH/DELETE 伪造字段），白名单 POST 透传后端且 PG 数据不被测试伪造字段篡改', async () => {
      useSpyEnv()
      backendHits.length = 0
      fallbackSpy.calls.length = 0
      const beforeRow = (await adminPool.query("SELECT content FROM r04_grid_inspection_records WHERE client_request_id='wp6e_patrol_a1'")).rows[0].content
      // PATCH/DELETE 未在 /patrol/records 白名单开放 → 本地 405；PUT 未在 /training/activities 开放 → 本地 405
      const forbiddenMethods = [
        { method: 'PATCH', path: '/hse-api/patrol/records', allow: 'GET' },
        { method: 'DELETE', path: '/hse-api/patrol/records', allow: 'GET' },
        { method: 'PUT', path: '/hse-api/training/activities', allow: 'GET' },
        { method: 'DELETE', path: '/hse-api/training/activities', allow: 'GET' },
      ]
      for (const m of forbiddenMethods) {
        const r = await httpJson(workerBase, m.path, {
          method: m.method, token: tokens.adminBound, body: { content: 'HACKED', inspector_employee_id: empB, page: 1 },
        })
        assert.strictEqual(r.status, 405, m.method + ' ' + m.path + ' 应 405')
        assert(r.headers.allow && r.headers.allow.includes(m.allow), 'Allow 头应含 ' + m.allow)
        assert.strictEqual(r.headers['x-data-source'], 'worker-proxy')
      }
      assert.strictEqual(backendHits.length, 0, '本地 405 写方法不得触达后端')
      // POST /patrol/records 自 R05 起列入 STATIC_ROUTES 白名单：代理透传给后端裁决（本测试后端仅挂只读路由，返回 404），绝不回退飞书
      const postRes = await httpJson(workerBase, '/hse-api/patrol/records', {
        method: 'POST', token: tokens.adminBound, body: { content: 'HACKED', inspector_employee_id: empB },
      })
      assert.strictEqual(postRes.headers['x-data-source'], 'hse-api', '白名单 POST 应由后端裁决而非 Worker 本地 405: ' + JSON.stringify(postRes.json))
      assert.strictEqual(backendHits.filter((h) => h.method === 'POST').length, 1, '白名单 POST 真实透传到后端一次')
      const afterRow = (await adminPool.query("SELECT content FROM r04_grid_inspection_records WHERE client_request_id='wp6e_patrol_a1'")).rows[0].content
      assert.strictEqual(afterRow, beforeRow, 'PG 测试数据未被修改')
      assert.strictEqual(fallbackSpy.calls.length, 0)
    })

    await test('REAL_HTTP_TO_ISOLATED_PG', 'WE-13 上游 400 业务错误 {ok:false,errorCode} 原样透传（body 与直连上游逐字节一致），不触发回退', async () => {
      useSpyEnv()
      fallbackSpy.calls.length = 0
      for (const p of ['/hse-api/training/activities?kind=bogus_kind', '/hse-api/patrol/records?from=not-a-date']) {
        const directUpstream = await httpJson(backendBase, p.replace('/hse-api/', '/api/mobile/v1/'), { token: tokens.giBound })
        const viaProxy = await httpJson(workerBase, p, { token: tokens.giBound })
        assert(directUpstream.status === 400, '直连上游应为 400: ' + JSON.stringify(directUpstream.json))
        assert.strictEqual(viaProxy.status, directUpstream.status)
        assert.deepStrictEqual(viaProxy.json, directUpstream.json, '错误响应 body 应与上游完全一致（保留 {ok:false,errorCode}）')
        assert(viaProxy.json && viaProxy.json.ok === false && Boolean(viaProxy.json.errorCode))
        assert.strictEqual(viaProxy.headers['x-data-source'], 'hse-api')
      }
      assert.strictEqual(fallbackSpy.calls.length, 0)
    })

    await test('REAL_HTTP_TO_ISOLATED_PG', 'WE-14 CORS 预检与白名单 Origin：OPTIONS 204 返回 ACAO 与 Authorization 允许头，非法 Origin 不放行', async () => {
      useSpyEnv()
      backendHits.length = 0
      const pre = await httpJson(workerBase, '/hse-api/patrol/records', { method: 'OPTIONS', headers: { Origin: 'http://pages.local', 'Access-Control-Request-Method': 'GET', 'Access-Control-Request-Headers': 'authorization' } })
      assert.strictEqual(pre.status, 204)
      assert.strictEqual(pre.headers['access-control-allow-origin'], 'http://pages.local')
      assert((pre.headers['access-control-allow-headers'] || '').toLowerCase().includes('authorization'))

      const okOrigin = await httpJson(workerBase, '/hse-api/training/activities?page=1', { token: tokens.giBound, headers: { Origin: 'http://pages.local' } })
      assert.strictEqual(okOrigin.status, 200)
      assert.strictEqual(okOrigin.headers['access-control-allow-origin'], 'http://pages.local')
      assert((okOrigin.headers['access-control-expose-headers'] || '').includes('X-Data-Source'))

      const badOrigin = await httpJson(workerBase, '/hse-api/patrol/records', { token: tokens.giBound, headers: { Origin: 'https://evil.example.com' } })
      assert.strictEqual(badOrigin.status, 200)
      assert.strictEqual(badOrigin.headers['access-control-allow-origin'], undefined, '非白名单 Origin 不得下发 ACAO')
      assert.strictEqual(backendHits.filter((h) => h.method === 'OPTIONS').length, 0)
    })

    await test('REAL_HTTP_TO_ISOLATED_PG', 'WE-15 Pages Function /hse-api/* 同源反代链路真实连通（proxyToWorker 透传 Authorization 与 no-store 到本地 Worker）', async () => {
      useSpyEnv()
      const res = await pagesRouteModule.onRequest({
        request: new Request('http://pages.local/hse-api/training/activities?kind=weekly_meeting&pageSize=5', {
          method: 'GET',
          headers: { Authorization: 'Bearer ' + tokens.giBound, Accept: 'application/json', Origin: 'http://pages.local' },
        }),
        env: { WORKER_ORIGIN: workerBase },
      })
      const body = await res.json()
      assert.strictEqual(res.status, 200, JSON.stringify(body))
      assert(body.ok && body.data.rows.some((x) => x.record_no === 'P06E-WEEKLY-001'))
      assert.strictEqual(res.headers.get('cache-control'), 'no-store')
      assert.strictEqual(fallbackSpy.calls.length, 0)
    })

    // ================= MOCK_FEISHU_FALLBACK 回退通道测试（本地受控上游故障 + 本地回退函数桩）=================
    console.log('  --- 以下用例进入 MOCK_FEISHU_FALLBACK（回退函数为本地桩，非飞书线上验证）---')

    // 受控慢上游：超过代理 timeoutMs 才回包（客户端断开后立即清理自身 timer）
    const slowServer = http.createServer((req, res) => {
      const t = setTimeout(() => {
        if (!res.writableEnded && !res.destroyed) {
          res.writeHead(200, { 'Content-Type': 'application/json' })
          res.end(JSON.stringify({ ok: true, data: { rows: [{ content: 'SHOULD_NEVER_REACH_CALLER_LATE_PG' }] } })) // 超时后不应到达
        }
      }, 5000)
      req.on('close', () => clearTimeout(t))
      res.on('close', () => clearTimeout(t))
    })
    openedServers.push(slowServer)
    const slowPort = await listenServer(slowServer, 0)

    await test('MOCK_FEISHU_FALLBACK', 'WE-16 上游超时（300ms 超时 vs 5s 慢上游）触发飞书回退，标记 header/body 且不采用迟到的上游数据', async () => {
      const patrolStub = makeSpyFallbackHandlers('TIMEOUT')['patrol/records']
      let stubCalls = 0
      envOverrides = {
        HSE_PROXY_ENABLED: 'true',
        HSE_API_BASE_URL: 'http://127.0.0.1:' + slowPort,
        HSE_PROXY_TIMEOUT_MS: '300',
        HSE_PROXY_FALLBACK_TO_FEISHU: 'true',
        HSE_PROXY_FALLBACK_HANDLERS: {
          'patrol/records': async (req, e, c, info) => { stubCalls++; return patrolStub(req, e, c, info) },
        },
      }
      const t0 = Date.now()
      const r = await httpJson(workerBase, '/hse-api/patrol/records', { token: tokens.giBound })
      const elapsed = Date.now() - t0
      assert(elapsed < 2000, '应在短超时后快速返回，实际耗时 ' + elapsed + 'ms')
      assert.strictEqual(r.status, 200)
      assert.strictEqual(r.headers['x-data-source'], 'feishu-fallback')
      assert(r.headers['x-fallback-reason'] === 'UPSTREAM_TIMEOUT')
      assert(r.json && r.json.source === 'feishu_fallback', JSON.stringify(r.json))
      assert(r.json.proxyFallback && r.json.proxyFallback.reason === 'UPSTREAM_TIMEOUT')
      assert(r.json.records && r.json.records[0].record_id === 'MOCK_FEISHU_FALLBACK_TIMEOUT')
      assert(!r.text.includes('SHOULD_NEVER_REACH_CALLER_LATE_PG'))
      assert.strictEqual(stubCalls, 1)
      console.log(`        [${MOCK_FALLBACK_LABEL}; elapsed=${elapsed}ms]`)
    })

    // 获取一个确定已关闭的本地端口（绑定随机端口后立刻关闭，后续连接必 ECONNREFUSED）
    const tempSrv = http.createServer()
    const closedPort = await listenServer(tempSrv, 0)
    await closeServer(tempSrv)

    await test('MOCK_FEISHU_FALLBACK', 'WE-17 上游网络不可达（ECONNREFUSED）时巡查与培训两条路由均保留飞书回退通道并带 source 标记', async () => {
      const stubs = makeSpyFallbackHandlers('UNREACHABLE')
      const seen = []
      envOverrides = {
        HSE_PROXY_ENABLED: 'true',
        HSE_API_BASE_URL: 'http://127.0.0.1:' + closedPort,
        HSE_PROXY_TIMEOUT_MS: '1500',
        HSE_PROXY_FALLBACK_TO_FEISHU: 'true',
        HSE_PROXY_FALLBACK_HANDLERS: {
          'patrol/records': async (req, e, c, info) => { seen.push(info); return stubs['patrol/records']() },
          'training/activities': async (req, e, c, info) => { seen.push(info); return stubs['training/activities']() },
        },
      }
      const r1 = await httpJson(workerBase, '/hse-api/patrol/records', { token: tokens.giBound })
      const r2 = await httpJson(workerBase, '/hse-api/training/activities', { token: tokens.giBound })
      assert.strictEqual(r1.status, 200)
      assert.strictEqual(r2.status, 200)
      assert.strictEqual(r1.headers['x-data-source'], 'feishu-fallback')
      assert.strictEqual(r2.headers['x-data-source'], 'feishu-fallback')
      assert.strictEqual(r1.json.source, 'feishu_fallback')
      assert.strictEqual(r2.json.source, 'feishu_fallback')
      assert(r1.json.proxyFallback.reason === 'UPSTREAM_UNREACHABLE')
      assert(r1.text.includes('MOCK_FEISHU_FALLBACK') && r2.text.includes('MOCK_FEISHU_FALLBACK'))
      assert.strictEqual(seen.length, 2)
      console.log('        [' + MOCK_FALLBACK_LABEL + ']')

      // 上游恢复为真实后端后立即回到 PG（回退不污染正常链路）
      useSpyEnv()
      const backToPg = await httpJson(workerBase, '/hse-api/patrol/records', { token: tokens.giBound })
      assert.strictEqual(backToPg.status, 200)
      assert.strictEqual(backToPg.headers['x-data-source'], 'hse-api')
      assert(!backToPg.text.includes('MOCK_FEISHU_FALLBACK'))
      assert(backToPg.json.data.rows.some((x) => x.client_request_id === 'wp6e_patrol_a1'))
    })

    await test('MOCK_FEISHU_FALLBACK', 'WE-18 上游 502/503/504 触发回退；上游 501/500 原样透传且绝不回退（防绕过）', async () => {
      const stubs = makeSpyFallbackHandlers('HTTP5XX')
      let fbCount = 0
      const statusServer = http.createServer((req, res) => {
        const code = Number(new URL(req.url, 'http://x').searchParams.get('__st') || '503')
        res.writeHead(code, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ ok: false, errorCode: 'UPSTREAM_STATUS_' + code, code }))
      })
      openedServers.push(statusServer)
      const sp = await listenServer(statusServer, 0)

      // 代理只透传白名单查询参数（__st 不在白名单会被剥离），因此用服务端按路径切换状态：直接改 server handler 行为变量
      let currentStatus = 503
      statusServer.removeAllListeners('request')
      statusServer.on('request', (req, res) => {
        res.writeHead(currentStatus, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ ok: false, errorCode: 'UPSTREAM_STATUS_' + currentStatus, code: currentStatus }))
      })

      envOverrides = {
        HSE_PROXY_ENABLED: 'true',
        HSE_API_BASE_URL: 'http://127.0.0.1:' + sp,
        HSE_PROXY_TIMEOUT_MS: '1500',
        HSE_PROXY_FALLBACK_TO_FEISHU: 'true',
        HSE_PROXY_FALLBACK_HANDLERS: {
          'patrol/records': async () => { fbCount++; return stubs['patrol/records']() },
        },
      }

      for (const code of [502, 503, 504]) {
        currentStatus = code
        const r = await httpJson(workerBase, '/hse-api/patrol/records', { token: tokens.giBound })
        assert.strictEqual(r.status, 200, code + ' 应回退成功 200')
        assert.strictEqual(r.headers['x-data-source'], 'feishu-fallback')
        assert.strictEqual(r.json.source, 'feishu_fallback')
        assert.strictEqual(r.json.proxyFallback.reason, 'UPSTREAM_HTTP_' + code)
      }
      assert.strictEqual(fbCount, 3)
      console.log('        [' + MOCK_FALLBACK_LABEL + ' (502/503/504)]')

      for (const code of [501, 500, 401, 403, 404]) {
        currentStatus = code
        const r = await httpJson(workerBase, '/hse-api/patrol/records', { token: tokens.giBound })
        assert.strictEqual(r.status, code, code + ' 必须原样透传，不得回退成 200')
        assert(r.json && r.json.errorCode === 'UPSTREAM_STATUS_' + code)
        assert.strictEqual(r.headers['x-data-source'], 'hse-api')
      }
      assert.strictEqual(fbCount, 3, '501/500/401/403/404 回退计数必须保持不变（0 次新增回退）')
    })

    await test('MOCK_FEISHU_FALLBACK', 'WE-19 回退开关关闭（HSE_PROXY_FALLBACK_TO_FEISHU=false）时上游不可达返回受控 502 且不调用回退', async () => {
      let called = 0
      envOverrides = {
        HSE_PROXY_ENABLED: 'true',
        HSE_API_BASE_URL: 'http://127.0.0.1:' + closedPort,
        HSE_PROXY_TIMEOUT_MS: '1000',
        HSE_PROXY_FALLBACK_TO_FEISHU: 'false',
        HSE_PROXY_FALLBACK_HANDLERS: { 'patrol/records': async () => { called++; return { records: [] } } },
      }
      const r = await httpJson(workerBase, '/hse-api/patrol/records', { token: tokens.giBound })
      assert.strictEqual(r.status, 502)
      assert(r.json && r.json.ok === false && r.json.errorCode === 'UPSTREAM_UNREACHABLE')
      assert.strictEqual(r.json.source, 'postgres-error')
      assert.strictEqual(r.headers['x-data-source'], 'postgres-error')
      assert.strictEqual(r.json.proxyFallback && r.json.proxyFallback.fallbackEnabled, false)
      assert.strictEqual(called, 0)
    })

    await test('MOCK_FEISHU_FALLBACK', 'WE-20 Pages Function 反代链路下回退标记（x-data-source 与 body.source）同样透传不被吞掉', async () => {
      envOverrides = {
        HSE_PROXY_ENABLED: 'true',
        HSE_API_BASE_URL: 'http://127.0.0.1:' + closedPort,
        HSE_PROXY_TIMEOUT_MS: '1000',
        HSE_PROXY_FALLBACK_TO_FEISHU: 'true',
        HSE_PROXY_FALLBACK_HANDLERS: makeSpyFallbackHandlers('PAGES'),
      }
      const res = await pagesRouteModule.onRequest({
        request: new Request('http://pages.local/hse-api/patrol/records', {
          method: 'GET', headers: { Authorization: 'Bearer ' + tokens.giBound },
        }),
        env: { WORKER_ORIGIN: workerBase },
      })
      const body = await res.json()
      assert.strictEqual(res.status, 200)
      assert.strictEqual(res.headers.get('x-data-source'), 'feishu-fallback')
      assert.strictEqual(body.source, 'feishu_fallback')
      assert(body.records[0].record_id === 'MOCK_FEISHU_FALLBACK_PAGES')
      console.log('        [' + MOCK_FALLBACK_LABEL + ']')
    })

    await test('MOCK_FEISHU_FALLBACK', 'WE-21 默认真实回退接线安全边界（不注入桩）：保留 Worker Session 鉴权、培训如实报无飞书回退源、全程零外网请求', async () => {
      // 不注入任何 HSE_PROXY_FALLBACK_HANDLERS → 走 index.js 内 defaultFallbackHandlers（真实 handlePatrolRecords + 培训 503）
      envOverrides = {
        HSE_PROXY_ENABLED: 'true',
        HSE_API_BASE_URL: 'http://127.0.0.1:' + closedPort,
        HSE_PROXY_TIMEOUT_MS: '1000',
        HSE_PROXY_FALLBACK_TO_FEISHU: 'true',
      }
      const r1 = await httpJson(workerBase, '/hse-api/patrol/records', { token: tokens.giBound })
      // 真实 handlePatrolRecords 强制校验 Worker Session → 后端 JWT 无法通过，回退自身返回 401（不泄露飞书数据、不发飞书请求）
      assert.strictEqual(r1.status, 401)
      assert.strictEqual(r1.headers['x-data-source'], 'feishu-fallback')
      assert.strictEqual(r1.json.source, 'feishu_fallback')
      assert(r1.json.code === 'UNAUTHORIZED')

      const r2 = await httpJson(workerBase, '/hse-api/training/activities', { token: tokens.giBound })
      assert.strictEqual(r2.status, 503)
      assert.strictEqual(r2.headers['x-data-source'], 'feishu-fallback')
      assert.strictEqual(r2.json.source, 'feishu_fallback')
      assert.strictEqual(r2.json.errorCode, 'FEISHU_FALLBACK_NOT_AVAILABLE')

      assert.strictEqual(externalBlocked.length, 0, '全程不得有任何访问真实飞书/微信/WxPusher 的外网尝试: ' + JSON.stringify(externalBlocked))
      console.log('        [默认回退接线：零外网请求 externalBlocked=0，未绕过 Worker Session 鉴权]')
    })

    // 汇总与清理前断言：测试库只剩零测试残留
    await cleanupSeed()
    const left = await adminPool.query(
      `SELECT
        (SELECT count(*)::int FROM users WHERE username LIKE 'wp6e_%') AS u,
        (SELECT count(*)::int FROM employee WHERE employee_code LIKE 'TEST_P06E_%') AS e,
        (SELECT count(*)::int FROM r04_grid_inspection_records WHERE client_request_id LIKE 'wp6e_%') AS p,
        (SELECT count(*)::int FROM training_activity_records WHERE client_request_id LIKE 'wp6e_%') AS t`,
    )
    assert.deepStrictEqual(left.rows[0], { u: 0, e: 0, p: 0, t: 0 }, 'seed 清理后不得残留测试行: ' + JSON.stringify(left.rows[0]))
    console.log('CLEANUP_VERIFIED=seed rows in test DB = 0')
  } finally {
    // 关闭所有 HTTP server（含活跃连接）与数据库连接池、logger 文件句柄，恢复 fetch，不残留后台进程
    for (const s of openedServers.reverse()) {
      try { await closeServer(s) } catch (e) { console.warn('[close server warn]', e.message) }
    }
    try { await adminPool.end() } catch {}
    try { await serverPool.end() } catch {}
    try {
      for (const t of (logger.transports || [])) { try { t.close && t.close() } catch {} }
      logger.close()
    } catch {}
    globalThis.fetch = realFetch
  }

  const pass = results.filter((x) => x[0] === 'PASS').length
  console.log('\n================ SUMMARY ================')
  console.log(`TOTAL: ${pass}/${results.length} PASS`)
  for (const [cat, c] of Object.entries(categoryCounts)) {
    console.log(`${cat}: ${c.pass}/${c.total} PASS`)
  }
  const fails = results.filter((x) => x[0] !== 'PASS')
  if (fails.length) {
    console.log('FAILED CASES:')
    fails.forEach((f) => console.log('  - ' + f[2]))
  }
  process.exit(fails.length ? 1 : 0)
}

main().catch((e) => {
  console.error('FATAL', e && e.stack || e)
  process.exit(1)
})
