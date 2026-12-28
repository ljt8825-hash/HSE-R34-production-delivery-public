/**
 * HSE-R04-P06 WP-D 小程序剩余只读接口接线验证（仓库副本；D 盘原件不动）
 *
 * 执行深度（如实声明）：
 * - 使用 server/node_modules/typescript 的 ts.transpileModule 编译真实 TS 模块，自定义 CommonJS loader
 *   在 Node 中执行真实模块与真实 Page({...}) 实例方法（onLoad/onShow/筛选/分页/详情点击/重试）。
 * - 认证与请求层使用真实 utils/request.ts（T0A 401 单飞刷新 + 最多重试 1 次 + sessionId 隔离清会话）、
 *   真实 utils/session.ts、真实 api/v1PageAdapter.ts、真实领域封装（mobileV1Domains / mobileV1ThreeViolations）、
 *   真实 p04PageSwitch 与 p06PageSwitch；仅微信边界（wx.request / 存储 / 导航 / toast 等）打桩。
 * - 非微信开发者工具、非真机、非真实后端网络；本环境无真机/开发者工具/测试微信号 → DEVICE_VERIFIED=0。
 */
'use strict'

const assert = require('assert')
const fs = require('fs')
const path = require('path')
const crypto = require('crypto')
const { spawnSync } = require('child_process')

const ROOT = path.resolve(__dirname, '..', '..')
const MP_DIR = path.join(ROOT, 'miniprogram', 'miniprogram')
const ts = require(path.join(ROOT, 'server', 'node_modules', 'typescript'))
const { buildThreeViolationListQuery } = require(path.join(ROOT, 'server', 'r04-modules', 't1-patrol', 'api.js'))

const DEVICE_VERIFIED = 0
const GLOBAL_HTTP_LOG = []

const TSC_BASELINE_33 = [
  "error TS2353: Object literal may only specify known properties, and 'errorCode' does not exist in type 'ApiResult<never>'.",
  "error TS2322: Type '(ctx: any) => Promise<ApiResult<any>>' is not assignable to type '() => Promise<ApiResult<any>>'.",
  "error TS7006: Parameter 'ctx' implicitly has an 'any' type.",
  "error TS2322: Type '(ctx: any) => Promise<ApiResult<any>>' is not assignable to type '() => Promise<ApiResult<any>>'.",
  "error TS7006: Parameter 'ctx' implicitly has an 'any' type.",
  "error TS2322: Type '(ctx: any) => Promise<ApiResult<any>>' is not assignable to type '() => Promise<ApiResult<any>>'.",
  "error TS7006: Parameter 'ctx' implicitly has an 'any' type.",
  "error TS2322: Type '(ctx: any) => Promise<ApiResult<any>>' is not assignable to type '() => Promise<ApiResult<any>>'.",
  "error TS7006: Parameter 'ctx' implicitly has an 'any' type.",
  "error TS2322: Type '(ctx: any) => Promise<ApiResult<any>>' is not assignable to type '() => Promise<ApiResult<any>>'.",
  "error TS7006: Parameter 'ctx' implicitly has an 'any' type.",
  "error TS2322: Type '(ctx: any) => Promise<ApiResult<any>>' is not assignable to type '() => Promise<ApiResult<any>>'.",
  "error TS7006: Parameter 'ctx' implicitly has an 'any' type.",
  "error TS2322: Type '(ctx: any) => Promise<ApiResult<any>>' is not assignable to type '() => Promise<ApiResult<any>>'.",
  "error TS7006: Parameter 'ctx' implicitly has an 'any' type.",
  "error TS2322: Type '(ctx: any) => Promise<ApiResult<any>>' is not assignable to type '() => Promise<ApiResult<any>>'.",
  "error TS7006: Parameter 'ctx' implicitly has an 'any' type.",
  "error TS2322: Type '(ctx: any) => Promise<ApiResult<any>>' is not assignable to type '() => Promise<ApiResult<any>>'.",
  "error TS7006: Parameter 'ctx' implicitly has an 'any' type.",
  "error TS2322: Type '(ctx: any) => Promise<ApiResult<any>>' is not assignable to type '() => Promise<ApiResult<any>>'.",
  "error TS7006: Parameter 'ctx' implicitly has an 'any' type.",
  "error TS2322: Type '(ctx: any) => Promise<ApiResult<any>>' is not assignable to type '() => Promise<ApiResult<any>>'.",
  "error TS7006: Parameter 'ctx' implicitly has an 'any' type.",
  "error TS2322: Type '(ctx: any) => Promise<ApiResult<any>>' is not assignable to type '() => Promise<ApiResult<any>>'.",
  "error TS7006: Parameter 'ctx' implicitly has an 'any' type.",
  "error TS2322: Type '(ctx: any) => Promise<ApiResult<any>>' is not assignable to type '() => Promise<ApiResult<any>>'.",
  "error TS7006: Parameter 'ctx' implicitly has an 'any' type.",
  "error TS2322: Type 'Promise<{ ok: false; status: number; errorCode: string; message: string; }>' is not assignable to type 'Promise<ApiResult<any>>'.",
  "error TS2322: Type 'Promise<{ ok: false; status: number; errorCode: string; message: string; }>' is not assignable to type 'Promise<ApiResult<any>>'.",
  "error TS2322: Type 'Promise<{ ok: false; status: number; errorCode: string; message: string; }>' is not assignable to type 'Promise<ApiResult<any>>'.",
  "error TS2554: Expected 0 arguments, but got 1.",
  "error TS6196: 'MeResp' is declared but never used.",
  "error TS2344: Type 'T' does not satisfy the constraint 'IAnyObject'."
]

const results = []
async function test(name, fn) {
  try {
    await fn()
    results.push(['PASS', name])
    console.log('  PASS  ' + name)
  } catch (e) {
    results.push(['FAIL', name])
    console.log('  FAIL  ' + name + '\n        ' + (e && e.stack ? e.stack : String(e)))
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
async function waitFor(cond, label, timeoutMs = 2000) {
  const start = Date.now()
  while (!cond()) {
    if (Date.now() - start > timeoutMs) throw new Error('waitFor 超时: ' + (label || ''))
    await sleep(5)
  }
}

function norm(p) {
  const r = path.resolve(p)
  return r.charAt(0).toUpperCase() + r.slice(1)
}

function readMp(rel) {
  return fs.readFileSync(path.join(MP_DIR, rel), 'utf8')
}

function readNoComments(rel) {
  return readMp(rel).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
}

function git(args) {
  const r = spawnSync('git', args, { cwd: ROOT, encoding: 'utf8' })
  return { status: r.status, stdout: (r.stdout || '').trim(), stderr: (r.stderr || '').trim() }
}

// ---------------- 全局 TS 编译缓存（按文件缓存字符串；模块实例按 runtime 隔离） ----------------
const transpiledCache = new Map()
function getTranspiled(absPath) {
  const key = norm(absPath)
  if (transpiledCache.has(key)) return transpiledCache.get(key)
  const src = fs.readFileSync(absPath, 'utf8')
  const out = ts.transpileModule(src, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2020,
      module: ts.ModuleKind.CommonJS,
      esModuleInterop: true,
    },
    fileName: absPath,
  }).outputText
  transpiledCache.set(key, out)
  return out
}

function resolveCandidate(base) {
  const candidates = [base, base + '.ts', base + '.js', path.join(base, 'index.ts'), path.join(base, 'index.js')]
  for (const c of candidates) {
    if (fs.existsSync(c) && fs.statSync(c).isFile()) return norm(c)
  }
  throw new Error('模块解析失败: ' + base)
}

function resolveFrom(fromFile, spec) {
  if (spec.startsWith('.')) {
    return resolveCandidate(path.resolve(path.dirname(fromFile), spec))
  }
  return null
}

function setByPath(target, key, value) {
  const parts = String(key).replace(/\[(\d+)\]/g, '.$1').split('.')
  let cur = target
  for (let i = 0; i < parts.length - 1; i++) {
    const p = parts[i]
    if (cur[p] === undefined || cur[p] === null || typeof cur[p] !== 'object') {
      cur[p] = /^\d+$/.test(parts[i + 1]) ? [] : {}
    }
    cur = cur[p]
  }
  cur[parts[parts.length - 1]] = value
}

function instantiatePage(def) {
  const page = {}
  for (const k of Object.keys(def)) {
    if (k !== 'data') page[k] = def[k]
  }
  page.data = JSON.parse(JSON.stringify(def.data || {}))
  page.setData = function (patch, cb) {
    for (const [k, v] of Object.entries(patch || {})) setByPath(page.data, k, v)
    if (typeof cb === 'function') cb()
  }
  return page
}

function defaultSession(overrides = {}) {
  const base = {
    token: 'tok-1',
    refreshToken: 'rt-1',
    sessionId: 'sess-1',
    expiresAt: Date.now() + 3600e3,
    mustChangePassword: false,
    user: { id: 1, username: 'u', realName: '张三', role: 'grid_inspector' },
    employee: {
      employee_code: 'E01',
      name: '张三',
      department: '测试镇',
      role: '巡查员',
      position: '巡查员',
      grid_level: '',
      employeeId: 101,
    },
  }
  const out = { ...base, ...overrides }
  out.employee = { ...base.employee, ...(overrides.employee || {}) }
  out.user = { ...base.user, ...(overrides.user || {}) }
  return out
}

/**
 * 创建隔离运行时。
 * opts.overrides: { [绝对路径或相对 MP_DIR 路径]: exportsObject }（替换指定模块 exports，如 spy request）
 * opts.session: Session 对象（默认写入 tok-1 会话；传 null 则不写会话）
 */
