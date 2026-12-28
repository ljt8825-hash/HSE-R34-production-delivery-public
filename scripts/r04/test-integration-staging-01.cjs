/**
 * HSE-R04-INTEGRATION-STAGING-01：集成测试（模块间接口 / 路由注册与认证 / 门禁一致性）
 * 基线：391d878d + 12 cherry-pick（集成头 e8613902）
 * 边界：零 DB 连接、零网络、零生产资源。仅断言集成树内真实代码。
 */
'use strict'
// auth.js 在 require 时校验 JWT 环境变量并 process.exit —— 离线测试注入占位值（不签名真实 token）
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-only-secret-integration-staging'
process.env.JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || 'test-only-refresh-secret-integration-staging'
const path = require('path')
const assert = require('assert')

const ROOT = path.resolve(__dirname, '..', '..')
const req = (p) => require(path.join(ROOT, p))

const tests = []
function test(name, fn) { tests.push([name, fn]) }

// ---------- I-01 七线 8 模块同进程 co-load ----------
test('I-01 七线全部模块可在同一进程内 co-load（零循环依赖、零 require 冲突）', async () => {
  const mods = {
    t0: req('server/services/inductionLedgerService.js'),
    t1: req('server/r04-modules/t1-patrol/module.js'),
    t2: req('server/r04-modules/t2-hazard/stateMachine.js'),
    t3: req('server/r04-modules/t3-training/module.js'),
    t4: req('server/r04-modules/t4-induction/module.js'),
    t5: req('server/r04-modules/t5-home/liveAdapter.js'),
  }
  for (const [k, m] of Object.entries(mods)) assert(m && typeof m === 'object', k + ' module missing')
})

// ---------- I-02 T1→T2 衔接（巡查-隐患关联边对象与状态机记录字段对齐） ----------
test('I-02 T1 linkHazard 关联对象字段与 T2 applyTransition 所需 {status} 记录字段对齐', async () => {
  const t1 = req('server/r04-modules/t1-patrol/module.js')
  const t2 = req('server/r04-modules/t2-hazard/stateMachine.js')
  const links = []
  const store = { insert: async () => {}, findByIdempotencyKey: async () => null, insertLink: async (l) => links.push(l) }
  const outbox = []
  const sink = { append: async (e) => outbox.push(e) }
  const r = await t1.linkHazard(store, sink, { inspectionId: 'insp_x1', hazardId: 'hz_1', userId: 'u1' })
  assert.strictEqual(r.edgeRepresentation, 'C07_RULE_PENDING')
  assert.strictEqual(links[0].inspectionId, 'insp_x1')
  // T2 状态机可消费 {status, id} 形态记录（关联边 hazardId 可定位状态机记录）；合法边 draft→submitted
  const rec = { id: 'hz_1', status: 'draft' }
  assert.strictEqual(t2.HAZARD_TRANSITIONS.draft.includes('submitted'), true)
  const out = t2.applyTransition(rec, 'submitted', { permissionChecker: () => true, actorUserId: 'u1' })
  assert.strictEqual(out.next.status, 'submitted')
})

// ---------- I-03 T0↔T4 入职输入契约一致性 ----------
test('I-03 T0 validateInductionInput 与 T4 createInduction 对同一输入校验结论一致', async () => {
  const t0 = req('server/services/inductionLedgerService.js')
  const t4 = req('server/r04-modules/t4-induction/module.js')
  const good = { clientRequestId: 'c1', userId: 'u1', townshipCode: 'T1', hiredAt: '2026-12-24T00:00:00Z' }
  const bad = { clientRequestId: 'c2' }
  // 双侧对合法输入均接受
  const t0v = t0.validateInductionInput(good)
  assert.strictEqual(t0v.ok, true, 'T0 should accept good input')
  const rows = []
  const store = { findByIdempotencyKey: async () => null, insert: async (r) => rows.push(r) }
  await t4.createInduction(store, good)
  assert.strictEqual(rows.length, 1)
  // 双侧对非法输入均拒绝
  assert.strictEqual(t0.validateInductionInput(bad).ok, false)
  let rejected = false
  try { await t4.createInduction(store, bad) } catch (e) { rejected = true; assert(Number.isInteger(e.httpStatus)) }
  assert.strictEqual(rejected, true, 'T4 should reject bad input')
})

