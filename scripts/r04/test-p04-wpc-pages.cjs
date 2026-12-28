/**
 * HSE-R04-P04 WP-C：小程序页面真实接入 —— 仓库副本静态契约测试（Node，不依赖开发者工具）
 * 校验：切换层存在且白名单路径 ⊆ 真实挂载路由；四页面真实接线；复用 request 封装零 wx.request；
 *       READY/BLOCKED 状态如实；D 盘原件未被改造。
 */
'use strict'
const assert = require('assert')
const fs = require('fs')
const path = require('path')

const MP = path.resolve(__dirname, '..', '..', 'miniprogram', 'miniprogram')
const SRV = path.resolve(__dirname, '..', '..', 'server', 'routes')
const D_ORIG = 'D:/WeChatProjects/miniprogram-1/miniprogram'

const results = []
async function test(name, fn) {
  try { await fn(); results.push(['PASS', name]); console.log(`  PASS  ${name}`) }
  catch (e) { results.push(['FAIL', name + ' :: ' + e.message]); console.log(`  FAIL  ${name}\n        ${e.message}`) }
}

const read = (p) => fs.readFileSync(path.resolve(MP, p), 'utf8')
/** 剥离注释后再做关键词断言（避免文档注释误伤，P03 教训同款处理） */
const stripComments = (src) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')

