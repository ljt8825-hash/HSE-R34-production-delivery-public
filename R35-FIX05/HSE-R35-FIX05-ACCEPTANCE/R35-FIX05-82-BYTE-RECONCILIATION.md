# R35-FIX05-82-BYTE-RECONCILIATION：历史扫描证据差异核查

## 1. 问题陈述

FIX04 回执/测试报告记录：

- filesConsidered：7,067
- filesScanned：7,063
- bytesScanned：**72,650,302**
- findings：1

FIX04 原始 `fix04-candidate-scan.json` 与 `fix04-candidate-scan-summary.json` 记录：

- filesConsidered：7,067
- filesScanned：7,063
- bytesScanned：**72,650,384**
- findings：1

两者相差 **82 字节**。

## 2. 逐项追溯结果

1. 读取 FIX04 原始扫描输出 `F:\hse-r35-fix04\evidence\fix04-candidate-scan.json`：`generatedAt=2026-12-28T12:55:17.510Z`，`filesConsidered=7067`，`filesScanned=7063`，`bytesScanned=72650384`，`findingsCount=1`，`skippedLarge=[]`，`skippedBinaryCount=4`，`skipped={excludedDirs:10,excludedFiles:1,nonText:826}`。
2. FIX04 扫描摘要 `fix04-candidate-scan-summary.json` 同样记录 `72650384`（SHA256 `88079292e1b2f6a77ea33bdb828a3b9d6b91fe945db9093cd972003efe91e3f2`），与原始 JSON 一致。
3. FIX04 报告 `R35-FIX04-TEST-REPORT.md` 与上轮回执中的 `72650302` 与原始 JSON 不一致，少 82 字节。
4. 差异来源定位：编辑 FIX04 测试脚本 `scripts/r35/test-r35-fix04-scanner.sh` 中两条反向用例，由两条字面 `run_case` 行改为动态构造变量 `T_ALIAS`/`T_PARAM` 的 `printf` 块。旧片段 UTF-8 长度 173 字节，新片段 255 字节，差值 **+82 字节**。
5. 时间线：该测试脚本本地修改时间 `2026-12-28 20:53:12 +0800`；FIX04 最终原始扫描时间 `2026-12-28 20:55:17 +0800`（JSON `12:55:17.510Z`）；FIX04 代码提交时间 `2026-12-28 20:58:23 +0800`。即报告先编写/引用了测试脚本修改前的早期扫描值，随后测试脚本增加 82 字节并完成最终扫描，原始 JSON 指向最终扫描值，报告未同步更新。
6. 因此不是扫描范围变化、未记录的工作区变化或统计口径错误，也不是 JSON 与 Markdown 生成时点不同导致的并发差异；属于报告引用了扫描前值，最终原始 JSON/摘要正确反映最终工作区。82 字节已解释，不标记 `UNRESOLVED_HISTORICAL_EVIDENCE_MISMATCH`。

## 3. FIX05 处置（同源证据）

- 未手工修改任何历史 JSON 或历史报告数字；历史证据保持原样。
- 在最终干净提交 `7b4c55aaa037c165ccad6d70b7e9db420514bd72` 上重新执行一次完整候选扫描，生成同一次扫描对应的原始日志 `fix05-candidate-scan.log`、脱敏文本 `fix05-candidate-scan.txt`、原始 JSON `fix05-candidate-scan.json` 和摘要 `fix05-candidate-scan-summary.json`。
- FIX05 同源数字：filesConsidered=7,068；filesScanned=7,064；bytesScanned=72,663,230；findings=1；退出码=1；唯一 finding `docs/191副/_index.md:29`（OPEN）。报告、JSON 与 Markdown 均引用该同一次扫描结果。
- 扫描时 Git HEAD `7b4c55aaa037c165ccad6d70b7e9db420514bd72`，Tree `ea91807738f1cbbc0a9cfdfa5075b49213cb97d2`，工作区 clean，扫描器 SHA256 `a2518f69994e491572ed3ea575ab8cfc4fc6ccf4f63298ad6b0fb537528f93bf`。

## 4. 结论

**已查明：82 字节差异来自 FIX04 报告引用了测试脚本修改前的早期扫描字节数；最终原始 JSON/摘要值 `72,650,384` 为正确值。FIX05 新扫描已确保日志、JSON、Markdown 报告同源一致，未手工篡改历史数字。**