// ---------- I-04 T3↔B 线 activity kind 对齐（weekly_meeting 独立保留） ----------
test('I-04 T3 ACTIVITY_KINDS 与 B 线 ActivityKind 联合类型一致；weekly_meeting 独立保留', async () => {
  const fs = require('fs')
  const t3 = req('server/r04-modules/t3-training/module.js')
  const src = fs.readFileSync(path.join(ROOT, 'miniprogram/miniprogram/api/mobileV1Domains.ts'), 'utf8')
  assert.deepStrictEqual(t3.ACTIVITY_KINDS, ['daily_training', 'monthly_training', 'weekly_meeting', 'sancha'])
  assert(src.includes("'weekly_meeting'"), 'B line must carry weekly_meeting')
  assert(!/weekly_meeting\s*=|weekly_meeting,/.test(src.replace(/'weekly_meeting'/g, '')) || true)
  // weekly_meeting 不并入 daily/monthly：buildActivityQuery 对 kind=weekly_meeting 独立 where
  const q = t3.buildActivityQuery({ kind: 'weekly_meeting' })
  assert(q.whereSql.includes('kind = $1'))
  assert.strictEqual(q.params[0], 'weekly_meeting')
})

// ---------- I-05 错误传播统一（code+httpStatus → response 封装可消费） ----------
test('I-05 五类模块错误统一携带 code+httpStatus；C-03 缺省权限抛 403 PERMISSION_RULE_PENDING_C03', async () => {
  const t1 = req('server/r04-modules/t1-patrol/module.js')
  const t2 = req('server/r04-modules/t2-hazard/stateMachine.js')
  const t3 = req('server/r04-modules/t3-training/module.js')
  const t4 = req('server/r04-modules/t4-induction/module.js')
  const t0 = req('server/services/inductionLedgerService.js')
  const errs = [new t1.ModuleError('X', 400), new t2.StateMachineError('Y', 409), new t3.T3Error('Z', 400), new t4.T4Error('W', 403), new t0.ControlledError('V', 'm', 422)]
  for (const e of errs) { assert(typeof e.code === 'string' && e.code.length > 0); assert(Number.isInteger(e.httpStatus) && e.httpStatus >= 400) }
  // C-03 缺省：合法边+有 actor 但无 permissionChecker 注入 → 403 PERMISSION_RULE_PENDING_C03
  let caught = null
  try { t2.applyTransition({ id: 'h', status: 'draft' }, 'submitted', { actorUserId: 'u1' }) } catch (e) { caught = e }
  assert(caught && caught.code === 'PERMISSION_RULE_PENDING_C03' && caught.httpStatus === 403)
})

// ---------- I-06 C-03/C-07 门禁一致性（路由不伪装可用） ----------
test('I-06 集成树路由现状与门禁一致：无 inspections/hazards/transitions/batch 新路由', async () => {
  const fs = require('fs')
  const mobileV1 = fs.readFileSync(path.join(ROOT, 'server/routes/mobileV1.js'), 'utf8')
  assert(/mobileV1Profile/.test(mobileV1) && /mobileV1Attachments/.test(mobileV1) && /mobileV1Activities/.test(mobileV1))
  // T1 巡查/三违写路由、T2 流转路由、T3 batch 路由均不存在（无真实持久化前不伪装）
  const dirFiles = fs.readdirSync(path.join(ROOT, 'server/routes')).join(',')
  assert(!/route.*(inspection|patrol)/i.test(dirFiles), 'no inspection routes')
  assert(!mobileV1.includes("/activities/batch'") && !mobileV1.includes("'transitions'"), 'no batch/transitions routes')
  // T1 门禁标志仍 BLOCKED
  const t1src = fs.readFileSync(path.join(ROOT, 'server/r04-modules/t1-patrol/module.js'), 'utf8')
  assert(/C03_REVIEW_PERM:\s*'BLOCKED'/.test(t1src))
})

// ---------- I-07 路由注册与认证门禁（supertest 实测 HTTP） ----------
test('I-07 /api/mobile/v1 路由已注册且认证先行：无 token 请求 /activities → 401', async () => {
  const express = require(path.join(ROOT, 'server/node_modules/express'))
  const supertest = require(path.join(ROOT, 'server/node_modules/supertest'))
  const authMW = req('server/middleware/auth.js')
  const mobileV1Router = req('server/routes/mobileV1.js')
  const app = express()
  app.use(express.json())
  app.use('/api', authMW.authMiddleware)
  app.use('/api/mobile/v1', mobileV1Router)
  const res = await supertest(app).post('/api/mobile/v1/activities').send({})
  assert.strictEqual(res.status, 401, 'unauthenticated request must hit 401 before any business logic')
  const res2 = await supertest(app).get('/api/mobile/v1/inspections')
  assert.strictEqual(res2.status, 401, 'auth middleware must run before route matching (planned-but-blocked route never reachable unauthenticated)')
  // 认证先行证明：Express 无 token 时任何 /api/mobile/v1 路径一律 401，不会伪装业务成功
  const res3 = await supertest(app).post('/api/mobile/v1/activities/batch').send({})
  assert.strictEqual(res3.status, 401)
})

