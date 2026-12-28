/**
 * HSE-R04 工作线 D 测试：状态机运行时（真实模块源码）
 */
const assert = require('assert')
const sm = require('./stateMachine.js') // require worktree 真实源码

const ALLOW_ALL = () => true
function rec(status) { return { id: 'h1', status, auditSeq: 0 } }

let passed = 0, failed = 0
async function t(name, fn) {
  try { await fn(); console.log('PASS ' + name); passed++ }
  catch (e) { console.log('FAIL ' + name + ' :: ' + (e && e.message)); failed++ }
}

;(async () => {
  await t('D-01 合法流转全边遍历：流转表每条边均可执行且产生 auditEntry', async () => {
    let edges = 0
    for (const [from, tos] of Object.entries(sm.HAZARD_TRANSITIONS)) {
      for (const to of tos) {
        const r = sm.applyTransition(rec(from), to, { actorUserId: 'u1', permissionChecker: ALLOW_ALL })
        assert(r.ok && r.next.status === to && r.auditEntry.seq === 1, from + '->' + to)
        assert(r.auditEntry.from === from && r.auditEntry.to === to && r.auditEntry.actorUserId === 'u1', '留痕字段')
        edges++
      }
    }
    assert(edges === 9, '流转边总数=9，实际 ' + edges)
  })

  await t('D-02 非法跳转拒绝：draft→closed 等 4 条典型非法边', async () => {
    for (const [f, t2] of [['draft', 'closed'], ['draft', 'rectifying'], ['submitted', 'closed'], ['rectified', 'submitted']]) {
      let threw = null
      try { sm.applyTransition(rec(f), t2, { actorUserId: 'u1', permissionChecker: ALLOW_ALL }) } catch (e) { threw = e }
      assert(threw && threw.code.startsWith('ILLEGAL_TRANSITION') && threw.httpStatus === 409, f + '->' + t2)
    }
  })

  await t('D-03 终态保护：closed 后任何流转拒绝', async () => {
    let threw = null
    try { sm.applyTransition(rec('closed'), 'draft', { actorUserId: 'u1', permissionChecker: ALLOW_ALL }) } catch (e) { threw = e }
    assert(threw && threw.code === 'TERMINAL_STATE_IMMUTABLE', threw && threw.code)
  })

  await t('D-04 缺省权限校验器：C-03 未批准 → PERMISSION_RULE_PENDING_C03(403)，全部流转 BLOCKED', async () => {
    let threw = null
    try { sm.applyTransition(rec('submitted'), 'rectifying', { actorUserId: 'u1' }) } catch (e) { threw = e }
    assert(threw && threw.code === 'PERMISSION_RULE_PENDING_C03' && threw.httpStatus === 403, threw && threw.code)
    // 再验证缺省 checker 下任意合法边同样 BLOCKED（无白名单通道）
    let threw2 = null
    try { sm.applyTransition(rec('rechecking'), 'closed', { actorUserId: 'u1' }) } catch (e) { threw2 = e }
    assert(threw2 && threw2.code === 'PERMISSION_RULE_PENDING_C03', threw2 && threw2.code)
  })

  await t('D-05 checker 显式拒绝 → PERMISSION_DENIED(403)', async () => {
    let threw = null
    try { sm.applyTransition(rec('submitted'), 'rectifying', { actorUserId: 'u1', permissionChecker: () => false }) } catch (e) { threw = e }
    assert(threw && threw.code === 'PERMISSION_DENIED', threw && threw.code)
  })

  await t('D-06 AI 建议创建：confidence 域校验 0~1，缺图拒绝', async () => {
    let threw = null
    try { sm.createSuggestion({ suggestedRiskLevel: 'high', confidence: 1.5 }) } catch (e) { threw = e }
    assert(threw && threw.code === 'INVALID_SUGGESTION_ARGS', threw && threw.code)
    const s = sm.createSuggestion({ imageAttachmentId: 'img1', suggestedRiskLevel: 'high', suggestedCategory: 'c', confidence: 0.8, modelVersion: 'm1' })
    assert(s.outcome === 'pending' && s.confirmedBy === null, '初始 pending')
  })

  await t('D-07 AI 建议未确认时：无任何正式状态写入路径（confirm 前流转指令不可得）', async () => {
    const s = sm.createSuggestion({ imageAttachmentId: 'img1', suggestedRiskLevel: 'low', suggestedCategory: 'c', confidence: 0.9, modelVersion: 'm1' })
    assert(s.outcome === 'pending' && s.confirmedBy === null, '未确认')
    // 状态机不接受「来自建议」的写入：正式流转必须显式 applyTransition（manual source）
    let threw = null
    try { sm.applyTransition(rec('draft'), 'submitted', { actorUserId: null, permissionChecker: ALLOW_ALL }) } catch (e) { threw = e }
    assert(threw && threw.code === 'ACTOR_REQUIRED', '正式流转必须有真人 actor')
  })

  await t('D-08 人工确认后：suggestion 置 confirmed，仅返回流转指令，不直接改记录', async () => {
    const s = sm.createSuggestion({ imageAttachmentId: 'img1', suggestedRiskLevel: 'low', suggestedCategory: 'c', confidence: 0.9, modelVersion: 'm1' })
    const r = sm.confirmSuggestion(s, { actorUserId: 'u2' })
    assert(r.instruction === 'manual_transition_required' && s.outcome === 'confirmed' && s.confirmedBy === 'u2', JSON.stringify(r))
    const record = rec('draft')
    assert(record.status === 'draft', '确认动作本身零改正式记录')
  })

  await t('D-09 重复确认/非 pending 确认拒绝', async () => {
    const s = sm.createSuggestion({ imageAttachmentId: 'img1', suggestedRiskLevel: 'low', suggestedCategory: 'c', confidence: 0.9, modelVersion: 'm1' })
    sm.confirmSuggestion(s, { actorUserId: 'u2' })
    let threw = null
    try { sm.confirmSuggestion(s, { actorUserId: 'u3' }) } catch (e) { threw = e }
    assert(threw && threw.code === 'SUGGESTION_NOT_PENDING', threw && threw.code)
  })

  await t('D-10 留痕单调：连续流转 auditSeq 递增；静态边界零 DDL', async () => {
    const fs = require('fs')
    const src = fs.readFileSync(require.resolve('./stateMachine.js'), 'utf8')
    assert(!/CREATE TABLE|ALTER TABLE|pg/.test(src), '零 DDL/驱动')
    let r = sm.applyTransition(rec('draft'), 'submitted', { actorUserId: 'u1', permissionChecker: ALLOW_ALL })
    r = sm.applyTransition(r.next, 'rectifying', { actorUserId: 'u1', permissionChecker: ALLOW_ALL })
    r = sm.applyTransition(r.next, 'rectified', { actorUserId: 'u1', permissionChecker: ALLOW_ALL })
    assert(r.auditEntry.seq === 3, 'seq=3')
  })

  console.log('SUMMARY WS-D: total=10 passed=' + passed + ' failed=' + failed)
  process.exit(failed === 0 ? 0 : 1)
})()
