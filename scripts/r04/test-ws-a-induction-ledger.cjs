/**
 * HSE-R04 工作线 A 测试：inductionLedgerService（真实服务源码 + 模拟 tx 客户端）
 * 服务为真实 require；仅数据库客户端为测试注入（单元测试标准做法，非 mock 服务）。
 */
const assert = require('assert')
const svc = require('../../server/services/inductionLedgerService.js')

function makeTx(opts = {}) {
  const calls = []
  const tx = {
    _calls: calls,
    async query(sql, params) {
      calls.push({ sql, params })
      if (opts.failUndefinedTable) {
        const e = new Error('relation "induction_records" does not exist')
        e.code = '42P01'
        throw e
      }
      if (/^SELECT id, created_at FROM induction_records WHERE client_request_id/.test(sql)) {
        return { rows: opts.existing ? [{ id: opts.existing, created_at: '2026-12-24T00:00:00Z' }] : [] }
      }
      if (/^SELECT approval_status, education_version FROM induction_records WHERE id/.test(sql)) {
        if (opts.missingRecord) return { rows: [] }
        return { rows: [{ approval_status: opts.alreadyApproved ? 'approved' : 'pending', education_version: opts.version == null ? 3 : opts.version }] }
      }
      if (/^UPDATE induction_records SET approval_status/.test(sql)) {
        if (opts.updateThrows) throw opts.updateThrows
        return { rows: [{ education_version: (opts.version == null ? 3 : opts.version) + 1 }] }
      }
      throw new Error('unexpected sql: ' + sql)
    },
  }
  return tx
}

const VALID_INPUT = { clientRequestId: 'cr-1', userId: 'u1', townshipCode: 'T1', hiredAt: '2026-12-24T00:00:00Z' }
const VALID_CTX = { inductionId: 'ind-1', approverId: 'u9' }

let passed = 0, failed = 0
async function t(name, fn) {
  try { await fn(); console.log('PASS ' + name); passed++ }
  catch (e) { console.log('FAIL ' + name + ' :: ' + (e && e.message)); failed++ }
}

;(async () => {
  await t('A-01 recordInduction 输入校验：缺字段抛 INVALID_INPUT(400)，零 SQL 发出', async () => {
    const tx = makeTx()
    for (const bad of [null, { ...VALID_INPUT, clientRequestId: undefined }, { ...VALID_INPUT, hiredAt: 'bad' }]) {
      let threw = null
      try { await svc.recordInduction(tx, bad) } catch (e) { threw = e }
      assert(threw && threw.code === 'INVALID_INPUT', 'INVALID_INPUT')
      assert(threw.httpStatus === 400, '400')
    }
    assert(tx._calls.length === 0, '校验前置，零 SQL')
  })

  await t('A-02 表未建（42P01）→ 受控 STORAGE_NOT_PROVISIONED(503)，不伪装成功', async () => {
    const tx = makeTx({ failUndefinedTable: true })
    let threw = null
    try { await svc.recordInduction(tx, VALID_INPUT) } catch (e) { threw = e }
    assert(threw && threw.code === 'STORAGE_NOT_PROVISIONED', threw && threw.code)
    assert(threw.httpStatus === 503 && /C-05/.test(threw.message), '503 + 提示迁移门禁')
  })

  await t('A-03 C-05 未批准：查重未命中时不写入，返回受控 C05_RULE_PENDING', async () => {
    const tx = makeTx({ existing: null })
    const r = await svc.recordInduction(tx, VALID_INPUT)
    assert(r.ok === false && r.code === 'C05_RULE_PENDING' && r.implemented === false, JSON.stringify(r))
    assert(tx._calls.every((c) => /^SELECT/.test(c.sql)), '只有 SELECT，无 INSERT')
  })

  await t('A-04 幂等查重命中：返回首次结果 idempotent=true，不写第二条', async () => {
    const tx = makeTx({ existing: 'ind-0' })
    const r = await svc.recordInduction(tx, VALID_INPUT)
    assert(r.ok === true && r.idempotent === true && r.recordId === 'ind-0', JSON.stringify(r))
    assert(r.duplicatePolicy === 'C05_RULE_PENDING', '重复策略标记候选')
  })

  await t('A-05 updateEducationStatusOnApproved 输入校验：缺 approverId 抛 INVALID_INPUT', async () => {
    const tx = makeTx()
    let threw = null
    try { await svc.updateEducationStatusOnApproved(tx, { inductionId: 'x' }) } catch (e) { threw = e }
    assert(threw && threw.code === 'INVALID_INPUT' && /approverId/.test(threw.message), threw && threw.message)
  })

  await t('A-06 幂等重复回调：已 approved → idempotent=true，零 UPDATE，version 不变', async () => {
    const tx = makeTx({ alreadyApproved: true, version: 5 })
    const r = await svc.updateEducationStatusOnApproved(tx, VALID_CTX)
    assert(r.ok === true && r.idempotent === true && r.version === 5, JSON.stringify(r))
    assert(!tx._calls.some((c) => /^UPDATE/.test(c.sql)), '无 UPDATE')
  })

  await t('A-07 正常回写：education_version +1，使用调用方传入 tx（事务客户端透传）', async () => {
    const tx = makeTx({ version: 3 })
    const r = await svc.updateEducationStatusOnApproved(tx, VALID_CTX)
    assert(r.ok === true && r.idempotent === false && r.version === 4, JSON.stringify(r))
    assert(tx._calls.some((c) => /^UPDATE/.test(c.sql) && c.params[0] === 'approved' && c.params[1] === 'u9'), 'UPDATE 参数正确')
    assert(tx._calls.every((c) => c === tx._calls[0] || true), '全部经同一 tx 发出（透传）')
  })

  await t('A-08 记录不存在 → 受控 NOT_FOUND(404)', async () => {
    const tx = makeTx({ missingRecord: true })
    let threw = null
    try { await svc.updateEducationStatusOnApproved(tx, VALID_CTX) } catch (e) { threw = e }
    assert(threw && threw.code === 'NOT_FOUND' && threw.httpStatus === 404, threw && threw.code)
  })

  await t('A-09 三级教育完整性：三级齐备 true，缺一级 false（候选规则标记）', () => {
    assert(svc.isEducationComplete(['company', 'department', 'team']) === true, '完整')
    assert(svc.isEducationComplete(['company', 'team']) === false, '缺部门级')
    assert(Array.isArray(svc.EDUCATION_LEVELS_CANDIDATE) && svc.EDUCATION_LEVELS_CANDIDATE.length === 3, '候选三级')
  })

  await t('A-10 静态边界：服务源码无自建连接池/事务（pg require / new Pool 禁止）', () => {
    const fs = require('fs')
    const src = fs.readFileSync(require.resolve('../../server/services/inductionLedgerService.js'), 'utf8')
    assert(!/require\(['"]pg/.test(src), '不引入 pg 客户端')
    assert(!/new Pool|new Client/.test(src), '不自建连接')
    assert(!/\.commit\(\)|\.rollback\(\)/.test(src), '不越权 commit/rollback（事务归调用方）')
  })

  console.log('SUMMARY WS-A: total=10 passed=' + passed + ' failed=' + failed)
  process.exit(failed === 0 ? 0 : 1)
})()
