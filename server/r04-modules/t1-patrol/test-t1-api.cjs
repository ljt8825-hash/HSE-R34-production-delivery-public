/**
 * WP-B 测试：T1 查询接口/门禁/fail-closed（注入式，零真库）
 * 运行: node server/r04-modules/t1-patrol/test-t1-api.cjs
 */
'use strict'
const assert = require('assert')
const api = require('./api')
const { RULE_GATES } = require('./gates')
const { RepositoryError } = require('../repository/pgRepositoryBase')

let passed = 0, failed = 0
async function test(name, fn) {
  try { await fn(); console.log('PASS ' + name); passed++ }
  catch (e) { console.log('FAIL ' + name + ' :: ' + e.message); failed++ }
}

;(async () => {
  await test('B-11 查询构建：分页归一化+时间过滤参数化 SQL 片段', async () => {
    const q = api.buildInspectionListQuery({ page: 2, pageSize: 15, townshipCode: 'T1', from: '2026-12-01' })
    assert(q.whereSql.includes('township_code = $1') && q.whereSql.includes('inspected_at >= $2'))
    assert.strictEqual(q.limit, 15); assert.strictEqual(q.offset, 15)
  })
  await test('B-12 查询校验：非法 from/pageSize 越界 → 400', async () => {
    let e1 = null; try { api.buildInspectionListQuery({ from: 'bad-date' }) } catch (e) { e1 = e }
    assert(e1 && e1.httpStatus === 400)
    assert.strictEqual(api.buildInspectionListQuery({ pageSize: 9999 }).limit, 100)
  })
  await test('B-13 查询 fail-closed：repository 42P01 → 503 STORAGE_NOT_PROVISIONED（不伪造空列表）', async () => {
    const repository = { list: async () => { throw new RepositoryError('STORAGE_NOT_PROVISIONED', 'relation does not exist', 503) } }
    let e = null; try { await api.listInspections(repository, {}) } catch (err) { e = err }
    assert(e instanceof RepositoryError && e.httpStatus === 503 && e.code === 'STORAGE_NOT_PROVISIONED')
  })
  await test('B-14 写门禁 C-06：带附件且无白名单 → 403 RULE_PENDING_C06', async () => {
    const repository = { createInTx: async () => { throw new Error('must not be called') } }
    let e = null
    try { await api.createInspectionGate(repository, { clientRequestId: 'x', attachmentSlots: [{ slot: 'site', attachmentId: 'a1' }] }) } catch (err) { e = err }
    assert(e && e.code === 'RULE_PENDING_C06' && e.httpStatus === 403)
  })
  await test('B-15 写门禁通过时委托 repository（同事务边界由 repo 承担）', async () => {
    let called = null
    const repository = { createInTx: async (input, cfg) => { called = { input, cfg }; return { ok: true } } }
    const r = await api.createInspectionGate(repository, { clientRequestId: 'x', attachmentSlots: [] }, {})
    assert.strictEqual(r.ok, true); assert(called)
  })
  await test('B-16 三违审核无条件 BLOCKED（C-03），任何调用不得触达存储', async () => {
    let e = null
    try { api.reviewThreeViolation() } catch (err) { e = err }
    assert(e && e.code === 'RULE_PENDING_C03' && e.httpStatus === 403)
  })
  await test('B-17 门禁登记表：C03/C06/C07 全部 approved=false 且 code 受控', async () => {
    for (const k of ['C03', 'C06', 'C07']) {
      assert.strictEqual(RULE_GATES[k].approved, false)
      assert(/^RULE_PENDING_/.test(RULE_GATES[k].code))
    }
  })
  await test('B-18 api.js 静态边界：零直接 Pool 引入、零 DDL、零假数据', async () => {
    const fs = require('fs')
    const src = fs.readFileSync(require('path').join(__dirname, 'api.js'), 'utf8')
    assert(!/require\('\.\.\/\.\.\/config\/db'\)/.test(src), 'api 层不得直接引入连接池')
    assert(!/CREATE TABLE|ALTER TABLE/i.test(src))
    assert(!/return\s*\[\]\s*;?\s*\/\/\s*mock|resolve\(\[\]\)/.test(src))
  })

  console.log(`SUMMARY WP-B: total=${passed + failed} passed=${passed} failed=${failed}`)
  process.exit(failed > 0 ? 1 : 0)
})()
