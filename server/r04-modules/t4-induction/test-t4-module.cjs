/**
 * HSE-R04 工作线 F 测试：T4 模块（真实源码 + 注入式 store/txRunner）
 */
const assert = require('assert')
const m = require('./module.js')

function makeStore(opts = {}) {
  const rows = new Map()
  return {
    rows,
    async findByIdempotencyKey(k) { return rows.get('cr:' + k) || null },
    async insert(r) { rows.set('cr:' + r.clientRequestId, r); rows.set('id:' + r.id, r) },
    async find(id, _tx) { if (opts.findThrows) throw opts.findThrows; return rows.get('id:' + id) || null },
    async markApproved(id, approver, _tx) {
      if (opts.markThrows) throw opts.markThrows
      const r = rows.get('id:' + id)
      r.approvalStatus = 'approved'
      r.educationVersion = (r.educationVersion || 0) + 1
      r.approvedBy = approver
      return r
    },
  }
}

function makeTxRunner() {
  const state = { committed: [], rolledBack: 0, beginCount: 0 }
  return {
    state,
    async tx(fn) {
      state.beginCount++
      const rollbacks = []
      const tx = {
        async rollback(e) { state.rolledBack++; rollbacks.push(e) },
        _rollbacks: rollbacks,
      }
      const result = await fn(tx)
      state.committed.push(result)
      return result
    },
  }
}

const VALID = { clientRequestId: 'cr1', userId: 'u1', townshipCode: 'T1', hiredAt: '2026-12-24T00:00:00Z' }
const REVIEW = { inductionId: 'ind_cr1', approverId: 'u9' }

let passed = 0, failed = 0
async function t(name, fn) {
  try { await fn(); console.log('PASS ' + name); passed++ }
  catch (e) { console.log('FAIL ' + name + ' :: ' + (e && e.message)); failed++ }
}

;(async () => {
  await t('F-01 重复入职：第二次创建为独立新记录，历史记录不动（候选策略标记）', async () => {
    const s = makeStore()
    const r1 = await m.createInduction(s, VALID)
    const r2 = await m.createInduction(s, { ...VALID, clientRequestId: 'cr2' })
    assert(r1.ok && r2.ok && !r2.idempotent, '两次都成功')
    assert(r1.record.id !== r2.record.id, '独立记录')
    assert(r2.record.policyFlag === 'INDEPENDENT_RECORD_CANDIDATE', '候选标记')
    assert(s.rows.get('id:' + r1.record.id).approvalStatus === 'pending', '历史未动')
  })

  await t('F-02 幂等重放：同 clientRequestId 返回首次结果', async () => {
    const s = makeStore()
    await m.createInduction(s, VALID)
    const r = await m.createInduction(s, VALID)
    assert(r.idempotent === true && r.record.id === 'ind_cr1', JSON.stringify(r))
  })

  await t('F-03 审核成功：version 0→1，audit 留痕', async () => {
    const s = makeStore(), tx = makeTxRunner()
    await m.createInduction(s, VALID)
    const r = await m.reviewInduction({ store: s, txRunner: tx, ...REVIEW })
    assert(r.ok && r.idempotent === false && r.version === 1, JSON.stringify(r))
    assert(r.audit.from === 'pending' && r.audit.to === 'approved', 'audit')
  })

  await t('F-04 重复审核回调：已 approved → 幂等，version 不变，零 UPDATE', async () => {
    const s = makeStore(), tx = makeTxRunner()
    await m.createInduction(s, VALID)
    await m.reviewInduction({ store: s, txRunner: tx, ...REVIEW })
    const r2 = await m.reviewInduction({ store: s, txRunner: tx, ...REVIEW })
    assert(r2.ok && r2.idempotent === true && r2.version === 1 && r2.versionUnchanged === true, JSON.stringify(r2))
    assert(s.rows.get('id:' + REVIEW.inductionId).educationVersion === 1, 'version 仍为 1')
  })

  await t('F-05 onApprovedInTx 抛错 → 回滚，状态不落地', async () => {
    const s = makeStore(), tx = makeTxRunner()
    await m.createInduction(s, VALID)
    const r = await m.reviewInduction({
      store: s, txRunner: tx, ...REVIEW,
      onApprovedInTx: async () => { throw new Error('EDUCATION_WRITE_FAIL') },
    })
    assert(r.ok === false && r.rolledBack === true && /EDUCATION_WRITE_FAIL/.test(r.error), JSON.stringify(r))
    assert(tx.state.rolledBack === 1, 'rollback 调用 1 次')
    assert(s.rows.get('id:' + REVIEW.inductionId).approvalStatus === 'pending', '状态未落地')
    assert(s.rows.get('id:' + REVIEW.inductionId).educationVersion === 0, 'version 未变')
  })

  await t('F-06 tx 透传：onApprovedInTx 收到的 tx 与框架同一对象', async () => {
    const s = makeStore(), tx = makeTxRunner()
    await m.createInduction(s, VALID)
    let seenTx = null
    await m.reviewInduction({ store: s, txRunner: tx, ...REVIEW, onApprovedInTx: async (t) => { seenTx = t } })
    assert(seenTx && seenTx._rollbacks, '同一 tx 对象')
  })

  await t('F-07 C-05 门禁如实暴露：三项全部 C05_RULE_PENDING', () => {
    assert(Object.values(m.C05_GATES).every((v) => v === 'C05_RULE_PENDING'), JSON.stringify(m.C05_GATES))
  })

  await t('F-08 三级教育完整性：缺级清单正确；审核参数缺失拒绝', async () => {
    const c = m.checkEducationCompleteness([{ level: 'company' }, { level: 'team' }])
    assert(c.complete === false && c.missing.includes('department'), JSON.stringify(c))
    const full = m.checkEducationCompleteness([{ level: 'company' }, { level: 'department' }, { level: 'team' }])
    assert(full.complete === true && full.missing.length === 0, '齐备')
    let threw = null
    try { await m.reviewInduction({ store: makeStore(), txRunner: makeTxRunner(), approverId: 'u9' }) } catch (e) { threw = e }
    assert(threw && threw.code === 'INVALID_REVIEW_ARGS', threw && threw.code)
  })

  await t('F-09 静态边界：零 DDL/迁移产物、模块不落正式回写（C-05 未批准）', () => {
    const fs = require('fs')
    const src = fs.readFileSync(require.resolve('./module.js'), 'utf8')
    assert(!/CREATE TABLE|ALTER TABLE|pg/i.test(src), '零 DDL')
    assert(!/INSERT INTO induction_records/.test(src), '零正式 SQL（store 注入）')
  })

  console.log('SUMMARY WS-F: total=9 passed=' + passed + ' failed=' + failed)
  process.exit(failed === 0 ? 0 : 1)
})()
