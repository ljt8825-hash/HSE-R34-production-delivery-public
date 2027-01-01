# 剩余风险与回滚说明

## 剩余风险

1. **旧清单兼容的 fail-closed 代价**：FIX02/FIX03 旧清单缺少 FIX04 的 loginAttempt/outbox/version/audit 独立记录或 `identityPairs` 时，相关未证明数据会被保留并进入 `manual_review`（exit 3），不会自动清理。人工需按清单 `preservedUncertain` 逐项核验后处理，不能直接强制删除。
2. **FK-safe preservation 扩大保留范围**：保留的附件/绑定若仍外键引用本轮 owned user/employee，会连带保留父行并 manual_review。这是为了保证事务原子性与不误删，代价是可能保留本可清理的父行，需要人工复核。
3. **依赖表 taint 传播**：owned hazard/patrol 下只要出现一条未记录 outbox/version/audit，父记录与同父全部子行都会保留并 manual_review，可能导致恢复任务需要更多人工处理。
4. **目录持久性边界**：Windows 目录 fsync 不支持，真实断电/重启后的 manifest 文件目录项持久性未验证；Linux 仅证明 fsync 调用成功，未做真实掉电演练。
5. **测试脚本的归属证明依赖写入方如实捕获**：`records.loginAttempt/outbox/version/audit` 来自测试/清理子进程插入后的 RETURNING 与 E2E 显式捕获；生产或其他调用方若写 manifest 时遗漏记录，恢复会 fail-closed 保留数据进入 manual_review（不会误删，但会阻塞自动清理）。
6. **非自动恢复的业务正确性**：本轮只改自动恢复/清理与状态报告，不验证正式业务逻辑、飞书同步、真实微信、生产迁移/部署/备份；这些仍是上线阻断项。

## 回滚

- 本轮仅新增独立代码分支 `integration/hse-preproduction-fix03-acceptance-fix04` 与文档分支 `docs/hse-fix03-acceptance-fix04`，未修改 `main` 或任何 PR；回滚只需停止使用该分支（无需回滚生产，因为生产零变更）。
- 公开证据仓库新增独立目录 `HSE-FIX03-ACCEPTANCE-FIX04/`，不覆盖 FIX01/FIX02/FIX03 目录；如需撤回，可由项目所有者按公开仓 commit 历史 revert 该目录。
- 代码修改仅涉及隔离测试/清理脚本与测试，不影响生产业务运行路径；未部署、未执行生产数据库迁移/写入/重启。
- 若后续在隔离环境继续迭代，应从 FIX04 远端 Commit `304c544d...` 新建分支并保留 FIX03 基线 `004cf322...` 可追溯。