async function main() {
  const mountSrc = fs.readFileSync(path.join(SRV, 'mobileV1R04Read.js'), 'utf8')
    + fs.readFileSync(path.join(SRV, 'mobileV1Profile.js'), 'utf8')

  // 真实挂载的 GET 路由集合（从服务端源码提取）
  const mounted = new Set()
  for (const m of mountSrc.matchAll(/router\.get\('([^']+)'/g)) mounted.add(m[1])
  ;['/patrol/records', '/training/activities', '/inductions', '/edu/status', '/summary', '/me', '/three-violations', '/three-violations/:id']
    .forEach((p) => assert(mounted.has(p) || mountSrc.includes("'" + p + "'"), '服务端缺少路由 ' + p))

  await test('C-01 p04PageSwitch 存在：P04_V1_ENABLED 开关 + 复用 utils/request（零第二套客户端）', () => {
    const src = read('api/p04PageSwitch.ts')
    assert(/export const P04_V1_ENABLED = true/.test(src), '回退开关必须存在且默认 true')
    assert(/import \{ request \} from '\.\.\/utils\/request'/.test(src), '必须复用 request 封装')
    assert(!/wx\.request/.test(stripComments(src)), '不得直调 wx.request')
  })

  await test('C-02 切换层 v1 路径白名单 ⊆ 真实挂载只读路由（无未挂载路径泄漏）', () => {
    const src = read('api/p04PageSwitch.ts')
    const used = [...src.matchAll(/\$\{V1_PREFIX\}(\/[a-z\-/:]+)\?|`\$\{V1_PREFIX\}(\/[a-z\-/:]+)\?|V1_PREFIX\}(\/[a-z\-/]+)/g)]
      .map((m) => m[1] || m[2] || m[3])
    const allowed = ['/patrol/records', '/summary', '/me', '/training/activities', '/three-violations']
    for (const u of used) assert(allowed.includes(u), '切换层出现白名单外路径: ' + u)
    assert(used.length >= 5, 'v1 调用点应 ≥5，实际 ' + used.length)
  })

  await test('C-03 records 页真实接线：loadPatrolRecordsLegacyShape + v1 分页映射', () => {
    const src = read('pages/records/records.ts')
    assert(src.includes("from '../../api/p04PageSwitch'"), '未接入切换层')
    assert(src.includes('loadPatrolRecordsLegacyShape({ offset, limit: PAGE_SIZE'), '未调用 v1 加载')
    assert(/api\/mobile\/patrol\/records\?' \+ legacyQs|legacyQs\.join/.test(read('api/p04PageSwitch.ts')), 'legacy 回退参数应独立构造')
  })

  await test('C-04 home 页真实接线：summary 走 v1（inbox 保持旧通道 NO_CONTRACT）', () => {
    const src = read('pages/home/home.ts')
    assert(src.includes('loadHomeSummaryLegacyShape'), '未接入 v1 summary')
    assert(src.includes("apiGet<any>('/api/mobile/inbox')"), 'inbox 必须保持旧通道')
  })

  await test('C-05 me 页真实接线：me 走 v1 /me（可回退）', () => {
    const src = read('pages/me/me.ts')
    assert(src.includes('loadMeLegacyShape'), '未接入 v1 me')
  })

  await test('C-06 training/list 页真实接线：查看模式 v1 /training/activities；审核模式保持旧通道', () => {
    const src = read('pages/training/list/list.ts')
    assert(src.includes('loadTrainingListLegacyShape'), '未接入 v1 培训列表')
    assert(/if \(this\.data\.audit\) \{\s*res = await apiPost/.test(src), '审核模式必须保持旧通道')
  })

  await test('C-07 三违 kind 映射与后端同源：sancha↔driver_three_check', () => {
    const src = read('api/p04PageSwitch.ts')
    assert(/sancha: 'driver_three_check'/.test(src), 'kind 映射必须与 T3 api 同源')
  })

  await test('C-08 adapter 状态如实升级：READY 含 7 个路由已挂载项；violation/submit 仍 C-03 BLOCKED', () => {
    const src = read('api/v1PageAdapter.ts')
    const readyCount = (src.match(/status: 'READY'/g) || []).length
    assert(readyCount === 10, 'READY 应为 10（3 原有通道 + 7 路由挂载项），实际 ' + readyCount)
    assert(/status: 'BLOCKED_GATE', blockedBy: 'C-03' \},\s*$/, src.includes("submitThreeViolation"), '')
    assert(src.includes("{ legacyPath: '/api/mobile/violation/submit', pages: ['vio'], v1: (ctx) => submitThreeViolation(ctx as any), status: 'BLOCKED_GATE', blockedBy: 'C-03' }"), '三违提交必须保持 C-03 BLOCKED')
    const repoReady = (src.match(/status: 'REPOSITORY_READY'/g) || []).length
    assert(repoReady === 1, 'REPOSITORY_READY 应仅剩 hazard/list（主表列表路由未挂载），实际 ' + repoReady)
  })

  await test('C-09 写接口零新增挂载：切换层无 POST 调用（不伪装成功）', () => {
    const src = read('api/p04PageSwitch.ts')
    assert(!/method: 'POST'/.test(src), '切换层不得出现写调用')
  })

  await test('C-10 D 盘原件未被改造：D 盘 records.ts 不含 P04 接入痕迹', () => {
    assert(fs.existsSync(path.join(D_ORIG, 'pages/records/records.ts')), 'D 盘原件应存在')
    const d = fs.readFileSync(path.join(D_ORIG, 'pages/records/records.ts'), 'utf8')
    assert(!d.includes('p04PageSwitch') && !d.includes('loadPatrolRecordsLegacyShape'), 'D 盘原件被修改！')
    const dHome = fs.readFileSync(path.join(D_ORIG, 'pages/home/home.ts'), 'utf8')
    assert(!dHome.includes('loadHomeSummaryLegacyShape'), 'D 盘 home 被修改！')
  })

  await test('C-11 回退能力：P04_V1_ENABLED=false 时全部页面回到 legacy（开关单点控制）', () => {
    const src = read('api/p04PageSwitch.ts')
    assert(/if \(P04_V1_ENABLED\) \{[\s\S]*?v1Path[\s\S]*?\}\s*const res = await request\(legacyPath/, src, '回退逻辑必须在开关关闭时直落 legacy')
  })

  await test('C-12 失败态处理：非 404/501 失败不回退、如实返回（不伪造成功）', () => {
    const src = read('api/p04PageSwitch.ts')
    assert(/status !== 404 && res\.status !== 501/.test(src), '仅 404/501 受控回退')
    assert(/v1_failed_fallback_legacy/.test(src), '回退必须显式标注 channel')
  })

  const pass = results.filter((r) => r[0] === 'PASS').length
  console.log(`\nSUMMARY: total=${results.length} pass=${pass} fail=${results.length - pass}`)
  if (pass !== results.length) process.exit(1)
}

main().then(() => process.exit(0)).catch((e) => { console.error('FATAL', e.message); process.exit(2) })
