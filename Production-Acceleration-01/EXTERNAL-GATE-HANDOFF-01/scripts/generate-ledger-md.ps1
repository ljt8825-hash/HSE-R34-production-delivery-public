param(
  [string]$LedgerJson = 'F:\hse-production-acceleration-01\deliveries\external-gate-handoff-01\analysis\F-UNIQUE-PRODUCTION-GATE-LEDGER.json',
  [string]$OutMd = 'F:\hse-production-acceleration-01\deliveries\external-gate-handoff-01\analysis\F-UNIQUE-PRODUCTION-GATE-LEDGER.md'
)
$ErrorActionPreference = 'Stop'
$j = Get-Content -LiteralPath $LedgerJson -Raw -Encoding UTF8 | ConvertFrom-Json
$out = [System.Collections.Generic.List[string]]::new()
function Add-Line([string]$s = '') { $out.Add($s) }

Add-Line '# HSE-EXTERNAL-GATE-HANDOFF-01 · 唯一生产门禁台账（B-01~B-13 / G-1~G-7）'
Add-Line ''
Add-Line ('> **生产状态：`' + $j.productionStatus + '` · 技术状态：`' + $j.technicalStatus + '` · 是否具备进入正式生产发布审批：' + $(if($j.eligibleForProductionReleaseApproval){'是'}else{'否'}) + '**')
Add-Line '>'
Add-Line ('> ' + $j.authority)
Add-Line '>'
Add-Line '> **总原则：本台账中所有交接材料（SQL、脚本、清单、模板、手册、决策包、本机测试/合成库验证）均不构成生产证据；在收到真实签字/只读回执并独立复核前，任何阻断项与门禁不得标为已解除。**'
Add-Line ''
Add-Line '## 0. 固定坐标与状态口径'
Add-Line ''
Add-Line '| 项 | 值 |'
Add-Line '| --- | --- |'
$b = $j.fixedBaseline
Add-Line ('| 仓库 | `' + $b.repository + '` |')
Add-Line ('| 固定代码基线 | `' + $b.fixedCodeBaseline + '`（Tree `' + $b.fixedCodeTree + '`） |')
Add-Line ('| 固定文档基线 | `' + $b.fixedDocsBaseline + '`（Tree `' + $b.fixedDocsTree + '`） |')
Add-Line ('| BIF-02 最终候选 | HEAD `' + $b.bif02FinalHead + '` / Tree `' + $b.bif02FinalTree + '` / Parent `' + $b.bif02FinalParent + '` |')
Add-Line ('| 交接分支 | `' + $b.handoffBranch + '` |')
Add-Line ('| 交接最终候选 | HEAD `' + $b.handoffFinalCandidateHead + '` / Tree `' + $b.handoffFinalCandidateTree + '` / Parent `' + $b.handoffFinalCandidateParent + '` |')
Add-Line ('| 生成日期 | ' + $j.generatedDate + ' |')
Add-Line ''
Add-Line '### 状态词汇（仅允许以下五种）'
Add-Line ''
Add-Line '| 状态 | 定义 |'
Add-Line '| --- | --- |'
foreach ($p in $j.stateVocabulary.PSObject.Properties) { Add-Line ('| `' + $p.Name + '` | ' + $p.Value + ' |') }
Add-Line ''
Add-Line '### 台账规则'
Add-Line ''
foreach ($r in $j.ledgerRules) { Add-Line ('- ' + $r) }
Add-Line ''
Add-Line '## 1. 汇总'
Add-Line ''
$s = $j.summary
Add-Line '| 指标 | 数值/说明 |'
Add-Line '| --- | --- |'
Add-Line ('| 阻断项总数 | 13（B-01~B-13） |')
Add-Line ('| 完整系统上线硬阻断 | ' + $s.hardBlockersFullRelease + '（' + ($s.hardBlockerIds -join '、') + '） |')
Add-Line ('| 仅如实披露、不单独阻断最小首发 | ' + ($s.nonBlockingDisclosureOnly -join '、') + ' |')
Add-Line ('| 当前已解除硬阻断 | ' + $s.closedBlockers + ' / ' + $s.hardBlockersFullRelease + '（无） |')
Add-Line ('| 当前收到生产证据回执的阻断 | ' + $s.evidenceReceivedBlockers + ' |')
Add-Line ('| 当前独立复核通过的阻断 | ' + $s.independentlyVerifiedBlockers + ' |')
Add-Line ('| 门禁总数 / 已关闭 | ' + $s.gatesTotal + ' / ' + $s.closedGates + '（G-1~G-7 全部开放） |')
Add-Line ('| **最小 PC 首发（PG-only）不可规避硬门禁** | **' + $s.minimalPcFirstRelease.unavoidableHardGateCount + ' 个：' + ($s.minimalPcFirstRelease.unavoidableHardGateIds -join '、') + '** |')
Add-Line ('| 最小 PC 首发条件性阻断 | ' + ($s.minimalPcFirstRelease.conditionalIds -join '、') + '（' + $s.minimalPcFirstRelease.conditionalNote + '） |')
Add-Line ('| 最小 PC 首发披露项 | ' + ($s.minimalPcFirstRelease.nonBlockingDisclosureIds -join '、') + ' |')
Add-Line ('| **完整系统上线/切流硬门禁** | **' + $s.fullSystemRelease.hardGateCount + ' 个全部开放**（' + $s.fullSystemRelease.note + '） |')
Add-Line ''
Add-Line '### 阻断项状态总览'
Add-Line ''
Add-Line '| 编号 | 领域 | 当前状态 | 生产证据状态 | 责任方 | 最小PC首发 | 完整上线 |'
Add-Line '| --- | --- | --- | --- | --- | --- | --- |'
foreach ($x in $j.blockers) {
  $min = $x.blocksMinimalPcFirstRelease
  $full = if ($x.blocksFullSystemRelease) { '是' } else { '否（须披露）' }
  Add-Line ('| ' + $x.id + ' | ' + $x.domain + ' | `' + $x.currentStatus + '` | ' + $x.productionEvidenceStatus + ' | ' + ($x.responsibleParties -join ' + ') + ' | ' + $min + ' | ' + $full + ' |')
}
Add-Line ''
Add-Line '### 门禁状态总览'
Add-Line ''
Add-Line '| 门禁 | 名称 | 当前状态 | 责任方 | 关联阻断 |'
Add-Line '| --- | --- | --- | --- | --- |'
foreach ($g in $j.gates) {
  Add-Line ('| ' + $g.id + ' | ' + $g.name + ' | `' + $g.currentStatus + '` | ' + ($g.responsibleParties -join ' + ') + ' | ' + ($g.linkedBlockers -join '、') + ' |')
}
Add-Line ''
Add-Line ('> ' + $j.handoffMaterialsNote)
Add-Line ''
Add-Line '## 2. 阻断项逐项台账（B-01~B-13）'
foreach ($x in $j.blockers) {
  Add-Line ''
  Add-Line ('### ' + $x.id + ' · ' + $x.domain)
  Add-Line ''
  Add-Line ('- **当前状态**：`' + $x.currentStatus + '`')
  Add-Line ('- **生产证据状态**：' + $x.productionEvidenceStatus)
  Add-Line ('- **责任方**：' + ($x.responsibleParties -join '、'))
  Add-Line ('- **是否阻断最小 PC 首发**：' + $x.blocksMinimalPcFirstRelease + $(if ($x.PSObject.Properties.Name -contains 'blocksMinimalPcFirstReleaseNote') { '（' + $x.blocksMinimalPcFirstReleaseNote + '）' } else { '' }))
  Add-Line ('- **是否阻断完整系统上线**：' + $(if ($x.blocksFullSystemRelease) { '是' } else { '否（须如实披露，不单独阻断）' }))
  if ($x.PSObject.Properties.Name -contains 'disclosureRequired' -and $x.disclosureRequired) { Add-Line '- **披露要求**：须在独立验收与发布审批中如实列示，不得谎报全绿或生产可用' }
  Add-Line '- **前置条件**：'
  foreach ($i in $x.prerequisites) { Add-Line ('  - ' + $i) }
  Add-Line '- **最小解除步骤**：'
  $n = 1; foreach ($i in $x.minimumClosureSteps) { Add-Line ('  ' + $n + '. ' + $i); $n++ }
  Add-Line '- **验收标准**：'
  foreach ($i in $x.acceptanceCriteria) { Add-Line ('  - ' + $i) }
  Add-Line ('- **关闭证据（须回执归档）**：' + ($x.closureEvidenceRequired -join '；'))
  Add-Line ('- **依据/材料路径**：' + $x.sourceReference)
}
Add-Line ''
Add-Line '## 3. 硬门禁逐项台账（G-1~G-7）'
foreach ($g in $j.gates) {
  Add-Line ''
  Add-Line ('### ' + $g.id + ' · ' + $g.name)
  Add-Line ''
  Add-Line ('- **当前状态**：`' + $g.currentStatus + '`')
  Add-Line ('- **责任方**：' + ($g.responsibleParties -join '、'))
  Add-Line ('- **关联阻断**：' + ($g.linkedBlockers -join '、'))
  Add-Line '- **前置条件**：'
  foreach ($i in $g.prerequisites) { Add-Line ('  - ' + $i) }
  Add-Line '- **最小解除步骤**：'
  $n = 1; foreach ($i in $g.minimumClosureSteps) { Add-Line ('  ' + $n + '. ' + $i); $n++ }
  Add-Line '- **验收标准**：'
  foreach ($i in $g.acceptanceCriteria) { Add-Line ('  - ' + $i) }
  Add-Line ('- **当前口径**：' + $g.closureNote)
}
Add-Line ''
Add-Line '## 4. 状态变更与关闭程序'
Add-Line ''
$n = 1
foreach ($i in $j.closingProcedure) { Add-Line ($n.ToString() + '. ' + $i); $n++ }
Add-Line ''
Add-Line '## 5. 固定结论（截至本台账生成）'
Add-Line ''
Add-Line '- **生产状态：`PRODUCTION_NOT_READY`**；技术状态 `PASS_WITH_GAPS`；不具备进入正式生产发布审批条件。'
Add-Line '- **全部 12 个硬阻断（B-01~B-12）与 B-13 均未解除**；G-1~G-7 全部开放；证据回执数 0、关闭数 0。'
Add-Line '- 材料准备与交接仅使责任方“可直接执行/签字”，不改变任何状态；下一步必须由用户协调外部责任方在授权窗口内回执真实证据。'
Add-Line '- 本台账不授权任何生产连接、部署、迁移、切流、回滚、重启或外部服务变更。'

$text = ($out -join "`n") + "`n"
[System.IO.File]::WriteAllText($OutMd, $text, [System.Text.UTF8Encoding]::new($false))
Write-Output ('wrote ' + $OutMd + ' bytes=' + ([System.IO.FileInfo]$OutMd).Length)
