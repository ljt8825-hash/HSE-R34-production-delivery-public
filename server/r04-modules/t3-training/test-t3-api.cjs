/**
 * WP-D 测试：T3 查询/kind 映射/门禁（注入式，零真库）
 * 运行: node server/r04-modules/t3-training/test-t3-api.cjs
 */
'use strict'
const assert = require('assert')
const api = require('./api')

let passed = 0, failed = 0
async function test(name, fn) {
  try { await fn(); console.log('PASS ' + name); passed++ }
  catch (e) { console.log('FAIL ' + name + ' :: ' + e.message); failed++ }
}

;(async () => {
  await test('D-11 kind 映射：sancha↔driver_three_check 双向；weekly_meeting 两端同名独立保留', async () => {
    assert.strictEqual(api.KIND_TO_DB.sancha, 'driver_three_check')
    assert.strictEqual(api.DB_TO_KIND.driver_three_check, 'sancha')
    assert.strictEqual(api.KIND_TO_DB.weekly_meeting, 'weekly_meeting')
    assert.strictEqual(api.mapKindToDb('weekly_meeting'), 'weekly_meeting')
    assert.strictEqual(Object.keys(api.KIND_TO_DB).length, 4)
  })
  await test('D-12 kind 未知 → 400', async () => {
    let e = null; try { api.mapKindToDb('not_a_kind') } catch (err) { e = err }
    assert(e && e.httpStatus === 400 && /UNKNOWN_KIND/.test(e.code))
  })
  await test('D-13 查询构建：kind 参数映射标记 + 分页透传', async () => {
    const q = api.buildActivityListQuery({ kind: 'sancha', page: 3, pageSize: 10 })
    assert.strictEqual(q.kindDb, 'driver_three_check')
    assert.strictEqual(q.params[0], 'sancha') // 原业务 kind 保留，repository 层用 kindDb 替换
    assert.strictEqual(q.limit, 10); assert.strictEqual(q.offset, 20)
  })
  await test('D-14 查询校验透传：非法 kind/from → 400 INVALID_QUERY', async () => {
    let e = null; try { api.buildActivityListQuery({ kind: 'xxx' }) } catch (err) { e = err }
    assert(e && e.httpStatus === 400)
  })
  await test('D-15 listActivities：行内 DB kind 反向映射回业务 kind（sancha 复原）', async () => {
    const repository = { listActivities: async () => [{ id: 1, activity_kind: 'driver_three_check' }, { id: 2, activity_kind: 'weekly_meeting' }] }
    const rows = await api.listActivities(repository, { kind: 'sancha' })
    assert.strictEqual(rows[0].kind, 'sancha'); assert.strictEqual(rows[1].kind, 'weekly_meeting')
  })
  await test('D-16 审核写操作无条件 BLOCKED（C-03）；批量提交 BLOCKED（C-04）', async () => {
    let e1 = null; try { api.reviewActivityGate() } catch (err) { e1 = err }
    let e2 = null; try { api.batchSubmitGate() } catch (err) { e2 = err }
    assert(e1 && e1.code === 'RULE_PENDING_C03' && e1.httpStatus === 403)
    assert(e2 && e2.code === 'RULE_PENDING_C04' && e2.httpStatus === 403)
  })
  await test('D-17 静态边界：零 DDL、零连接池直引、零 weekly_meeting 合并逻辑', async () => {
    const fs = require('fs')
    const src = fs.readFileSync(require('path').join(__dirname, 'api.js'), 'utf8')
    assert(!/CREATE TABLE|ALTER TABLE/i.test(src))
    assert(!/require\('\.\.\/\.\.\/config\/db'\)/.test(src))
    // weekly_meeting 不并入其他 kind：映射表 4 项独立
    assert(!/weekly_meeting.*(daily|monthly)_training/.test(src))
  })

  console.log(`SUMMARY WP-D: total=${passed + failed} passed=${passed} failed=${failed}`)
  process.exit(failed > 0 ? 1 : 0)
})()