function createRuntime(opts = {}) {
  const storage = new Map()
  if (opts.session !== null) {
    storage.set('hse_mp_session', defaultSession(opts.session || {}))
  }

  const runtime = {
    storage,
    requests: [],
    toasts: [],
    modals: [],
    navigations: [],
    navTitles: [],
    modules: new Map(),
    pageDefs: new Map(),
    overrides: {},
    handler: null,
    wx: null,
  }

  if (opts.overrides) {
    for (const [k, v] of Object.entries(opts.overrides)) {
      const abs = path.isAbsolute(k) ? norm(k) : norm(path.join(MP_DIR, k))
      runtime.overrides[abs] = v
    }
  }

  runtime.wx = {
    getStorageSync(key) {
      return storage.has(key) ? storage.get(key) : ''
    },
    setStorageSync(key, value) {
      storage.set(key, value)
    },
    removeStorageSync(key) {
      storage.delete(key)
    },
    showToast(o) {
      runtime.toasts.push(o || {})
    },
    showModal(o) {
      runtime.modals.push(o || {})
      if (o && typeof o.success === 'function') o.success({ confirm: false, cancel: true })
    },
    showLoading() {},
    hideLoading() {},
    stopPullDownRefresh() {},
    setNavigationBarTitle(o) {
      runtime.navTitles.push(o && o.title)
    },
    navigateTo(o) {
      runtime.navigations.push({ type: 'navigateTo', url: o && o.url })
      if (o && typeof o.complete === 'function') o.complete()
    },
    switchTab(o) {
      runtime.navigations.push({ type: 'switchTab', url: o && o.url })
      if (o && typeof o.complete === 'function') o.complete()
    },
    reLaunch(o) {
      runtime.navigations.push({ type: 'reLaunch', url: o && o.url })
      if (o && typeof o.complete === 'function') o.complete()
    },
    navigateBack(o) {
      runtime.navigations.push({ type: 'navigateBack', url: o && o.url })
      if (o && typeof o.complete === 'function') o.complete()
    },
    getCurrentPages() {
      return []
    },
    request(requestOpts) {
      const method = String(requestOpts.method || 'GET').toUpperCase()
      const u = new URL(requestOpts.url)
      if (method === 'GET' && requestOpts.data && typeof requestOpts.data === 'object' && !Array.isArray(requestOpts.data)) {
        for (const [k, v] of Object.entries(requestOpts.data)) {
          if (v !== undefined && v !== null) u.searchParams.set(k, String(v))
        }
      }
      const rec = {
        url: u.toString(),
        rawUrl: requestOpts.url,
        origin: u.origin,
        path: u.pathname,
        query: Object.fromEntries(u.searchParams.entries()),
        method,
        data: requestOpts.data,
        header: requestOpts.header || {},
      }
      runtime.requests.push(rec)
      GLOBAL_HTTP_LOG.push(rec)

      const run = async () => {
        let result
        try {
          result = runtime.handler ? await runtime.handler(rec, runtime) : null
        } catch (e) {
          result = { fail: { errMsg: String((e && e.message) || e) } }
        }
        const delayMs = result && Number(result.delayMs) > 0 ? Number(result.delayMs) : 0
        setTimeout(() => {
          try {
            if (result && result.fail) {
              if (typeof requestOpts.fail === 'function') requestOpts.fail(result.fail)
            } else {
              const r = result || { statusCode: 404, data: { ok: false, success: false, message: 'mock default 404 for ' + rec.path } }
              const statusCode = r.statusCode !== undefined ? r.statusCode : r.status !== undefined ? r.status : 200
              const data = r.data !== undefined ? r.data : r.body !== undefined ? r.body : {}
              if (typeof requestOpts.success === 'function') requestOpts.success({ statusCode, data })
            }
          } finally {
            if (typeof requestOpts.complete === 'function') requestOpts.complete()
          }
        }, delayMs)
      }
      void run()
    },
  }

  function loadModule(absInput) {
    const abs = norm(absInput)
    if (!abs.startsWith(norm(MP_DIR) + path.sep)) {
      throw new Error('拒绝加载 MP_DIR 之外的模块: ' + abs)
    }
    if (runtime.modules.has(abs)) return runtime.modules.get(abs).exports
    if (Object.prototype.hasOwnProperty.call(runtime.overrides, abs)) {
      const m = { exports: runtime.overrides[abs] }
      runtime.modules.set(abs, m)
      return m.exports
    }

    global.wx = runtime.wx
    global.getCurrentPages = runtime.wx.getCurrentPages
    const code = getTranspiled(abs)
    const moduleObj = { exports: {} }
    runtime.modules.set(abs, moduleObj)
    const localRequire = (spec) => {
      const target = resolveFrom(abs, spec)
      if (target) return loadModule(target)
      return require(spec)
    }
    try {
      const fn = new Function('require', 'module', 'exports', '__filename', '__dirname', code)
      fn(localRequire, moduleObj, moduleObj.exports, abs, path.dirname(abs))
    } catch (e) {
      runtime.modules.delete(abs)
      throw e
    }
    return moduleObj.exports
  }

  runtime.requireModule = (relToMp) => {
    const abs = resolveCandidate(path.resolve(MP_DIR, relToMp))
    return loadModule(abs)
  }

  runtime.loadPageDef = (relToMp) => {
    const abs = resolveCandidate(path.resolve(MP_DIR, relToMp))
    delete runtime.modules[abs]
    let captured = null
    const prevPage = global.Page
    global.Page = (def) => { captured = def }
    global.wx = runtime.wx
    global.getCurrentPages = runtime.wx.getCurrentPages
    try {
      loadModule(abs)
    } finally {
      global.Page = prevPage
    }
    if (!captured) throw new Error('Page() 未捕获到定义: ' + relToMp)
    runtime.pageDefs.set(abs, captured)
    return captured
  }

  runtime.newPage = (relToMp) => {
    const abs = resolveCandidate(path.resolve(MP_DIR, relToMp))
    const def = runtime.pageDefs.get(abs) || runtime.loadPageDef(relToMp)
    global.wx = runtime.wx
    global.getCurrentPages = runtime.wx.getCurrentPages
    return instantiatePage(def)
  }

  // 默认安全 handler：非 v1 只读白名单一律 404，防止漏配 mock 时意外“假成功”
  runtime.handler = async (req) => ({ statusCode: 404, data: { ok: false, success: false, message: 'unmocked ' + req.path } })

  runtime.requestsOf = (exactPath) => runtime.requests.filter((r) => r.path === exactPath)
  runtime.v1TvListCalls = () => runtime.requests.filter((r) => r.path === '/api/mobile/v1/three-violations')
  runtime.legacyTvListCalls = () => runtime.requests.filter((r) => r.path === '/api/mobile/violation/list')
  return runtime
}

function bindWrappers(rt) {
  const dm = rt.requireModule('api/mobileV1Domains')
  const tv = rt.requireModule('api/mobileV1ThreeViolations')
  const calls = { listInductions: 0, getMyEducationStatus: 0, listThreeViolations: 0, getThreeViolationById: 0, listInductionsArgs: [], getMyEducationStatusArgs: [] }
  const orig = {
    listInductions: dm.listInductions,
    getMyEducationStatus: dm.getMyEducationStatus,
    listThreeViolations: tv.listThreeViolations,
    getThreeViolationById: tv.getThreeViolationById,
  }
  dm.listInductions = function (...args) { calls.listInductions++; calls.listInductionsArgs.push(args); return orig.listInductions.apply(this, args) }
  dm.getMyEducationStatus = function (...args) { calls.getMyEducationStatus++; calls.getMyEducationStatusArgs.push(args); return orig.getMyEducationStatus.apply(this, args) }
  tv.listThreeViolations = function (...args) { calls.listThreeViolations++; return orig.listThreeViolations.apply(this, args) }
  tv.getThreeViolationById = function (...args) { calls.getThreeViolationById++; return orig.getThreeViolationById.apply(this, args) }
  return calls
}

function switchRuntime(spyBehavior) {
  const spyCalls = []
  const spyRequest = async (p, o) => {
    spyCalls.push({ path: p, opts: o || {} })
    return spyBehavior(p, o || {})
  }
  const rt = createRuntime({
    overrides: {
      'utils/request.ts': { request: spyRequest },
    },
  })
  const sw = rt.requireModule('api/p06PageSwitch')
  return { rt, sw, spyCalls }
}

const tvListBody = (rows, total, page = 1, pageSize = 10) => ({
  ok: true,
  data: { rows, total, page, pageSize },
})

const eduCompletedBody = () => ({
  ok: true,
  data: {
    status: 'completed',
    detail: {
      employee_id: 101,
      completion_state: 'completed',
      completion_method: 'review_approved',
      completed_date: '2026-06-01T00:00:00Z',
      record_status: 'active',
    },
  },
})

const indBody = (rows, page = 1) => ({ ok: true, data: { rows, page } })

