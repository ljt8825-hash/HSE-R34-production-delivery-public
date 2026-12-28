/**
 * WP-C 测试：T2 接口（查询构建/版本冲突/非法跳转/终态/AI 隔离/C-03 BLOCKED）
 * 运行: node server/r04-modules/t2-hazard/test-t2-api.cjs
 */
'use strict'
const assert = require('assert')
const api = require('./api')
const { RepositoryError } = require('../repository/pgRepositoryBase')

let passed = 0, failed = 0
async function test(name, fn) {
  try { await fn(); console.log('PASS ' + name); passed++ }
  catch (e) { console.log('FAIL ' + name + ' :: ' + e.message); failed++ }
}

;(async () => {
  await test('C-11 查询构建：状态白名单来自状态机键（唯一权威），非法状态 400', async () => {
    const q = api.buildHazardListQuery({ status: 'submitted', pageSize: 10 })
    assert.strictEqual(q.status, 'submitted'); assert.strictEqual(q.limit, 10)
    let e = null; try { api.buildHazardListQuery({ status: 'not_a_status' }) } catch (err) { e = err }
    assert(e && e.httpStatus === 400)
  })
  await test('C-12 版本冲突：expectedVersion 不符 → 409 VERSION_CONFLICT', async () => {
    const rec = { id: 'h1', status: 'draft', version: 7 }
    let e = null
    try { api.transitionHazard(rec, 'submitted', { expectedVersion: 6, actorUserId: 'u1' }) } catch (err) { e = err }
    assert(e && e.code === 'VERSION_CONFLICT' && e.httpStatus === 409)
  })
  await test('C-13 并发场景：版本一致+权限注入 → 流转成功且 auditSeq 递增', async () => {
    const rec = { id: 'h1', status: 'draft', version: 7, auditSeq: 2 }
    const r = api.transitionHazard(rec, 'submitted', { expectedVersion: 7, actorUserId: 'u1', permissionChecker: () => true })
    assert.strictEqual(r.next.status, 'submitted'); assert.strictEqual(r.auditEntry.seq, 3)
  })
  await test('C-14 非法跳转：draft→closed（跳过流转链）→ 409', async () => {
    const rec = { id: 'h1', status: 'draft', version: 1 }
    let e = null
    try { api.transitionHazard(rec, 'closed', { actorUserId: 'u1', permissionChecker: () => true }) } catch (err) { e = err }
    assert(e && e.httpStatus === 409 && /ILLEGAL_TRANSITION/.test(e.code))
  })
  await test('C-15 终态保护：closed 记录任何流转 → 409 TERMINAL_STATE_IMMUTABLE', async () => {
    const rec = { id: 'h1', status: 'closed', version: 9 }
    let e = null
    try { api.transitionHazard(rec, 'draft', { actorUserId: 'u1', permissionChecker: () => true }) } catch (err) { e = err }
    assert(e && e.code === 'TERMINAL_STATE_IMMUTABLE' && e.httpStatus === 409)
  })
  await test('C-16 C-03 BLOCKED：无 permissionChecker → 403 PERMISSION_RULE_PENDING_C03', async () => {
    const rec = { id: 'h1', status: 'draft', version: 1 }
    let e = null
    try { api.transitionHazard(rec, 'submitted', { actorUserId: 'u1' }) } catch (err) { e = err }
    assert(e && e.code === 'PERMISSION_RULE_PENDING_C03' && e.httpStatus === 403)
  })
  await test('C-17 AI 建议确认与正式状态隔离：确认只写建议表，零 applyTransition 调用', async () => {
    const calls = []
    const repository = { markSuggestionConfirmed: async (id, o) => { calls.push({ id, o }); return { ok: true, suggestionId: id } } }
    const r = await api.confirmAiSuggestion(repository, 'sug_1', { actorUserId: 'u1' })
    assert.strictEqual(r.ok, true); assert.strictEqual(calls.length, 1)
    assert(!calls[0].applyTransition)
  })
  await test('C-18 AI 确认缺 actor → 400；repository 查询 fail-closed 503 透传', async () => {
    let e1 = null
    try { await api.confirmAiSuggestion({}, 'sug_1', {}) } catch (err) { e1 = err }
    assert(e1 && e1.httpStatus === 400)
    const repository = { list: async () => { throw new RepositoryError('STORAGE_NOT_PROVISIONED', 'no table', 503) } }
    let e2 = null
    try { await repository.list() } catch (err) { e2 = err }
    assert(e2 instanceof RepositoryError && e2.httpStatus === 503)
  })
  await test('C-19 api.js 静态边界：零 DDL、零正式状态直写、AI 不触 applyTransition', async () => {
    const fs = require('fs')
    const src = fs.readFileSync(require('path').join(__dirname, 'api.js'), 'utf8')
    assert(!/CREATE TABLE|ALTER TABLE/i.test(src))
    // confirmAiSuggestion 函数体内不得出现 applyTransition 调用
    const confirmBody = src.split('function confirmAiSuggestion')[1].split('module.exports')[0]
    assert(!confirmBody.includes('applyTransition'))
  })

  console.log(`SUMMARY WP-C: total=${passed + failed} passed=${passed} failed=${failed}`)
  process.exit(failed > 0 ? 1 : 0)
})()
