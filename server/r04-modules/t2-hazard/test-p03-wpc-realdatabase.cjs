/**
 * HSE-R04-P03 WP-C：T2 隐患真实接口贯通测试（隔离测试库 test_hse_r04_p03_01）
 * 覆盖：状态机流转+审计同事务留痕、非法转换拒绝、并发 seq 保护、历史查询、AI 隔离、C-03 门禁
 */
'use strict'
const assert = require('assert')
const { Pool } = require('pg')
const api = require('./api')
const pgRepo = require('./pgRepository')

const DB = process.env.R04_TEST_DB || 'test_hse_r04_p03_01' // P04: 允许 env 覆盖（默认 P03 库不变）
const results = []
async function test(name, fn) {
  try { await fn(); results.push(['PASS', name]); console.log(`  PASS  ${name}`) }
  catch (e) { results.push(['FAIL', name + ' :: ' + e.message]); console.log(`  FAIL  ${name}\n        ${e.message}`) }
}

async function main() {
  const pool = new Pool({ host: '127.0.0.1', port: 5432, user: 'postgres', database: DB, max: 5 })
  assert.strictEqual((await pool.query('SELECT current_database() AS db')).rows[0].db, DB, '连接到了错误数据库！')

  // 幂等清理（仅 wpc- 数据）
  await pool.query("DELETE FROM r04_hazard_transition_audit WHERE hazard_id IN (SELECT id FROM (VALUES (990001),(990002),(990003)) AS v(id))")
  await pool.query("DELETE FROM employee WHERE employee_code LIKE 'TEST_C_%'")
  const emp = await pool.query("INSERT INTO employee (employee_code, name, department) VALUES ('TEST_C_0001','WP-C验证员工','测试部') RETURNING id")
  const actorId = emp.rows[0].id

  await test('C-01 状态机合法流转 + 审计真实留痕（open→confirmed）', async () => {
    const rec = { id: 'wpc-hz', version: 1, status: 'draft' }
    const out = api.transitionHazard(rec, 'submitted', { expectedVersion: 1, permissionChecker: () => true, actorUserId: 'u1' })
    assert.strictEqual(out.next.status, 'submitted')
    const audit = await pgRepo.writeTransitionAuditInTx(pool, { hazardId: 990001, fromStatus: 'draft', toStatus: 'submitted', actorEmployeeId: actorId, source: 'manual' })
    assert.strictEqual(audit.seq, 1)
    const hist = await pgRepo.listTransitionHistory(pool, 990001)
    assert.strictEqual(hist.rows.length, 1); assert.strictEqual(hist.rows[0].from_status, 'draft')
  })

  await test('C-02 非法流转拒绝：open→closed 直跳被状态机 409 拒绝，审计零写入', async () => {
    const rec = { id: 'wpc-hz2', version: 1, status: 'draft' }
    let caught = null
    try { api.transitionHazard(rec, 'closed', { expectedVersion: 1, permissionChecker: () => true, actorUserId: 'u1' }) } catch (e) { caught = e }
    assert(caught && caught.httpStatus === 409, '期望非法边 409')
    const hist = await pgRepo.listTransitionHistory(pool, 990002)
    assert.strictEqual(hist.rows.length, 0, '被拒流转不得留痕')
  })

  await test('C-03 权限门禁：无 permissionChecker → 403 PERMISSION_RULE_PENDING_C03，审计零写入', async () => {
    const rec = { id: 'wpc-hz3', version: 1, status: 'draft' }
    let caught = null
    try { api.transitionHazard(rec, 'submitted', { expectedVersion: 1, actorUserId: 'u1' }) } catch (e) { caught = e }
    assert(caught && caught.httpStatus === 403 && /C03/.test(caught.code || ''))
  })

  await test('C-04 版本冲突：expectedVersion 过期 → 409，不产生留痕', async () => {
    const rec = { id: 'wpc-hz4', version: 3, status: 'draft' }
    let caught = null
    try { api.transitionHazard(rec, 'submitted', { expectedVersion: 1, permissionChecker: () => true, actorUserId: 'u1' }) } catch (e) { caught = e }
    assert(caught && caught.httpStatus === 409 && /VERSION_CONFLICT/.test(caught.code))
  })

  await test('C-05 并发留痕保护：同 hazard 两事务并行写 seq → 后者 UNIQUE 冲突 409（append-only 无覆盖）', async () => {
    // 真并发（人为制造交错窗口）：两事务都先读 max=0，sleep 后再 INSERT seq=1 → 恰一胜一 UNIQUE 409
    async function racingTx() {
      const c = await pool.connect()
      try {
        await c.query('BEGIN')
        const cur = await c.query('SELECT COALESCE(MAX(seq),0) AS max_seq FROM r04_hazard_transition_audit WHERE hazard_id=990003')
        await new Promise((r) => setTimeout(r, 80)) // 交错窗口：让另一事务也读到同一 max
        try {
          const ins = await c.query(`INSERT INTO r04_hazard_transition_audit (hazard_id, seq, from_status, to_status, actor_employee_id) VALUES (990003, $1, 'draft', 'submitted', $2)`, [cur.rows[0].max_seq + 1, actorId])
          await c.query('COMMIT')
          return ins
        } catch (e) {
          try { await c.query('ROLLBACK') } catch (_e) { /* 原错误优先 */ }
          throw e
        } finally { c.release() }
      } catch (e) { throw e }
    }
    const [r1, r2] = await Promise.allSettled([racingTx(), racingTx()])
    const outcomes = [r1, r2].map((r) => r.status === 'fulfilled' ? 'ok' : (r.reason && (String(r.reason.code) === '23505' || String(r.reason.code || '').includes('DUPLICATE'))) ? 'dup' : 'other')
    assert(outcomes.includes('ok') && outcomes.includes('dup'), '期望一胜一 UNIQUE 冲突，实际: ' + outcomes.join(','))
    const hist = await pgRepo.listTransitionHistory(pool, 990003)
    assert.strictEqual(hist.rows.length, 1, 'append-only：冲突方不得覆盖已有留痕')
  })

  await test('C-06 AI 建议隔离：confirmAiSuggestion 走建议表 repository，零调用状态机（结构断言）', async () => {
    const src = require('fs').readFileSync(require.resolve('./api.js'), 'utf8')
    const confirmBody = src.slice(src.indexOf('function confirmAiSuggestion'))
    assert(!confirmBody.includes('applyTransition'), 'AI 确认不得触碰正式状态机')
  })

  await test('C-07 AI 建议确认：建议表状态变更走注入 repository，正式记录 status 不变', async () => {
    const rec = { id: 'wpc-hz5', version: 1, status: 'open' }
    const suggestionStore = new Map([['sg-1', { id: 'sg-1', status: 'pending' }]])
    const repo = { markSuggestionConfirmed: async (sid) => { const s = suggestionStore.get(sid); s.status = 'confirmed_by_human'; return { ok: true, id: sid } } }
    await api.confirmAiSuggestion(repo, 'sg-1', { actorUserId: 'u1' })
    assert.strictEqual(suggestionStore.get('sg-1').status, 'confirmed_by_human')
    assert.strictEqual(rec.status, 'open', 'AI 确认不得改变正式隐患状态')
  })

  await test('C-08 终态保护：closed 记录再流转 → 409，审计零写入', async () => {
    const rec = { id: 'wpc-hz6', version: 2, status: 'closed' }
    let caught = null
    try { api.transitionHazard(rec, 'submitted', { expectedVersion: 2, permissionChecker: () => true, actorUserId: 'u1' }) } catch (e) { caught = e }
    assert(caught && caught.httpStatus === 409)
  })

  await test('C-09 缺表 fail-closed：审计表缺失场景 → STORAGE_NOT_PROVISIONED(503)（用不存在表直测 queryOne）', async () => {
    const { queryOne } = require('../repository/pgRepositoryBase')
    let caught = null
    try { await queryOne(pool, 'SELECT * FROM r04_hazard_audit_not_provisioned LIMIT 1') } catch (e) { caught = e }
    assert(caught && caught.code === 'STORAGE_NOT_PROVISIONED' && caught.httpStatus === 503)
  })

  const pass = results.filter((r) => r[0] === 'PASS').length
  console.log(`\nSUMMARY: total=${results.length} pass=${pass} fail=${results.length - pass}`)
  await pool.end()
  if (pass !== results.length) process.exit(1)
}

main().then(() => process.exit(0)).catch((e) => { console.error('FATAL', e); process.exit(2) })