async function main() {
  console.log('=== HSE-R04-P06 WP-D miniprogram tests (DEVICE_VERIFIED=' + DEVICE_VERIFIED + ') ===')
  console.log('ROOT=' + ROOT)

  // ==================== 一、静态契约与安全边界 ====================
  await test('S-01 P05 四页仍经 p04PageSwitch 对应 load*LegacyShape 接入保持', async () => {
    const pairs = [
      ['pages/records/records.ts', 'loadPatrolRecordsLegacyShape', '../../'],
      ['pages/home/home.ts', 'loadHomeSummaryLegacyShape', '../../'],
      ['pages/me/me.ts', 'loadMeLegacyShape', '../../'],
      ['pages/training/list/list.ts', 'loadTrainingListLegacyShape', '../../../'],
    ]
    for (const [p, fn, prefix] of pairs) {
      const src = readNoComments(p)
      assert(src.includes("from '" + prefix + "api/p04PageSwitch'"), p + ' 未从 p04PageSwitch 引入')
      assert(src.includes(fn), p + ' 未调用 ' + fn)
    }
  })

  await test('S-02 P04 开关 P04_V1_ENABLED=true 与 v1_failed_fallback_legacy 标注保持', async () => {
    const src = readNoComments('api/p04PageSwitch.ts')
    assert(/P04_V1_ENABLED\s*=\s*true/.test(src))
    assert(src.includes('v1_failed_fallback_legacy'))
  })

  await test('S-03 本轮触及模块/页面零 wx.request 直调，切换层零 POST 写调用', async () => {
    for (const f of ['api/p06PageSwitch.ts', 'api/mobileV1ThreeViolations.ts', 'pages/vio/vio.ts', 'pages/me/me.ts', 'pages/check/check.ts']) {
      assert(!/wx\s*\.\s*request/.test(readNoComments(f)), f + ' 出现 wx.request 直调')
    }
    assert(!/['"]POST['"]/.test(readNoComments('api/p06PageSwitch.ts')), 'p06PageSwitch 不得包含 POST')
  })

  await test('S-04 T0A request.ts 与附件认证 client.ts 完全未改（git diff 空 + git hash-object 精确匹配）', async () => {
    const d = git(['diff', 'HEAD', '--', 'miniprogram/miniprogram/utils/request.ts', 'miniprogram/miniprogram/api/client.ts'])
    assert.strictEqual(d.status, 0)
    assert.strictEqual(d.stdout, '', 'request.ts / client.ts 不应有未提交 diff')
    assert.strictEqual(git(['hash-object', 'miniprogram/miniprogram/utils/request.ts']).stdout, '8e330c679c26fa48fcc5ac59de45f912df3e5810')
    assert.strictEqual(git(['hash-object', 'miniprogram/miniprogram/api/client.ts']).stdout, '17c3662cae9e82d5908ac89ee09fb12912203495')
  })

  await test('S-05 p04PageSwitch.ts / mobileV1Domains.ts / training-onboard 页面未改', async () => {
    const d = git(['diff', 'HEAD', '--exit-code', '--', 'miniprogram/miniprogram/api/p04PageSwitch.ts', 'miniprogram/miniprogram/api/mobileV1Domains.ts', 'miniprogram/miniprogram/pages/training/onboard/onboard.ts'])
    assert.strictEqual(d.status, 0, '预期文件未改动但被修改: ' + d.stdout)
  })

  await test('S-06 app.json 保留 vio 与 P05 四页路由；check.startVio 指向 vio?mode=pick；页面映射 36 项四态计数不变', async () => {
    const appJson = JSON.parse(readMp('app.json'))
    for (const r of ['pages/vio/vio', 'pages/records/records', 'pages/home/home', 'pages/me/me', 'pages/training/list/list']) {
      assert(appJson.pages.includes(r), 'app.json 缺少 ' + r)
    }
    assert(/url:\s*['"]\/pages\/vio\/vio\?mode=pick['"]/.test(readNoComments('pages/check/check.ts')), 'check.startVio 未指向 vio?mode=pick')

    const rt = createRuntime()
    const adapter = rt.requireModule('api/v1PageAdapter')
    const map = adapter.PAGE_API_MAPPING
    assert.strictEqual(map.length, 36)
    const byStatus = {}
    for (const m of map) byStatus[m.status] = (byStatus[m.status] || 0) + 1
    assert.strictEqual(byStatus.READY, 10)
    assert.strictEqual(byStatus.REPOSITORY_READY, 1)
    assert.strictEqual(byStatus.NO_CONTRACT, 18)
    assert.strictEqual(byStatus.BLOCKED_GATE, 7)
    const inductionsM = map.find((m) => m.legacyPath === '/api/mobile/inductions')
    const eduM = map.find((m) => m.legacyPath === '/api/mobile/edu/status')
    assert(inductionsM.pages.includes('me') && inductionsM.status === 'READY')
    assert(eduM.pages.includes('me') && eduM.status === 'READY')

    const before = rt.requests.length
    const blocked = await adapter.adaptLegacyCall('/api/mobile/violation/submit', { foo: 1 })
    assert.strictEqual(blocked.status, 403)
    assert.strictEqual(blocked.errorCode, 'RULE_PENDING_C-03')
    assert.strictEqual(blocked.ok, false)
    assert.strictEqual(rt.requests.length, before, 'BLOCKED_GATE 写接口不得发起网络请求')
  })

  await test('S-07 vio.wxml / me.wxml 全部事件绑定函数在真实 Page 定义中存在', async () => {
    const rt = createRuntime()
    for (const [wxmlRel, tsRel] of [['pages/vio/vio.wxml', 'pages/vio/vio.ts'], ['pages/me/me.wxml', 'pages/me/me.ts']]) {
      const wxml = readMp(wxmlRel)
      const def = rt.loadPageDef(tsRel)
      const re = /(?:bind|catch|mut-bind|capture-bind|capture-catch)(?::?[a-zA-Z0-9_-]+)?\s*=\s*"([^"]+)"/g
      let m
      const handlers = new Set()
      while ((m = re.exec(wxml))) handlers.add(m[1])
      assert(handlers.size > 0, wxmlRel + ' 未解析到事件绑定')
      for (const h of handlers) assert.strictEqual(typeof def[h], 'function', wxmlRel + ' 绑定函数不存在: ' + h)
    }
  })

  await test('S-08 提交/审核写封装保持原样（submitThreeViolation / reviewThreeViolation 不在页面只读链路调用）', async () => {
    const src = readNoComments('api/mobileV1ThreeViolations.ts')
    assert(src.includes('submitThreeViolation') && src.includes('reviewThreeViolation'))
    assert(!readNoComments('pages/vio/vio.ts').includes('submitThreeViolation'))
    assert(!readNoComments('pages/vio/vio.ts').includes('reviewThreeViolation'))
    assert(!readNoComments('pages/me/me.ts').includes('submitThreeViolation'))
  })

  // ==================== 二、切换层单测（spy utils/request.ts，隔离不触网） ====================
  const listSpecs = [
    {
      name: 'three-violations 列表',
      legacyKey: '/api/mobile/violation/list',
      v1Prefix: '/api/mobile/v1/three-violations',
      call: (sw) => sw.loadThreeViolationsPage({ page: 2, pageSize: 5, reviewStatus: 'approved', from: '2026-12-01', to: '2026-12-24' }),
      legacyOk: { success: true, records: [{ record_id: 'L1' }], total: 1 },
      v1Ok: tvListBody([{ id: 1 }], 11, 2, 5),
    },
    {
      name: '本人入职 inductions',
      legacyKey: '/api/mobile/inductions',
      v1Prefix: '/api/mobile/v1/inductions',
      call: (sw) => sw.loadMyInductionsPage({ page: 2, pageSize: 5 }),
      legacyOk: { success: true, rows: [{ id: 8 }] },
      v1Ok: indBody([{ id: 8 }], 2),
    },
    {
      name: '本人三级教育 edu/status',
      legacyKey: '/api/mobile/edu/status',
      v1Prefix: '/api/mobile/v1/edu/status',
      call: (sw) => sw.loadMyEducationStatusPage(),
      legacyOk: { success: true, data: { status: 'NO_RECORD' } },
      v1Ok: eduCompletedBody(),
    },
  ]

  const nonFallbackStatuses = [401, 403, 400, 409, 500, 503]
  for (const spec of listSpecs) {
    for (const st of nonFallbackStatuses) {
      await test('SW [' + spec.name + '] v1 ' + st + ' 绝不回退 legacy，如实返回失败', async () => {
        const { sw, spyCalls } = switchRuntime(async (p) => {
          if (p.startsWith('/api/mobile/v1/')) return { status: st, data: { ok: false, success: false, message: 'v1 err ' + st, errorCode: 'E_' + st } }
          return { status: 200, data: spec.legacyOk }
        })
        const out = await spec.call(sw)
        assert.strictEqual(out.channel, 'v1')
        assert.strictEqual(out.res.status, st)
        assert.strictEqual(out.res.data.success, false)
        assert.strictEqual(out.res.data.ok, false)
        assert.strictEqual(out.res.data.errorCode, 'E_' + st, '服务端 errorCode 应保留')
        assert(out.res.data.message.length > 0)
        assert.strictEqual(spyCalls.filter((c) => c.path === spec.legacyKey).length, 0, '不得调用 legacy')
        assert.strictEqual(spyCalls.length, 1, '只应发起 1 次 v1 调用')
      })
    }

    for (const kind of ['timeout', 'network']) {
      await test('SW [' + spec.name + '] v1 ' + (kind === 'timeout' ? '请求超时' : '网络异常抛错') + '（status=0）不回退 legacy', async () => {
        const { sw, spyCalls } = switchRuntime(async () => {
          if (kind === 'timeout') {
            const e = new Error('请求超时，请检查网络后重试')
            e.isTimeout = true
            throw e
          }
          throw new Error('socket hang up')
        })
        const out = await spec.call(sw)
        assert.strictEqual(out.channel, 'v1')
        assert.strictEqual(out.res.status, 0)
        assert.strictEqual(out.res.data.success, false)
        assert.strictEqual(out.res.data.message, kind === 'timeout' ? '请求超时，请检查网络后重试' : '网络异常，请检查网络后重试')
        assert.strictEqual(spyCalls.filter((c) => c.path === spec.legacyKey).length, 0)
        assert.strictEqual(spyCalls.length, 1)
      })
    }

    for (const st of [404, 501]) {
      await test('SW [' + spec.name + '] v1 ' + st + ' 受控回退 legacy 一次并打标 channel（legacy 成/败均如实）', async () => {
        // A: legacy 成功
        let { sw, spyCalls } = switchRuntime(async (p) => {
          if (p.startsWith('/api/mobile/v1/')) return { status: st, data: { ok: false, message: 'not mounted' } }
          return { status: 200, data: spec.legacyOk }
        })
        let out = await spec.call(sw)
        assert.strictEqual(out.channel, 'v1_failed_fallback_legacy')
        assert.strictEqual(out.res.status, 200)
        assert.strictEqual(out.res.data.success, true)
        assert.strictEqual(out.res.data._channel, 'v1_failed_fallback_legacy')
        assert.strictEqual(spyCalls.filter((c) => c.path === spec.legacyKey).length, 1)
        assert.strictEqual(spyCalls.length, 2)

        // B: legacy 也失败 → 绝不伪造成功
        ;({ sw, spyCalls } = switchRuntime(async (p) => {
          if (p.startsWith('/api/mobile/v1/')) return { status: st, data: { ok: false } }
          return { status: 404, data: { ok: false, message: 'legacy missing' } }
        }))
        out = await spec.call(sw)
        assert.strictEqual(out.channel, 'v1_failed_fallback_legacy')
        assert.strictEqual(out.res.status, 404)
        assert.strictEqual(out.res.data.success, false)
        assert.strictEqual(out.res.data.ok, false)
        assert.strictEqual(spyCalls.filter((c) => c.path === spec.legacyKey).length, 1)
      })
    }

    await test('SW [' + spec.name + '] P04_V1_ENABLED=false → 零 v1 调用直走 legacy，channel=legacy', async () => {
      const { rt, sw, spyCalls } = switchRuntime(async (p) => {
        if (p.startsWith('/api/mobile/v1/')) throw new Error('v1 不应被调用')
        return { status: 200, data: spec.legacyOk }
      })
      const p04 = rt.requireModule('api/p04PageSwitch')
      assert.strictEqual(p04.P04_V1_ENABLED, true)
      p04.P04_V1_ENABLED = false
      try {
        const out = await spec.call(sw)
        assert.strictEqual(out.channel, 'legacy')
        assert.strictEqual(out.res.status, 200)
        assert.strictEqual(out.res.data._channel, 'legacy')
        assert.strictEqual(spyCalls.filter((c) => c.path === spec.v1Prefix).length, 0)
        assert.strictEqual(spyCalls.filter((c) => c.path === spec.legacyKey).length, 1)
      } finally {
        p04.P04_V1_ENABLED = true
      }
    })
  }

  await test('SW 三违列表查询参数对齐真实后端 buildThreeViolationListQuery（白名单过滤非法值）', async () => {
    let capturedQuery = null
    const { sw } = switchRuntime(async (p, o) => {
      assert.strictEqual(p, '/api/mobile/v1/three-violations')
      assert.strictEqual(o.method, 'GET')
      capturedQuery = o.data
      return { status: 200, data: tvListBody([{ id: 1 }], 31, 2, 5) }
    })
    const out = await sw.loadThreeViolationsPage({
      page: 2,
      pageSize: 5,
      reviewStatus: 'approved',
      from: '2026-12-01',
      to: '2026-12-24',
      townshipCode: 'T01',
    })
    assert.strictEqual(out.res.status, 200)
    assert.deepStrictEqual(capturedQuery, { page: 2, pageSize: 5, reviewStatus: 'approved', from: '2026-12-01', to: '2026-12-24', townshipCode: 'T01' })
    const built = buildThreeViolationListQuery(capturedQuery)
    assert.strictEqual(built.page, 2)
    assert.strictEqual(built.limit, 5)
    assert.strictEqual(built.offset, 5)
    assert(built.whereSql.includes('v.review_status') && built.whereSql.includes('v.occurred_at >= $') && built.whereSql.includes('v.occurred_at <= $'))

    // 非法 reviewStatus / 日期本地白名单剔除，绝不把非法参数发给后端导致 400
    capturedQuery = null
    await sw.loadThreeViolationsPage({ page: -3, pageSize: 999, reviewStatus: 'hacked', from: 'not-a-date', to: '2026/12/24' })
    assert.strictEqual(capturedQuery.reviewStatus, undefined)
    assert.strictEqual(capturedQuery.from, undefined)
    assert.strictEqual(capturedQuery.to, undefined)
    assert.strictEqual(capturedQuery.page, 1)
    assert.strictEqual(capturedQuery.pageSize, 100)
    assert.doesNotThrow(() => buildThreeViolationListQuery(capturedQuery))
  })

  await test('SW 入职列表仅传 page/pageSize（SELF 由服务端裁决，不发送 employeeId）', async () => {
    let captured = null
    const { sw } = switchRuntime(async (p, o) => {
      captured = { p, data: o.data }
      return { status: 200, data: indBody([], 3) }
    })
    await sw.loadMyInductionsPage({ page: 3, pageSize: 10, employeeId: 999 })
    assert.strictEqual(captured.p, '/api/mobile/v1/inductions')
    assert.deepStrictEqual(captured.data, { page: 3, pageSize: 10 })
  })

  await test('SW 详情成功返回 detail，URL 为 /api/mobile/v1/three-violations/:id GET', async () => {
    const { sw, spyCalls } = switchRuntime(async (p, o) => ({ status: 200, data: { ok: true, data: { id: 77, review_status: 'pending' } } }))
    const out = await sw.loadThreeViolationDetailPage(77)
    assert.strictEqual(out.channel, 'v1')
    assert.strictEqual(out.res.status, 200)
    assert.strictEqual(out.res.data.success, true)
    assert.strictEqual(out.res.data.detail.id, 77)
    assert.strictEqual(spyCalls.length, 1)
    assert.strictEqual(spyCalls[0].path, '/api/mobile/v1/three-violations/77')
    assert.strictEqual(spyCalls[0].opts.method, 'GET')
  })

  for (const st of [401, 403, 404, 400, 409, 501, 500, 503]) {
    await test('SW 详情 v1 ' + st + ' 任何状态绝不回退旧接口（只发 1 次详情请求）', async () => {
      const { sw, spyCalls } = switchRuntime(async (p) => ({ status: st, data: { ok: false, message: 'detail http ' + st } }))
      const out = await sw.loadThreeViolationDetailPage('77')
      assert.strictEqual(out.channel, 'v1')
      assert.strictEqual(out.res.status, st)
      assert.strictEqual(out.res.data.success, false)
      assert.strictEqual(out.res.data.ok, false)
      assert.strictEqual(spyCalls.length, 1)
      assert.strictEqual(spyCalls[0].path, '/api/mobile/v1/three-violations/77')
    })
  }

  await test('SW 详情网络异常/超时返回 status=0 且不回退旧接口', async () => {
    for (const timeout of [false, true]) {
      const { sw, spyCalls } = switchRuntime(async () => {
        const e = new Error(timeout ? 'request:fail timeout' : 'request:fail socket')
        if (timeout) e.isTimeout = true
        throw e
      })
      const out = await sw.loadThreeViolationDetailPage(88)
      assert.strictEqual(out.res.status, 0)
      assert.strictEqual(out.res.data.success, false)
      assert(out.res.data.message.includes(timeout ? '超时' : '网络异常'))
      assert.strictEqual(spyCalls.length, 1)
    }
  })

  await test('SW 详情非法编号本地 400 INVALID_RECORD_ID，零网络请求', async () => {
    const { sw, spyCalls } = switchRuntime(async () => ({ status: 200, data: {} }))
    for (const bad of ['', 'abc', '12/34', '1?x=1', null, undefined]) {
      const out = await sw.loadThreeViolationDetailPage(bad)
      assert.strictEqual(out.res.status, 400)
      assert.strictEqual(out.res.data.errorCode, 'INVALID_RECORD_ID')
    }
    assert.strictEqual(spyCalls.length, 0)
  })

  await test('SW 详情 P04_V1_ENABLED=false 本地受控 501 V1_DETAIL_DISABLED，零网络请求', async () => {
    const { rt, sw, spyCalls } = switchRuntime(async () => ({ status: 200, data: {} }))
    const p04 = rt.requireModule('api/p04PageSwitch')
    p04.P04_V1_ENABLED = false
    try {
      const out = await sw.loadThreeViolationDetailPage(99)
      assert.strictEqual(out.res.status, 501)
      assert.strictEqual(out.res.data.errorCode, 'V1_DETAIL_DISABLED')
      assert.strictEqual(spyCalls.length, 0)
    } finally {
      p04.P04_V1_ENABLED = true
    }
  })

  await test('SW 真实领域封装调用核对：listThreeViolations/getThreeViolationById/listInductions/getMyEducationStatus 各自只走对应封装', async () => {
    const spyCalls = []
    const rt = createRuntime({
      session: null,
      overrides: {
        'utils/request.ts': {
          request: async (p, o) => {
            spyCalls.push(p)
            if (p.includes('/three-violations/')) return { status: 200, data: { ok: true, data: { id: 5 } } }
            if (p.endsWith('/three-violations')) return { status: 200, data: tvListBody([], 0) }
            if (p.endsWith('/inductions')) return { status: 200, data: indBody([]) }
            return { status: 200, data: { ok: true, data: { status: 'NO_RECORD' } } }
          },
        },
      },
    })
    const calls = bindWrappers(rt)
    const sw = rt.requireModule('api/p06PageSwitch')
    await sw.loadThreeViolationsPage({ page: 1, pageSize: 10 })
    assert.strictEqual(calls.listThreeViolations, 1)
    assert.strictEqual(calls.getThreeViolationById, 0)
    assert.strictEqual(calls.listInductions, 0)
    assert.strictEqual(calls.getMyEducationStatus, 0)

    await sw.loadThreeViolationDetailPage(5)
    assert.strictEqual(calls.getThreeViolationById, 1)

    await sw.loadMyInductionsPage({ page: 1, pageSize: 10 })
    assert.strictEqual(calls.listInductions, 1)
    assert.deepStrictEqual(calls.listInductionsArgs[0], [{ page: 1, pageSize: 10 }])

    await sw.loadMyEducationStatusPage()
    assert.strictEqual(calls.getMyEducationStatus, 1)
    assert.strictEqual(calls.getMyEducationStatusArgs[0].length, 0, 'edu/status 封装零参数调用')
    assert.strictEqual(spyCalls.length, 4)
  })

  // ==================== 三、全链路运行时页面测试（真实 request.ts T0A + session.ts，仅 wx.request 打桩） ====================
  await test('P-VIO-01 vio onLoad({}) 默认台账模式：GET v1 /three-violations 带 Bearer，渲染列表与 channel', async () => {
    const rt = createRuntime()
    const calls = bindWrappers(rt)
    rt.handler = async (req) => {
      if (req.path === '/api/mobile/v1/three-violations') {
        return { statusCode: 200, data: tvListBody([
          { id: 101, review_status: 'pending', violator_name: '张三', violator_employee_code: 'E001', driver_name: '李四', occurred_at: '2026-12-20T08:30:00Z', township_code: 'T01' },
          { id: 102, review_status: 'approved', violator_name: '王五', occurred_at: '2026-12-21T09:00:00Z', township_code: 'T02' },
        ], 2) }
      }
      return { statusCode: 404, data: {} }
    }
    const page = rt.newPage('pages/vio/vio')
    page.onLoad({})
    await waitFor(() => page.data.ledgerLoaded && !page.data.ledgerLoading, 'ledger load')
    assert.strictEqual(page.data.tab, 'ledger')
    const v1Calls = rt.v1TvListCalls()
    assert.strictEqual(v1Calls.length, 1)
    assert.strictEqual(v1Calls[0].method, 'GET')
    assert.strictEqual(v1Calls[0].header.Authorization, 'Bearer tok-1')
    assert.strictEqual(v1Calls[0].query.page, '1')
    assert.strictEqual(v1Calls[0].query.pageSize, '10')
    assert.strictEqual(rt.legacyTvListCalls().length, 0)
    assert.strictEqual(calls.listThreeViolations, 1)
    assert.strictEqual(page.data.ledgerItems.length, 2)
    assert.strictEqual(page.data.ledgerItems[0].statusLabel, '待审核')
    assert.strictEqual(page.data.ledgerItems[0].violatorText, '张三')
    assert.strictEqual(page.data.ledgerItems[0].rawId, '101')
    assert.strictEqual(page.data.ledgerChannel, 'v1')
    assert.strictEqual(page.data.ledgerError, '')
    assert.strictEqual(rt.navTitles[0], '三违台账')
    page.onShow()
    assert.strictEqual(rt.v1TvListCalls().length, 1, 'onShow 不应重复并发拉取列表')
  })

  await test('P-VIO-02 vio 筛选 reviewStatus/from/to 传白名单参数、清空日期，且不传非法 type/status', async () => {
    const rt = createRuntime()
    rt.handler = async (req) => {
      if (req.path === '/api/mobile/v1/three-violations') return { statusCode: 200, data: tvListBody([], 0) }
      return { statusCode: 404, data: {} }
    }
    const page = rt.newPage('pages/vio/vio')
    page.onLoad({})
    await waitFor(() => page.data.ledgerLoaded && !page.data.ledgerLoading)

    page.onStatusFilter({ currentTarget: { dataset: { key: 'approved' } } })
    await waitFor(() => !page.data.ledgerLoading && page.data.reviewStatus === 'approved' && rt.v1TvListCalls().length === 2)
    let q = rt.v1TvListCalls()[1].query
    assert.strictEqual(q.reviewStatus, 'approved')
    assert.strictEqual(q.page, '1')

    const beforeInvalid = rt.v1TvListCalls().length
    page.onStatusFilter({ currentTarget: { dataset: { key: 'hacked' } } })
    await sleep(30)
    assert.strictEqual(rt.v1TvListCalls().length, beforeInvalid, '非法 reviewStatus 不应触发请求')
    assert.strictEqual(page.data.reviewStatus, 'approved')

    page.onFromDateChange({ detail: { value: '2026-12-01' } })
    await waitFor(() => !page.data.ledgerLoading && rt.v1TvListCalls().length === 3)
    page.onToDateChange({ detail: { value: '2026-12-24' } })
    await waitFor(() => !page.data.ledgerLoading && rt.v1TvListCalls().length === 4)

    q = rt.v1TvListCalls()[3].query
    assert.strictEqual(q.from, '2026-12-01')
    assert.strictEqual(q.to, '2026-12-24')
    assert.strictEqual(q.reviewStatus, 'approved')
    assert(q.type === undefined && q.kind === undefined && q.status === undefined, '不得发送未登记查询键')
    assert.doesNotThrow(() => buildThreeViolationListQuery(q))

    page.clearDateFilter()
    await waitFor(() => !page.data.ledgerLoading && rt.v1TvListCalls().length === 5)
    q = rt.v1TvListCalls()[4].query
    assert(q.from === undefined && q.to === undefined)
    assert.strictEqual(page.data.fromDate, '')
    assert.strictEqual(page.data.toDate, '')
    assert.strictEqual(rt.legacyTvListCalls().length, 0)
  })

  await test('P-VIO-03 vio 分页 onLoadMore/onReachBottom 正确翻页并在 hasMore=false 停止', async () => {
    const rt = createRuntime()
    const rows1 = Array.from({ length: 10 }, (_, i) => ({ id: i + 1, review_status: 'pending' }))
    const rows2 = [{ id: 11 }, { id: 12 }].map((x) => ({ ...x, review_status: 'approved' }))
    rt.handler = async (req) => {
      if (req.path === '/api/mobile/v1/three-violations') {
        if (req.query.page === '1') return { statusCode: 200, data: tvListBody(rows1, 12, 1, 10) }
        if (req.query.page === '2') return { statusCode: 200, data: tvListBody(rows2, 12, 2, 10) }
      }
      return { statusCode: 404, data: {} }
    }
    const page = rt.newPage('pages/vio/vio')
    page.onLoad({})
    await waitFor(() => page.data.ledgerLoaded && !page.data.ledgerLoading)
    assert.strictEqual(page.data.ledgerItems.length, 10)
    assert.strictEqual(page.data.ledgerHasMore, true)

    page.onLoadMore()
    await waitFor(() => page.data.ledgerItems.length === 12 && !page.data.ledgerLoadingMore)
    assert.strictEqual(rt.v1TvListCalls().length, 2)
    assert.strictEqual(rt.v1TvListCalls()[1].query.page, '2')
    assert.strictEqual(page.data.ledgerHasMore, false)
    assert.strictEqual(page.data.ledgerPage, 2)

    const n = rt.requests.length
    page.onReachBottom()
    await sleep(30)
    assert.strictEqual(rt.requests.length, n, 'hasMore=false 后 onReachBottom 不得再发请求')
  })

  await test('P-VIO-04 vio 空列表与筛选空列表如实呈现，不报错不伪造', async () => {
    const rt = createRuntime()
    rt.handler = async (req) => ({ statusCode: 200, data: tvListBody([], 0) })
    const page = rt.newPage('pages/vio/vio')
    await page.loadLedger(true)
    assert.strictEqual(page.data.ledgerItems.length, 0)
    assert.strictEqual(page.data.ledgerEmptyText, '暂无三违记录')
    assert.strictEqual(page.data.ledgerError, '')

    await page.loadLedger(true)
    page.setData({ reviewStatus: 'rejected' })
    await page.loadLedger(true)
    assert.strictEqual(page.data.ledgerEmptyText, '当前筛选条件下暂无三违记录')
    assert.strictEqual(page.data.ledgerError, '')
  })

  await test('P-VIO-05 vio 详情点击 GET /three-violations/:id 渲染字段，closeDetail 关闭；详情错误码 403/404/501/超时不回退 legacy', async () => {
    const rt = createRuntime()
    let detailMode = { statusCode: 200, data: { ok: true, data: {
      id: 55,
      review_status: 'pending',
      occurred_at: '2026-12-20T08:30:00Z',
      township_code: 'T01',
      violator_name: '张三',
      violator_employee_code: 'E001',
      driver_name: '李四',
      driver_employee_code: 'E002',
      vehicle_id: 88,
      client_request_id: 'cr-1',
      created_at: '2026-12-20T08:31:00Z',
    } } }
    const calls = bindWrappers(rt)
    rt.handler = async (req) => {
      if (req.path === '/api/mobile/v1/three-violations') {
        return { statusCode: 200, data: tvListBody([{ id: 55, review_status: 'pending', violator_name: '张三' }], 1) }
      }
      if (req.path === '/api/mobile/v1/three-violations/55') {
        if (detailMode.fail) return { fail: detailMode.fail }
        return detailMode
      }
      return { statusCode: 404, data: {} }
    }
    const page = rt.newPage('pages/vio/vio')
    await page.loadLedger(true)
    const rowDomId = page.data.ledgerItems[0].id
    await page.openDetail({ currentTarget: { dataset: { id: rowDomId } } })
    assert.strictEqual(calls.getThreeViolationById, 1)
    assert.strictEqual(page.data.detailVisible, true)
    assert.strictEqual(page.data.detailStatusCode, 200)
    assert.strictEqual(page.data.detailCanRetry, false)
    const kv = Object.fromEntries(page.data.detailRows.map((r) => [r.label, r.value]))
    assert.strictEqual(kv['违章人员'], '张三（E001）')
    assert.strictEqual(kv['驾驶员'], '李四（E002）')
    assert.strictEqual(kv['审核状态'], '待审核（pending）')
    assert.strictEqual(kv['发生时间'], '2026-12-20 08:30')
    assert.strictEqual(kv['车辆编号'], '88')
    page.closeDetail()
    assert.strictEqual(page.data.detailVisible, false)
    assert.strictEqual(page.data.detailRows.length, 0)

    detailMode = { statusCode: 403, data: { ok: false, message: 'out of scope' } }
    await page.openDetail({ currentTarget: { dataset: { id: rowDomId } } })
    assert.strictEqual(page.data.detailStatusCode, 403)
    assert(page.data.detailError.includes('无权'))
    assert.strictEqual(page.data.detailCanRetry, false)

    detailMode = { statusCode: 404, data: { ok: false, message: 'not found' } }
    await page.openDetail({ currentTarget: { dataset: { id: rowDomId } } })
    assert.strictEqual(page.data.detailStatusCode, 404)
    assert(page.data.detailError.includes('不存在'))
    assert.strictEqual(page.data.detailCanRetry, false)

    detailMode = { statusCode: 501, data: { ok: false, message: 'not implemented' } }
    await page.openDetail({ currentTarget: { dataset: { id: rowDomId } } })
    assert.strictEqual(page.data.detailStatusCode, 501)
    assert.strictEqual(page.data.detailCanRetry, true)

    detailMode = { fail: { errMsg: 'request:fail timeout' } }
    await page.openDetail({ currentTarget: { dataset: { id: rowDomId } } })
    assert.strictEqual(page.data.detailStatusCode, 0)
    assert(page.data.detailError.includes('超时'))
    assert.strictEqual(page.data.detailCanRetry, true)

    assert.strictEqual(rt.legacyTvListCalls().length, 0)
    const nonV1Urls = rt.requests.filter((r) => r.path.startsWith('/api/mobile/') && !r.path.startsWith('/api/mobile/v1/'))
    assert.strictEqual(nonV1Urls.length, 0, '详情任何失败都不得请求非 v1 旧接口')
  })

  await test('P-VIO-06 vio 列表 403：提示无权限、禁重试、toast、不回退 legacy', async () => {
    const rt = createRuntime()
    rt.handler = async (req) => {
      if (req.path === '/api/mobile/v1/three-violations') return { statusCode: 403, data: { ok: false, errorCode: 'FORBIDDEN', message: 'denied' } }
      return { statusCode: 200, data: {} }
    }
    const page = rt.newPage('pages/vio/vio')
    await page.loadLedger(true)
    assert.strictEqual(page.data.ledgerForbidden, true)
    assert.strictEqual(page.data.ledgerCanRetry, false)
    assert(page.data.ledgerError.includes('无权限'))
    assert(page.data.ledgerError.includes('403'))
    assert(rt.toasts.some((t) => t.title && t.title.includes('无权限')))
    assert.strictEqual(rt.legacyTvListCalls().length, 0)

    page.retryLedger()
    await sleep(20)
    assert.strictEqual(rt.v1TvListCalls().length, 1, '403 禁止重试时 retryLedger 不应再发请求')
  })

  await test('P-VIO-07 vio 列表 401 且刷新失败：T0A 按同 sessionId 清会话跳登录，页面如实提示登录态失效，不回退 legacy', async () => {
    const rt = createRuntime()
    rt.handler = async (req) => {
      if (req.path === '/api/wechat-auth/refresh') {
        assert.strictEqual(req.method, 'POST')
        return { statusCode: 401, data: { success: false, message: 'refresh expired' } }
      }
      if (req.path === '/api/mobile/v1/three-violations') return { statusCode: 401, data: { ok: false, message: 'token expired' } }
      return { statusCode: 200, data: {} }
    }
    const page = rt.newPage('pages/vio/vio')
    await page.loadLedger(true)
    assert.strictEqual(page.data.ledgerAuthExpired, true)
    assert(page.data.ledgerError.includes('登录态已失效'))
    assert.strictEqual(rt.wx.getStorageSync('hse_mp_session'), '', '清会话后本地 session 应移除')
    assert(rt.navigations.some((n) => n.type === 'reLaunch' && n.url === '/pages/login/login'))
    assert.strictEqual(rt.requestsOf('/api/wechat-auth/refresh').length, 1)
    assert.strictEqual(rt.legacyTvListCalls().length, 0)
  })

  await test('P-VIO-08 T0A 401 刷新成功但重试仍 401：最多重试 1 次后清会话跳登录（不无限循环）', async () => {
    const rt = createRuntime()
    rt.handler = async (req) => {
      if (req.path === '/api/wechat-auth/refresh') {
        return { statusCode: 200, data: { success: true, data: { accessToken: 'tok-new', refreshToken: 'rt-2', expiresIn: 7200 } } }
      }
      if (req.path === '/api/mobile/v1/three-violations') return { statusCode: 401, data: { ok: false, message: 'still unauthorized' } }
      return { statusCode: 200, data: {} }
    }
    const page = rt.newPage('pages/vio/vio')
    await page.loadLedger(true)
    assert.strictEqual(rt.v1TvListCalls().length, 2, '初次 + 刷新后重试 1 次，共 2 次')
    assert.strictEqual(rt.v1TvListCalls()[0].header.Authorization, 'Bearer tok-1')
    assert.strictEqual(rt.v1TvListCalls()[1].header.Authorization, 'Bearer tok-new')
    assert.strictEqual(rt.requestsOf('/api/wechat-auth/refresh').length, 1)
    assert.strictEqual(page.data.ledgerAuthExpired, true)
    assert.strictEqual(rt.wx.getStorageSync('hse_mp_session'), '')
    assert.strictEqual(rt.legacyTvListCalls().length, 0)
  })

  await test('P-VIO-09 vio v1 404 回退 legacy 也 404：打标 fallback 且如实报错（绝不伪造空列表成功）', async () => {
    const rt = createRuntime()
    rt.handler = async (req) => ({ statusCode: 404, data: { ok: false, message: 'HTTP 404' } })
    const page = rt.newPage('pages/vio/vio')
    await page.loadLedger(true)
    assert.strictEqual(rt.v1TvListCalls().length, 1)
    assert.strictEqual(rt.legacyTvListCalls().length, 1)
    assert.strictEqual(page.data.ledgerChannel, 'v1_failed_fallback_legacy')
    assert(page.data.ledgerError.length > 0)
    assert(page.data.ledgerError.includes('兼容旧通道'))
    assert.strictEqual(page.data.ledgerItems.length, 0)
  })

  await test('P-VIO-10 vio v1 501 回退 legacy 200：渲染 legacy 记录、打标 fallback，非 v1 行不触发详情接口', async () => {
    const rt = createRuntime()
    rt.handler = async (req) => {
      if (req.path === '/api/mobile/v1/three-violations') return { statusCode: 501, data: { ok: false, message: 'not implemented' } }
      if (req.path === '/api/mobile/violation/list') {
        return { statusCode: 200, data: { success: true, records: [{ record_id: 'L1', violation_people: '李某', review_status: 'pending', town: 'T09' }] } }
      }
      return { statusCode: 404, data: {} }
    }
    const page = rt.newPage('pages/vio/vio')
    await page.loadLedger(true)
    assert.strictEqual(page.data.ledgerChannel, 'v1_failed_fallback_legacy')
    assert.strictEqual(page.data.ledgerItems.length, 1)
    assert.strictEqual(page.data.ledgerItems[0].id, 'L1')
    assert.strictEqual(page.data.ledgerItems[0].violatorText, '李某')
    assert.strictEqual(page.data.ledgerItems[0].rawId, '')
    assert.strictEqual(page.data.ledgerError, '')

    await page.openDetail({ currentTarget: { dataset: { id: 'L1' } } })
    assert.strictEqual(page.data.detailStatusCode, 400)
    assert(page.data.detailError.includes('非 v1'))
    const detailCalls = rt.requests.filter((r) => /\/three-violations\/.+/.test(r.path))
    assert.strictEqual(detailCalls.length, 0, 'legacy 记录不得调用 v1 详情接口')
  })

  for (const st of [500, 503]) {
    await test('P-VIO-11-' + st + ' vio v1 ' + st + ' 服务端错误绝不回退 legacy', async () => {
      const rt = createRuntime()
      rt.handler = async (req) => ({ statusCode: st, data: { ok: false, message: 'server ' + st } })
      const page = rt.newPage('pages/vio/vio')
      await page.loadLedger(true)
      assert.strictEqual(rt.v1TvListCalls().length, 1)
      assert.strictEqual(rt.legacyTvListCalls().length, 0)
      assert.strictEqual(page.data.ledgerChannel, 'v1')
      assert(page.data.ledgerError.includes(String(st)))
    })
  }

  for (const kind of ['network', 'timeout']) {
    await test('P-VIO-12-' + kind + ' vio v1 ' + (kind === 'network' ? '网络断开' : '请求超时') + ' 绝不回退 legacy，提示准确', async () => {
      const rt = createRuntime()
      rt.handler = async (req) => {
        if (req.path === '/api/mobile/v1/three-violations') {
          return { fail: { errMsg: kind === 'timeout' ? 'request:fail timeout' : 'request:fail socket closed' } }
        }
        return { statusCode: 200, data: {} }
      }
      const page = rt.newPage('pages/vio/vio')
      await page.loadLedger(true)
      assert.strictEqual(rt.legacyTvListCalls().length, 0)
      assert.strictEqual(page.data.ledgerChannel, 'v1')
      assert.strictEqual(page.data.ledgerError, kind === 'timeout' ? '请求超时，请检查网络后重试' : '网络异常，请检查网络后重试')
    })
  }

  await test('P-VIO-13 vio 原 pick 模式保留：onLoad({mode:"pick"}) 拉 patrol/meta，onPick 存草稿并按角色跳转 person', async () => {
    for (const [role, expectedMode] of [['巡查员', 'crew'], ['经理', 'admin'], ['公司管理', 'co']]) {
      const rt = createRuntime({ session: { employee: { role } } })
      rt.handler = async (req) => {
        if (req.path === '/api/mobile/patrol/meta') return { statusCode: 200, data: { success: true, violation_types: ['未系安全带', '超速'] } }
        return { statusCode: 404, data: {} }
      }
      const page = rt.newPage('pages/vio/vio')
      page.onLoad({ mode: 'pick' })
      await waitFor(() => !page.data.loading && page.data.violations.length === 2)
      assert.strictEqual(page.data.tab, 'pick')
      assert.deepStrictEqual(page.data.violations, ['未系安全带', '超速'])
      assert.strictEqual(rt.v1TvListCalls().length, 0, 'pick 模式不应拉三违台账')

      page.onPick({ currentTarget: { dataset: { value: '未系安全带' } } })
      const draft = rt.wx.getStorageSync('hse_mp_check_draft')
      assert.strictEqual(draft.violation, '未系安全带')
      assert(rt.navigations.some((n) => n.type === 'navigateTo' && n.url === '/pages/person/person?mode=' + expectedMode))
    }
  })

  await test('P-ME-01 me onShow 并发拉取 v1 /me、旧 /inbox、v1 /edu/status、v1 /inductions（全 GET + Bearer，领域封装被调）', async () => {
    const rt = createRuntime()
    const calls = bindWrappers(rt)
    rt.handler = async (req) => {
      if (req.path === '/api/mobile/v1/me') {
        return { statusCode: 200, data: { success: true, employee: { employee_code: 'E01', name: '张三', department: '测试镇', role: '巡查员', position: '巡查员', grid_level: '一级' } } }
      }
      if (req.path === '/api/mobile/inbox') return { statusCode: 200, data: { success: true, pending_count: 3, monthly_done_count: 7 } }
      if (req.path === '/api/mobile/v1/edu/status') return { statusCode: 200, data: eduCompletedBody() }
      if (req.path === '/api/mobile/v1/inductions') {
        return { statusCode: 200, data: indBody([{ id: 9, employee_id: 101, approval_status: 'pending', education_version: 2, hired_at: '2026-05-20T08:00:00Z' }]) }
      }
      return { statusCode: 404, data: {} }
    }
    const page = rt.newPage('pages/me/me')
    page.onShow()
    await waitFor(() => !page.data.eduLoading && !page.data.indLoading && page.data.eduChannel && page.data.indChannel && page.data.pending === 3, 'me onShow loads')

    for (const p of ['/api/mobile/v1/me', '/api/mobile/inbox', '/api/mobile/v1/edu/status', '/api/mobile/v1/inductions']) {
      const callsToP = rt.requestsOf(p)
      assert.strictEqual(callsToP.length, 1, p + ' 应请求 1 次')
      assert.strictEqual(callsToP[0].method, 'GET')
      assert.strictEqual(callsToP[0].header.Authorization, 'Bearer tok-1')
    }
    assert.strictEqual(calls.getMyEducationStatus, 1)
    assert.strictEqual(calls.listInductions, 1)
    assert.strictEqual(rt.requestsOf('/api/mobile/edu/status').length, 0)
    assert.strictEqual(rt.requestsOf('/api/mobile/inductions').length, 0)

    assert.strictEqual(page.data.eduStatusText, '已完成')
    assert.strictEqual(page.data.eduHasRecord, true)
    assert.strictEqual(page.data.eduStatusTag, 'tag-ok')
    const eduKv = Object.fromEntries(page.data.eduRows.map((r) => [r.label, r.value]))
    assert.strictEqual(eduKv['完成方式'], '审核通过（review_approved）')
    assert.strictEqual(eduKv['完成日期'], '2026-06-01')
    assert.strictEqual(eduKv['记录状态'], '有效')
    assert.strictEqual(eduKv['员工编号'], '101')
    assert.strictEqual(page.data.eduChannel, 'v1')

    assert.strictEqual(page.data.indRows.length, 1)
    assert.strictEqual(page.data.indRows[0].statusText, '待审批')
    assert.strictEqual(page.data.indRows[0].versionText, '教育版本 v2')
    assert.strictEqual(page.data.indRows[0].hiredText, '2026-05-20')
    assert.strictEqual(page.data.indChannel, 'v1')
    assert.strictEqual(page.data.pending, 3)
    assert.strictEqual(page.data.done, 7)
  })

  await test('P-ME-02 me edu NO_RECORD 真实无记录态：不报错、不误判已完成', async () => {
    const rt = createRuntime()
    rt.handler = async () => ({ statusCode: 200, data: { ok: true, data: { status: 'NO_RECORD', zeroIsReal: true } } })
    const page = rt.newPage('pages/me/me')
    await page.loadEduStatus()
    assert.strictEqual(page.data.eduHasRecord, false)
    assert.strictEqual(page.data.eduStatusCode, 'NO_RECORD')
    assert.strictEqual(page.data.eduStatusText, '暂无三级教育完成记录')
    assert.strictEqual(page.data.eduError, '')
    assert(page.data.eduEmptyText.includes('NO_RECORD'))
  })

  await test('P-ME-03 me edu detail 缺失字段以 — 占位，不编造完成方式/日期/员工编号', async () => {
    const rt = createRuntime()
    rt.handler = async () => ({ statusCode: 200, data: { ok: true, data: { status: 'completed', detail: {} } } })
    const page = rt.newPage('pages/me/me')
    await page.loadEduStatus()
    assert.strictEqual(page.data.eduRows.length, 4)
    for (const r of page.data.eduRows) assert.strictEqual(r.value, '—', r.label + ' 应为占位符')
  })

  await test('P-ME-04 me edu 403：标记 eduForbidden、报错无权限、零 legacy 回退', async () => {
    const rt = createRuntime()
    rt.handler = async (req) => req.path === '/api/mobile/v1/edu/status'
      ? { statusCode: 403, data: { ok: false, message: 'rbac denied' } }
      : { statusCode: 200, data: {} }
    const page = rt.newPage('pages/me/me')
    await page.loadEduStatus()
    assert.strictEqual(page.data.eduForbidden, true)
    assert(page.data.eduError.includes('无权限'))
    assert.strictEqual(rt.requestsOf('/api/mobile/edu/status').length, 0)
  })

  for (const st of [404, 501]) {
    await test('P-ME-05-' + st + ' me edu v1 ' + st + ' 受控回退 legacy /edu/status 一次并打标（legacy 失败也如实报错）', async () => {
      let legacyStatus = 200
      const rt = createRuntime()
      rt.handler = async (req) => {
        if (req.path === '/api/mobile/v1/edu/status') return { statusCode: st, data: { ok: false } }
        if (req.path === '/api/mobile/edu/status') {
          return legacyStatus === 200
            ? { statusCode: 200, data: { success: true, data: { status: 'completed', detail: { completion_method: 'manual', completed_date: '2026-01-02' } } } }
            : { statusCode: legacyStatus, data: { success: false } }
        }
        return { statusCode: 404, data: {} }
      }
      const page = rt.newPage('pages/me/me')
      await page.loadEduStatus()
      assert.strictEqual(rt.requestsOf('/api/mobile/edu/status').length, 1)
      assert.strictEqual(page.data.eduChannel, 'v1_failed_fallback_legacy')
      assert.strictEqual(page.data.eduHasRecord, true)
      assert.strictEqual(page.data.eduStatusText, '已完成')

      legacyStatus = 404
      await page.loadEduStatus()
      assert.strictEqual(rt.requestsOf('/api/mobile/edu/status').length, 2)
      assert.strictEqual(page.data.eduHasRecord, false)
      assert(page.data.eduError.includes('兼容旧通道'))
    })
  }

  await test('P-ME-06 me edu 网络超时：报错含超时、零 legacy 回退', async () => {
    const rt = createRuntime()
    rt.handler = async (req) => req.path === '/api/mobile/v1/edu/status'
      ? { fail: { errMsg: 'request:fail timeout' } }
      : { statusCode: 200, data: {} }
    const page = rt.newPage('pages/me/me')
    await page.loadEduStatus()
    assert(page.data.eduError.includes('超时'))
    assert.strictEqual(rt.requestsOf('/api/mobile/edu/status').length, 0)
  })

  await test('P-ME-07 me 入职审批分页：无 total 时按满页推断 hasMore，onLoadMoreInductions 传 page=2 追加', async () => {
    const rt = createRuntime()
    const mk = (start, count) => Array.from({ length: count }, (_, i) => ({ id: start + i, approval_status: i % 2 === 0 ? 'approved' : 'rejected', education_version: 1, hired_at: '2026-06-01T00:00:00Z' }))
    rt.handler = async (req) => {
      if (req.path === '/api/mobile/v1/inductions') {
        if (req.query.page === '1') return { statusCode: 200, data: indBody(mk(1, 10), 1) }
        if (req.query.page === '2') return { statusCode: 200, data: indBody(mk(11, 3), 2) }
      }
      return { statusCode: 404, data: {} }
    }
    const page = rt.newPage('pages/me/me')
    await page.loadInductions(true)
    assert.strictEqual(page.data.indRows.length, 10)
    assert.strictEqual(page.data.indHasMore, true)
    assert.strictEqual(page.data.indRows[0].statusText, '已通过')
    assert.strictEqual(page.data.indRows[1].statusText, '已驳回')

    page.onLoadMoreInductions()
    await waitFor(() => page.data.indRows.length === 13 && !page.data.indLoadingMore)
    const calls = rt.requestsOf('/api/mobile/v1/inductions')
    assert.strictEqual(calls.length, 2)
    assert.strictEqual(calls[1].query.page, '2')
    assert.strictEqual(calls[1].query.pageSize, '10')
    assert.strictEqual(page.data.indHasMore, false)
    assert.strictEqual(page.data.indError, '')
  })

  await test('P-ME-08 me 入职审批空列表如实空态', async () => {
    const rt = createRuntime()
    rt.handler = async () => ({ statusCode: 200, data: indBody([]) })
    const page = rt.newPage('pages/me/me')
    await page.loadInductions(true)
    assert.strictEqual(page.data.indRows.length, 0)
    assert.strictEqual(page.data.indEmptyText, '暂无本人入职审批记录')
    assert.strictEqual(page.data.indError, '')
  })

  for (const st of [403, 400, 409]) {
    await test('P-ME-09-' + st + ' me 入职审批 v1 ' + st + ' 如实报错且零 legacy 回退', async () => {
      const rt = createRuntime()
      rt.handler = async (req) => req.path === '/api/mobile/v1/inductions'
        ? { statusCode: st, data: { ok: false, message: 'induction error ' + st } }
        : { statusCode: 200, data: {} }
      const page = rt.newPage('pages/me/me')
      await page.loadInductions(true)
      assert(page.data.indError.length > 0)
      assert.strictEqual(page.data.indForbidden, st === 403)
      assert.strictEqual(rt.requestsOf('/api/mobile/inductions').length, 0)
    })
  }

  await test('P-ME-10 me onShow 并发 401 触发 T0A 单飞刷新：4 个业务请求同时 401 仅 1 次 POST refresh，重试全部用新 Token 成功', async () => {
    const rt = createRuntime({ session: { token: 'tok-old', refreshToken: 'rt-1', sessionId: 'sess-fixed-1' } })
    rt.handler = async (req) => {
      if (req.path === '/api/wechat-auth/refresh') {
        assert.strictEqual(req.method, 'POST')
        return { statusCode: 200, delayMs: 25, data: { success: true, data: { accessToken: 'tok-new', refreshToken: 'rt-2', expiresIn: 7200 } } }
      }
      if (req.header.Authorization === 'Bearer tok-old') {
        return { statusCode: 401, delayMs: 1, data: { success: false, message: 'expired' } }
      }
      assert.strictEqual(req.header.Authorization, 'Bearer tok-new', '重试必须携带新 Token')
      if (req.path === '/api/mobile/v1/me') {
        return { statusCode: 200, data: { success: true, employee: { employee_code: 'E01', name: '张三', department: '测试镇', role: '巡查员' } } }
      }
      if (req.path === '/api/mobile/inbox') return { statusCode: 200, data: { success: true, pending_count: 3, monthly_done_count: 7 } }
      if (req.path === '/api/mobile/v1/edu/status') return { statusCode: 200, data: eduCompletedBody() }
      if (req.path === '/api/mobile/v1/inductions') return { statusCode: 200, data: indBody([{ id: 9, approval_status: 'approved', education_version: 2 }]) }
      return { statusCode: 404, data: {} }
    }
    const page = rt.newPage('pages/me/me')
    page.onShow()
    await waitFor(() => !page.data.eduLoading && !page.data.indLoading && page.data.indRows.length === 1 && page.data.eduStatusText === '已完成' && page.data.pending === 3, 'T0A retry success')

    assert.strictEqual(rt.requestsOf('/api/wechat-auth/refresh').length, 1, '并发 401 必须共享同一个刷新请求（单飞）')
    for (const p of ['/api/mobile/v1/me', '/api/mobile/inbox', '/api/mobile/v1/edu/status', '/api/mobile/v1/inductions']) {
      assert.strictEqual(rt.requestsOf(p).length, 2, p + ' 初次 401 + 重试 1 次 = 2 次')
    }
    const stored = rt.wx.getStorageSync('hse_mp_session')
    assert.strictEqual(stored.token, 'tok-new')
    assert.strictEqual(stored.refreshToken, 'rt-2')
    assert.strictEqual(stored.sessionId, 'sess-fixed-1', '刷新 Token 不得改变 sessionId')
    for (const legacyPath of ['/api/mobile/me', '/api/mobile/edu/status', '/api/mobile/inductions', '/api/mobile/violation/list']) {
      assert.strictEqual(rt.requestsOf(legacyPath).length, 0, '401 不得回退旧接口 ' + legacyPath)
    }
  })

  await test('P-SWITCH-01 运行时 P04_V1_ENABLED=false：vio 列表 / me 入职+教育直走 legacy（零 v1 请求），详情本地 501 零请求', async () => {
    const rt = createRuntime()
    const p04 = rt.requireModule('api/p04PageSwitch')
    p04.P04_V1_ENABLED = false
    try {
      rt.handler = async (req) => {
        if (req.path === '/api/mobile/violation/list') {
          return { statusCode: 200, data: { success: true, records: [{ record_id: 'OLD-1', violation_people: '赵某' }] } }
        }
        if (req.path === '/api/mobile/inductions') {
          return { statusCode: 200, data: { success: true, rows: [{ id: 'OLD-IND', approval_status: 'approved' }] } }
        }
        if (req.path === '/api/mobile/edu/status') {
          return { statusCode: 200, data: { success: true, data: { status: 'NO_RECORD' } } }
        }
        return { statusCode: 404, data: {} }
      }

      const vio = rt.newPage('pages/vio/vio')
      await vio.loadLedger(true)
      assert.strictEqual(vio.data.ledgerChannel, 'legacy')
      assert.strictEqual(vio.data.ledgerItems.length, 1)
      assert.strictEqual(vio.data.ledgerItems[0].violatorText, '赵某')

      const me = rt.newPage('pages/me/me')
      await Promise.all([me.loadInductions(true), me.loadEduStatus()])
      assert.strictEqual(me.data.indChannel, 'legacy')
      assert.strictEqual(me.data.eduChannel, 'legacy')

      assert.strictEqual(rt.v1TvListCalls().length, 0)
      assert.strictEqual(rt.requestsOf('/api/mobile/v1/inductions').length, 0)
      assert.strictEqual(rt.requestsOf('/api/mobile/v1/edu/status').length, 0)
      assert.strictEqual(rt.requestsOf('/api/mobile/violation/list').length, 1)
      assert.strictEqual(rt.requestsOf('/api/mobile/inductions').length, 1)
      assert.strictEqual(rt.requestsOf('/api/mobile/edu/status').length, 1)

      const before = rt.requests.length
      const detail = await rt.requireModule('api/p06PageSwitch').loadThreeViolationDetailPage(123)
      assert.strictEqual(detail.res.status, 501)
      assert.strictEqual(rt.requests.length, before, '开关关闭时详情不得发任何网络请求')
    } finally {
      p04.P04_V1_ENABLED = true
    }
  })

  await test('P-P05-01 P05 四个 LegacyShape 切换函数运行时可用：v1 200 走 v1、v1 404 回退 legacy 并打标', async () => {
    let v1Available = true
    const rt = createRuntime()
    rt.handler = async (req) => {
      const v1Map = {
        '/api/mobile/v1/patrol/records': { ok: true, data: { rows: [{ id: 1, township_code: 'T1', inspected_at: '2026-12-01T00:00:00Z' }], pageSize: 20 } },
        '/api/mobile/v1/summary': { ok: true, data: { todayStats: { patrolCount: 4, hazardOpen: 1, trainingCompleted: 2 }, moduleStatus: {}, pendingTodos: {} } },
        '/api/mobile/v1/me': { success: true, employee: { name: '张三' } },
        '/api/mobile/v1/training/activities': { ok: true, data: { rows: [{ id: 5, batch_no: 'B1', kind: 'daily_training', submitter_name: '张三', review_status: 'approved' }] } },
      }
      const legacyMap = {
        '/api/mobile/patrol/records': { success: true, records: [{ record_id: 'OLD-R1' }] },
        '/api/mobile/summary': { success: true, today_patrol_count: 9 },
        '/api/mobile/me': { success: true, employee: { name: '张三-legacy' } },
        '/api/mobile/training/list': { success: true, groups: [] },
      }
      if (v1Map[req.path]) {
        return v1Available
          ? { statusCode: 200, data: v1Map[req.path] }
          : { statusCode: 404, data: { ok: false } }
      }
      if (legacyMap[req.path]) return { statusCode: 200, data: legacyMap[req.path] }
      return { statusCode: 404, data: {} }
    }
    const p04 = rt.requireModule('api/p04PageSwitch')
    const runAll = async () => [
      await p04.loadPatrolRecordsLegacyShape({ offset: 0, limit: 20 }),
      await p04.loadHomeSummaryLegacyShape(),
      await p04.loadMeLegacyShape(),
      await p04.loadTrainingListLegacyShape({ kind: 'all' }),
    ]

    const v1Results = await runAll()
    for (const r of v1Results) assert.strictEqual(r.channel, 'v1')
    assert.strictEqual(v1Results[0].res.data.records[0].record_id, '1')
    assert.strictEqual(v1Results[1].res.data.today_patrol_count, 4)
    assert.strictEqual(v1Results[2].res.data.employee.name, '张三')
    assert.strictEqual(v1Results[3].res.data.groups.length, 1)

    v1Available = false
    const fbResults = await runAll()
    for (const r of fbResults) assert.strictEqual(r.channel, 'v1_failed_fallback_legacy')
    assert.strictEqual(fbResults[0].res.data.records[0].record_id, 'OLD-R1')
    assert.strictEqual(fbResults[1].res.data.today_patrol_count, 9)
    assert.strictEqual(fbResults[2].res.data.employee.name, '张三-legacy')
  })

  await test('G-01 全局写保护：所有运行时 wx.request 中非刷新 POST 为 0、/api/mobile/v1/* 下 POST 为 0', async () => {
    const postRequests = GLOBAL_HTTP_LOG.filter((r) => r.method === 'POST')
    for (const r of postRequests) {
      assert.strictEqual(r.path, '/api/wechat-auth/refresh', '除 T0A Token 刷新外不得发起任何 POST: ' + r.method + ' ' + r.url)
    }
    const v1Posts = GLOBAL_HTTP_LOG.filter((r) => r.path.startsWith('/api/mobile/v1/') && r.method !== 'GET')
    assert.strictEqual(v1Posts.length, 0, 'v1 接口只允许 GET 只读调用')
    console.log('        [WRITE_GUARD] 累计模拟 HTTP 请求 ' + GLOBAL_HTTP_LOG.length + ' 次；POST 总数=' + postRequests.length + '（全部为 /api/wechat-auth/refresh）')
  })

  // ==================== 四、TypeScript 基线对比 ====================
  await test('T-01 tsc --noEmit 诊断不新增：基线 33 条多重集对比 added=0 且 current<=33，本轮 4 文件 0 error', async () => {
    const tscBin = path.join(ROOT, 'server', 'node_modules', 'typescript', 'bin', 'tsc')
    const res = spawnSync(process.execPath, [tscBin, '-p', path.join(ROOT, 'miniprogram', 'tsconfig.json'), '--noEmit'], {
      cwd: ROOT,
      encoding: 'utf8',
      maxBuffer: 32 * 1024 * 1024,
    })
    const raw = (res.stdout || '') + '\n' + (res.stderr || '')
    const lines = raw.split(/\r?\n/).filter((l) => /error TS\d+:/.test(l))
    const normalize = (l) => l.replace(/^.*?\(\d+,\d+\):\s*/, '').trim()
    const current = lines.map(normalize)

    const countMap = (arr) => {
      const m = new Map()
      for (const s of arr) m.set(s, (m.get(s) || 0) + 1)
      return m
    }
    const baseMap = countMap(TSC_BASELINE_33)
    const curMap = countMap(current)
    const added = []
    for (const [k, n] of curMap.entries()) {
      const b = baseMap.get(k) || 0
      for (let i = b; i < n; i++) added.push(k)
    }
    const removedCount = (() => {
      let rem = 0
      for (const [k, n] of baseMap.entries()) rem += Math.max(0, n - (curMap.get(k) || 0))
      return rem
    })()

    const ownPatterns = [/p06PageSwitch\.ts/, /pages[\/\\]vio[\/\\]vio\.ts/, /pages[\/\\]me[\/\\]me\.ts/, /mobileV1ThreeViolations\.ts/]
    const ownErrors = lines.filter((l) => ownPatterns.some((re) => re.test(l)))
    console.log('        [TSC] baseline=' + TSC_BASELINE_33.length + ' current=' + current.length + ' added=' + added.length + ' removed=' + removedCount + ' (tsc 预期非零退出码=' + res.status + ')')
    if (added.length) console.log('        [TSC ADDED]\n        ' + added.join('\n        '))
    assert.strictEqual(added.length, 0, '出现新增 tsc 诊断: ' + added.join(' | '))
    assert(current.length <= TSC_BASELINE_33.length, 'tsc 诊断总数不应超过基线 33')
    assert.strictEqual(ownErrors.length, 0, '本轮修改文件存在 tsc error: ' + ownErrors.join(' | '))
  })

  const pass = results.filter((x) => x[0] === 'PASS').length
  const fail = results.filter((x) => x[0] === 'FAIL').length
  console.log('\nDEVICE_VERIFIED=' + DEVICE_VERIFIED + ' (Node 内编译执行真实 TS 页面方法与真实 request.ts/session.ts 状态机，仅 wx 传输/存储打桩；非微信开发者工具与真机)')
  console.log('SUMMARY: total=' + results.length + ' pass=' + pass + ' fail=' + fail)
  process.exitCode = fail === 0 ? 0 : 1
}

main().catch((e) => {
  console.error('FATAL', e)
  process.exit(1)
})
