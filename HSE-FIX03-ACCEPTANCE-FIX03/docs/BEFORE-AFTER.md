# 关键缺陷修复前后对照

| 缺陷 | FIX02 修复前/验收发现 | FIX03 修复后 | 验证证据 |
|---|---|---|---|
| manual_review 被误判成功（P0） | `ownershipProofMismatchPreserved` 数据保留、`manualReviewRequired=1`、状态 `manual_review`，但报告 `allOk=true`、`recoveryExitCode=0` | `cleanupRunStrict.ok` 要求 residual=0 且无 manual；`recoverManifestFile` 对 manual 返回 ok=false/manualReviewRequired=true；汇总 `allOk` 仅 `all_auto_success` 为 true；CLI manual 退出码 3，输入/身份错误 2，恢复失败 1 | 11 cases 报告；manual case exit 3/allOk=false/data preserved；多任务部分成功 exit 3；durability unit tests |
| 清单写入缺少 fsync/目录同步（P0） | 仅原子重命名，无文件 fsync/目录 fsync 证明 | 临时文件 wx→write→fsync→close→rename→父目录 fsync；分阶段错误码；Windows 不支持目录 fsync 明确标记 unsupported 不虚报 | unit 注入失败；Linux 真实 ops 序列与 allPass=true 报告 |
| DB 提交与清单写入交错窗口（P0） | 先 COMMIT 后写清单，崩溃后 DB 行可能无清单 ID | 写前 `pending_commit` 清单（含 ID）→COMMIT→active；crash_before_commit(86) 恢复 skippedAbsent；crash_after_commit(87) 恢复清理；records 丢失时 run-scoped discovery 按唯一身份发现并清理 | 三组崩溃/发现用例 exit 0、残留全 0 |
| 损坏/截断/缺字段清单（P0） | 未完整校验，存在误清理风险 | 严格 schema/文件名/字段/ID 校验；错误码明确；批量恢复 inputErrors、exit 2、不执行清理 SQL | malformed case DB 总行数不变、输入文件不变；unit tests |
| 已恢复任务重复/并发处理（P1） | 存在重复处理/并发误删风险 | 终态跳过；manual 终态也跳过但计入 manualReviewRequired；advisory lock；不同 tag 不跨删 | repeated、concurrent、concurrentDifferentTasks、多任务二次恢复证据 |
| 归属证明不匹配 | 手工复核状态存在但未阻止整体成功 | 保留原始数据、preservedUncertain、manual_review 持久化；不自动删除；人工解决后 exit 0 | manual case 行保留 1，人工修正后残留 0 |