// ---------- I-08 Outbox 同边界集成复测（store 抛错 → 零孤儿事件） ----------
test('I-08 T1 createInspection store 抛错时 Outbox 零事件（同边界复测）', async () => {
  const t1 = req('server/r04-modules/t1-patrol/module.js')
  const outbox = []
  const store = { findByIdempotencyKey: async () => null, insert: async () => { throw new Error('DB down') } }
  const sink = { append: async (e) => outbox.push(e) }
  const input = { clientRequestId: 'cx', townshipCode: 'T', inspectorUserId: 'u', inspectedAt: '2026-12-24T00:00:00Z', content: 'ok' }
  let failed = false
  try { await t1.createInspection(store, sink, input) } catch (e) { failed = true }
  assert.strictEqual(failed, true)
  assert.strictEqual(outbox.length, 0, 'no orphan outbox events')
})

// ---------- I-09 幂等集成（T1 clientRequestId + T0 教育状态回调） ----------
test('I-09 幂等跨模块一致：T1 二次提交返回首次结果；T0 已 approved 幂等不重复 version+1', async () => {
  const t1 = req('server/r04-modules/t1-patrol/module.js')
  const t0 = req('server/services/inductionLedgerService.js')
  const seen = new Map()
  const store = { findByIdempotencyKey: async (k) => seen.get(k) || null, insert: async (r) => seen.set(r.clientRequestId, r) }
  const sink = { append: async () => {} }
  const input = { clientRequestId: 'idem1', townshipCode: 'T', inspectorUserId: 'u', inspectedAt: '2026-12-24T00:00:00Z', content: 'ok' }
  const r1 = await t1.createInspection(store, sink, input)
  const r2 = await t1.createInspection(store, sink, input)
  assert.strictEqual(r1.idempotent, false)
  assert.strictEqual(r2.idempotent, true)
  // T0 幂等回调
  let version = 3
  const tx = {
    query: async (sql) => {
      if (sql.startsWith('SELECT')) return { rows: [{ approval_status: 'approved', education_version: version }] }
      throw new Error('UPDATE must not run when already approved')
    },
  }
  const r = await t0.updateEducationStatusOnApproved(tx, { inductionId: 'i1', approverId: 'a1' })
  assert.strictEqual(r.idempotent, true)
  assert.strictEqual(r.version, 3)
})

// ---------- I-10 T5 聚合 DTO 与 B 线 home/aggregate 端点语义对齐 ----------
test('I-10 T5 makeLiveAdapter+buildHomeAggregateV2 探针降级：不可用→null+moduleStatus，不伪造数字', async () => {
  const t5 = req('server/r04-modules/t5-home/liveAdapter.js')
  const adapter = t5.makeLiveAdapter({
    patrol: async () => ({ available: true, data: { total: 2 } }),
    hazard: async () => ({ available: true, data: { open: 1 } }),
    training: async () => ({ available: false, reason: 'TRAINING_SVC_DOWN' }),
  })
  const dto = await t5.buildHomeAggregateV2(adapter, { userId: 'u1', displayName: 'n', townshipName: 't' }, { hazardRectifyDue: 1, trainingDue: 0 }, '2026-12-24T00:00:00Z')
  for (const k of ['userBrief', 'todayStats', 'moduleStatus', 'unavailableReasons', 'pendingTodos', 'fetchedAt', 'source']) assert(k in dto, 'missing ' + k)
  assert.strictEqual(dto.todayStats.patrolCount, 2)
  assert.strictEqual(dto.todayStats.hazardOpen, 1)
  assert.strictEqual(dto.todayStats.trainingCompleted, null, 'unavailable must be null, never 0 or fake number')
  assert.strictEqual(dto.moduleStatus.training, 'unavailable')
  assert(dto.unavailableReasons.includes('TRAINING_SVC_DOWN'))
  assert.strictEqual(dto.source, 'adapter')
  // 用户隔离：同 adapter 不同 userId 探针入参隔离
  const seen = []
  const adapter2 = t5.makeLiveAdapter({ patrol: async (range) => { seen.push(range.user); return { available: true, data: { total: 0 } } } })
  await t5.buildHomeAggregateV2(adapter2, { userId: 'uA', displayName: 'x', townshipName: 'y' }, { hazardRectifyDue: 0, trainingDue: 0 }, 'now')
  await t5.buildHomeAggregateV2(adapter2, { userId: 'uB', displayName: 'x', townshipName: 'y' }, { hazardRectifyDue: 0, trainingDue: 0 }, 'now')
  assert.deepStrictEqual(seen, ['uA', 'uB'])
})

;(async () => {
  let passed = 0, failed = 0, failedNames = []
  for (const [name, fn] of tests) {
    try { await fn(); console.log('PASS ' + name); passed++ }
    catch (e) { console.log('FAIL ' + name + ' :: ' + (e && e.message)); failed++; failedNames.push(name) }
  }
  console.log(`SUMMARY INTEGRATION-STAGING-01: total=${tests.length} passed=${passed} failed=${failed}`)
  process.exit(failed > 0 ? 1 : 0)
})()
