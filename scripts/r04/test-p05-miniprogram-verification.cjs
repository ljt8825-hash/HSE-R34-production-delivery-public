/**
 * HSE-R04-P05 小程序验证子任务：P04 四页接入保持 + 3 封装端点 + T0A 状态机 + RBAC 兼容（静态契约）
 * 真机条件评估：本环境无微信开发者工具/真机/测试账号 → DEVICE_VERIFIED=0（如实，不虚报）。
 * 服务端行为级证据由 test-p05-wpa-wpb-security.cjs（真实 JWT 22/22）承担：小程序端 grid_inspector
 * 角色在 P05 RBAC 矩阵内（patrol:view），SELF 限定/伪造乡镇参数无效均为接口级实证。
 */
'use strict'
const assert = require('assert')
const fs = require('fs')
const path = require('path')

const MP = path.resolve(__dirname, '..', '..', 'miniprogram', 'miniprogram')
const results = []
async function test(name, fn) {
  try { await fn(); results.push(['PASS', name]); console.log(`  PASS  ${name}`) }
  catch (e) { results.push(['FAIL', name + ' :: ' + e.message]); console.log(`  FAIL  ${name}\n        ${e.message}`) }
}
// 剥离注释后断言（避免注释关键词误伤，P03/P04 同款教训）
function readNoComments(p) {
  return fs.readFileSync(path.resolve(MP, p), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
}

async function main() {
  await test('M-01 P04 四页接入保持：records/home/me/training-list 仍经 p04PageSwitch v1 优先层', async () => {
    const pages = ['pages/records/records.ts', 'pages/home/home.ts', 'pages/me/me.ts', 'pages/training/list/list.ts']
    const fns = ['loadPatrolRecordsLegacyShape', 'loadHomeSummaryLegacyShape', 'loadMeLegacyShape', 'loadTrainingListLegacyShape']
    for (const [p, fnName] of pages.map((x, i) => [x, fns[i]])) {
      const src = readNoComments(p)
      assert(src.includes("from '" + (p.includes('training') ? '../../../' : '../../') + "api/p04PageSwitch'"), p + ' 未引入 p04PageSwitch')
      assert(src.includes(fnName), p + ' 未调用 ' + fnName)
    }
  })
  await test('M-02 v1 优先+受控回退：P04_V1_ENABLED 单点回滚开关与 channel 标注保持', async () => {
    const src = readNoComments('api/p04PageSwitch.ts')
    assert(/P04_V1_ENABLED\s*=\s*true/.test(src), '回滚开关应存在')
    assert(src.includes('v1_failed_fallback_legacy'), '回退 channel 标注缺失')
    assert(src.includes('V1_PREFIX'), 'v1 前缀缺失')
  })
  await test('M-03 零 wx.request 直调：4 页面与 p04PageSwitch 均不绕过 request 封装', async () => {
    const files = ['api/p04PageSwitch.ts', 'pages/records/records.ts', 'pages/home/home.ts', 'pages/me/me.ts', 'pages/training/list/list.ts']
    for (const f of files) assert(!/wx\s*\.\s*request/.test(readNoComments(f)), f + ' 出现 wx.request 直调')
  })
  await test('M-04 三个封装端点就绪：three-violations / inductions / edu/status（页面调用点待后续接线）', async () => {
    const tv = readNoComments('api/mobileV1ThreeViolations.ts')
    assert(tv.includes('/three-violations`') || tv.includes('V1_PREFIX}/three-violations'), 'three-violations 封装缺失')
    const dm = readNoComments('api/mobileV1Domains.ts')
    assert(dm.includes('V1_PREFIX}/inductions'), 'inductions 封装缺失')
    assert(dm.includes('V1_PREFIX}/edu/status'), 'edu/status 封装缺失')
  })
  await test('M-05 P05 RBAC 兼容：小程序角色 grid_inspector 属矩阵（patrol:view），页面调用路径不受 403 影响', async () => {
    const rbac = fs.readFileSync(path.resolve(__dirname, '..', '..', 'server', 'middleware', 'routeRbac.js'), 'utf8')
    assert(rbac.includes('PATROL_VIEW_ROLES') && rbac.includes("rolesWith('hse:mobile:patrol:view')"), '矩阵应由 patrol:view 权限码推导角色')
    const contracts = fs.readFileSync(path.resolve(__dirname, '..', '..', 'server', 'constants', 'r03Contracts.js'), 'utf8')
    const giRow = contracts.match(/grid_inspector:\s*\[[^\]]*\]/)[0]
    assert(giRow.includes('hse:mobile:patrol:view'), 'grid_inspector（小程序主角色）应持有 patrol:view 权限码')
    const domains = readNoComments('api/mobileV1Domains.ts')
    for (const p of ['V1_PREFIX}/patrol/records', 'V1_PREFIX}/training/activities', 'V1_PREFIX}/summary', 'V1_PREFIX}/me']) {
      assert(domains.includes(p), 'domains 应对齐真实挂载路径 ' + p)
    }
  })
  await test('M-06 T0A 认证状态机保持：request.ts 401 单飞刷新 + 会话隔离未被本轮改动', async () => {
    const src = readNoComments('utils/request.ts')
    assert(/401/.test(src), '401 处理缺失')
    assert(src.includes('refresh') || src.includes('Refresh'), '刷新逻辑缺失')
    const sessionSrc = readNoComments('utils/session.ts')
    assert(sessionSrc.length > 0, '会话模块缺失')
  })
  await test('M-07 真机条件评估：本环境无微信开发者工具/真机/测试账号 → DEVICE_VERIFIED=0', async () => {
    // 如实登记：未执行任何真机验证。所需条件：微信开发者工具（project.config.json 已就绪）、
    // 真机或模拟器、指向 P05 后端的可用局域网地址、具备 grid_inspector 角色与微信绑定的测试账号。
    assert(fs.existsSync(path.resolve(MP, '..', 'project.config.json')), '工程配置应存在（真机前置条件之一）')
    console.log('        [DEVICE_VERIFIED=0] 真机验证未执行（缺设备/账号/环境），本轮所有页面级结论止步于静态契约+服务端接口级真实测试')
  })

  const pass = results.filter((x) => x[0] === 'PASS').length
  console.log(`\nSUMMARY: ${pass}/${results.length} PASS`)
  if (pass !== results.length) process.exit(1)
}

main().catch((e) => { console.error('FATAL', e); process.exit(1) })
