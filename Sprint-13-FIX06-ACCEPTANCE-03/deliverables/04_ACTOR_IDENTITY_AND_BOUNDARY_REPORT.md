# ACCEPTANCE-03 操作人身份与生产边界报告

## 1. 操作人身份

- `hazardService` PC 写入统一由 `resolveHazardActor(req)` 取后端认证 `req.user.realName || req.user.username`；缺失返回 `-3`，不使用请求体 `changed_by/uploaded_by`。
- `hazardVersionStore.insertHazardVersion` 仍强制 `requireVersionActor()`，拒绝空值、`unknown`、`system`。
- 附件上传只认 `req.user.id`（正整数）与 `req.user.realName/username`；请求体 `uploaded_by/changed_by=admin` 被忽略；缺少有效身份返回 403 并清理临时文件。
- 附件删除 `changed_by` 来自 `req.user` 真实姓名，不再固定 `admin`。
- `riskControlService.generateHazard` 只取认证 `user.realName || user.username`；无用户返回 `-3`，不采信 `body.changedBy/createdBy`。
- 移动端继续由 `requireHazardAuditActor` 要求正整数 userId 与真实姓名/账号；ACC02 回归验证 4 条路径操作人均为真实姓名。
- 历史旧 `admin` 数据未修改、未伪造历史身份。

实测证据：`evidence/pg-func-results.json` 中 `missing_actor_rejected_and_forged_body_actor_ignored`、`normal_db_create_edit_upload_delete_versions_and_actors`；`logs/acc02-regression-raw.log` 中 `missing_actor_*` 与 `no_fabricated_admin_or_unknown_changed_by`。

## 2. Git/生产边界核查

| 对象 | 结果 |
|---|---|
| `main` | `dfb6b9c0cab8f48ec5af7d29552f503fd0a15e80` 未变化（`evidence/ref-main.json`） |
| 旧 FIX06 候选分支 | `7cc9e5371ee77f7c025e1ca76e8fa9951fbbee10` 未变化（`evidence/ref-old-fix06-candidate.json`） |
| ACC02 候选分支 | `e8d3a7ba559744014c5bbf177b50835720be1ed4` 未追加提交（`evidence/ref-acc02-candidate.json`） |
| PR #7 | `open / draft / unmerged`，head `a14382ea1bcaf1860001cbd8fee54a3d4522711a`（`evidence/pr-7.json`） |
| PR #8 | `open / draft / unmerged`，head `7cc9e5371ee77f7c025e1ca76e8fa9951fbbee10`（`evidence/pr-8.json`） |
| PR #9 | `open / draft / unmerged`，head `e8d3a7ba...`（`evidence/pr-9.json`） |
| 新候选分支 | 仅 push 到 `integration/hse-sprint13-fix06-acceptance03-candidate`，远端回读等于本地 `c0f23a18...`（`evidence/local-remote-consistency.json`） |
| 生产数据库/服务/配置/H5/D盘小程序 | 未连接生产库、未迁移、未部署、未 SSH、未改配置、未重启、未关闭旧 H5、未修改 D 盘小程序 |

## 3. 未完成/外部阻断

- `GITHUB_ACTIONS_CI=BLOCKED`：GitHub 账户计费/支出限额导致 Runner 未分配，非代码失败。
- `PRODUCTION_SCHEMA_COMPATIBILITY=EXTERNAL_BLOCKED`：缺少生产只读连接入口/凭据及 DBA 核验结果。
- `PRODUCTION_MIGRATION=NOT_RUN`、`PRODUCTION_DEPLOYMENT=NOT_RUN`。
