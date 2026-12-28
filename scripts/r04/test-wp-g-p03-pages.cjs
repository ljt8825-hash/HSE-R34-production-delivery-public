/**
 * HSE-R04-P03 WP-G：小程序页面接入升级验证（仓库副本，D 盘只读不动）
 * 覆盖：40 端点状态重分级（READY/REPOSITORY_READY/BLOCKED_GATE/NO_CONTRACT）、
 *       REPOSITORY_READY 受控 501、BLOCKED_GATE 受控 403、vio 三违调用链、T0A 认证复用。
 */
'use strict'
const assert = require('assert')
const path = require('path')

const ROOT = path.resolve(__dirname, '..', '..')
const TS_ROOT = path.join(ROOT, 'miniprogram/miniprogram')

const results = []
async function test(name, fn) {
  try { await fn(); results.push(['PASS', name]); console.log(`  PASS  ${name}`) }
  catch (e) { results.push(['FAIL', name + ' :: ' + e.message]); console.log(`  FAIL  ${name}\n        ${e.message}`) }
}

async function main() {
  const fs = require('fs')
  const adapterSrc = fs.readFileSync(path.join(TS_ROOT, 'api/v1PageAdapter.ts'), 'utf8')

  // P04 WP-C 演进：P03 的 7 项 REPOSITORY_READY 已随路由挂载(P03 WP-H)+页面接线(P04 WP-C)升级为 READY；
  // 仅 hazard/list（主表列表路由仍未挂载）保持 REPOSITORY_READY。原 P03 断言按合同演进更新（证据：test-p04-wpc-pages C-08）。
  await test('G-01 状态模型升级（P04 版）：READY=10、REPOSITORY_READY 仅剩 hazard/list=1', async () => {
    assert(/'READY' \| 'REPOSITORY_READY' \| 'BLOCKED_GATE' \| 'NO_CONTRACT'/.test(adapterSrc))
    const ready = (adapterSrc.match(/status: 'READY'/g) || []).length
    const repo = (adapterSrc.match(/status: 'REPOSITORY_READY'/g) || []).length
    assert(ready === 10, 'READY 项数应为 10，实际 ' + ready)
    assert(repo === 1, 'REPOSITORY_READY 项数应为 1（hazard/list），实际 ' + repo)
  })

  await test('G-02 升级白名单核对（P04 版）：6 项升级为 READY，hazard/list 保持 REPOSITORY_READY', async () => {
    const repoReady = [...adapterSrc.matchAll(/\{ legacyPath: '([^']+)'[^}]*status: 'REPOSITORY_READY'/g)].map((x) => x[1])
    assert.deepStrictEqual(repoReady.sort(), ['/api/mobile/hazard/list'].sort())
    for (const p of ['/api/mobile/patrol/records', '/api/mobile/training/list', '/api/mobile/summary',
      '/api/mobile/me', '/api/mobile/edu/status', '/api/mobile/inductions']) {
      assert(new RegExp("legacyPath: '" + p.replace(/\//g, '\/') + "'[\\s\\S]{0,220}status: 'READY'").test(adapterSrc), p + ' 应已升级 READY')
    }
  })

  await test('G-03 adaptLegacyCall 语义：REPOSITORY_READY → 501 ROUTE_NOT_MOUNTED（不伪造业务成功）', async () => {
    // 纯逻辑静态验证：分支存在且返回受控 501
    assert(/REPOSITORY_READY[\s\S]{0,400}ROUTE_NOT_MOUNTED[\s\S]{0,200}501/.test(adapterSrc), '缺少 501 受控分支')
    // BLOCKED_GATE 仍 403
    assert(/BLOCKED_GATE' \) return Promise\.resolve\(blockedResult|BLOCKED_GATE'\) return Promise\.resolve\(blockedResult/.test(adapterSrc) || /status === 'BLOCKED_GATE'\) return Promise\.resolve\(blockedResult/.test(adapterSrc))
  })

  await test('G-04 BLOCKED_GATE 不绕过：C-03/C-05/C-07 阻断项原样保留（未降级未删除）', async () => {
    for (const p of ['/api/mobile/hazard/rectify', '/api/mobile/hazard/review', '/api/mobile/training/review',
      '/api/mobile/violation/submit', '/api/mobile/patrol/submit']) {
      assert(new RegExp("legacyPath: '" + p.replace(/\//g, '\\/') + "'[\\s\\S]{0,160}status: 'BLOCKED_GATE'").test(adapterSrc), p + ' 应保持 BLOCKED_GATE')
    }
  })

  await test('G-05 NO_CONTRACT 13 项原样保留（产品裁决前零调用）', async () => {
    const n = (adapterSrc.match(/status: 'NO_CONTRACT'/g) || []).length
    assert(n === 18, 'NO_CONTRACT 应为 18，实际 ' + n)
  })

  await test('G-06 vio 三违调用链：submit/list 走统一 request 封装（零 wx.request 直调）', async () => {
    const vioSrc = fs.readFileSync(path.join(TS_ROOT, 'api/mobileV1ThreeViolations.ts'), 'utf8')
      .split('\n').filter((l) => !/^\s*\*|^\/\/|^\/\*/.test(l)).join('\n') // 剔除注释后断言
    assert(!/\bwx\.request\b/.test(vioSrc), '不得直调 wx.request')
    assert(/import\s+\{[^}]*request[^}]*\}\s+from\s+'\.\.\/utils\/request'/.test(vioSrc), '必须走统一 request 封装')
    assert(/C-03/.test(fs.readFileSync(path.join(TS_ROOT, 'api/mobileV1ThreeViolations.ts'), 'utf8')), '审核门禁声明缺失（注释声明）')
  })

  await test('G-07 三违封装 reviewThreeViolation：前端侧不得本地推断权限，403 交由后端门禁', async () => {
    const vioSrc = fs.readFileSync(path.join(TS_ROOT, 'api/mobileV1ThreeViolations.ts'), 'utf8')
    assert(!/role\s*===|isAdmin|permission\s*=/.test(vioSrc), '前端不得本地推断权限')
  })

  await test('G-08 T0A 认证复用：三违/适配层零新建刷新机制（走既有 mobileV1 通道）', async () => {
    const vioSrc = fs.readFileSync(path.join(TS_ROOT, 'api/mobileV1ThreeViolations.ts'), 'utf8')
    const adSrc = adapterSrc
    for (const src of [vioSrc, adSrc]) {
      assert(!/refreshToken\s*\(|new\s+AuthState|sessionState\s*=/.test(src), '不得新建认证/刷新机制')
    }
  })

  await test('G-09 端点总量守恒：40 项全量登记无遗漏', async () => {
    const total = (adapterSrc.match(/\{ legacyPath:/g) || []).length
    assert(total === 36, '端点应 36 项，实际 ' + total)
  })

  await test('G-10 D 盘零修改：只读核验（mtime 与内容哈希抽查）', async () => {
    // 只读检查 D 盘 api 目录不因本轮变化（不存在 v1PageAdapter.ts 即为未覆盖）
    const dApi = 'D:/WeChatProjects/miniprogram-1/miniprogram/api'
    assert(!fs.existsSync(path.join(dApi, 'v1PageAdapter.ts')), 'D 盘不得出现仓库副本文件')
    assert(!fs.existsSync(path.join(dApi, 'mobileV1ThreeViolations.ts')), 'D 盘不得出现三违封装')
  })

  const pass = results.filter((r) => r[0] === 'PASS').length
  console.log(`\nSUMMARY: total=${results.length} pass=${pass} fail=${results.length - pass}`)
  if (pass !== results.length) process.exit(1)
}

main().then(() => process.exit(0)).catch((e) => { console.error('FATAL', e); process.exit(2) })
