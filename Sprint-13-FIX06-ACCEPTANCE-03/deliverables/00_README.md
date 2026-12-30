# HSE-FIX06-ACCEPTANCE-03 交付包 README

- `candidate-identity.json`：候选 HEAD/Tree/Parent、基线、远端回读、边界、CI 与测试摘要。
- `deliverables/`：最终报告、差异说明、PG 测试报告、操作人/边界报告、CI 证据报告、最终状态回执。
- `code-diff/`：相对 ACC02 候选 `e8d3a7ba...` 的完整补丁、变更清单、Diff 统计。
- `evidence/`：隔离 PG 结构化结果、候选身份/对比 JSON、Schema/迁移证据、CI 原始 Run/Job/Annotation/404 日志、数据库身份。
- `logs/`：PG 原始日志与退出码、Jest 原始日志与退出码、commit/push/远端回读日志、数据库清理日志。
- `migration/`：011 正式迁移与保守回滚 SQL（本轮未改动，随包复核）。
- 根目录 `SHA256SUMS`、`FILE_SIZES`、`REMOTE_VERIFY.json` 与原始 ZIP 按公开证据仓库约定提供。
