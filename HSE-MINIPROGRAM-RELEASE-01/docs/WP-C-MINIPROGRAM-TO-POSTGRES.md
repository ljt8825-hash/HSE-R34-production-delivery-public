# WP-C 小程序真实业务提交与 PostgreSQL 落库报告

## 1. 结论

本地隔离环境已用**真实 Express 进程 + 真实 PostgreSQL 17 实例 + 合成员工数据**跑通小程序主业务提交、隐患全生命周期、附件与 outbox 同事务，**35/35 PASS，exit 0**。未连接生产 PG，未向生产写入任何数据。

- 运行环境：Node.js v22.23.2；PostgreSQL 17 一次性集群 `C:\hse-fix03-pgdata`，端口 `55433`，trust 本地回环；数据库 `test_hse_fix03_e2e`、`test_hse_fix03_outbox`。
- Express 端口：`127.0.0.1:5697`（正常）；`127.0.0.1:5698`（故意配置错误 DB 端口验证 fail-closed）。
- 环境标识：`NODE_ENV=local`、`WX_MINIPROGRAM_APPID=wx_local_fix03_mock`、`WECHAT_MOCK_LOGIN_ENABLED=true`、`ATTACHMENT_STORAGE_DRIVER=mock`、随机测试 JWT 密钥（不落盘）。
- 证据：`logs/fix03-miniprogram-release-e2e.log`、`evidence/fix03-miniprogram-release-e2e-report.json`（Express 进程 stdout/stderr 由 E2E 脚本汇总进该日志与 JSON 报告）。

## 2. 已验证业务链路

1. **隐患上报**：小程序伪装 payload 含伪造角色/用户 ID，Express 忽略并采用鉴权 actor 9203；`hazards` 写入正式记录，同事务写 `hazard_versions` 1 条、`outbox` 1 条、审计 1 条。
2. **幂等防重**：同 `client_request_id` 重复提交返回同一记录，不新增隐患/版本/Outbox。
3. **生命周期**：指派 → 整改 → 复核通过，数据库状态 `closed`、`review_result='通过'`、reviewer=9201；`hazard_versions` 版本依次 `1.0 → 1.1 → 1.2 → 1.3`，`changed_by` 为真实员工/管理员；Outbox 生成 4 条不同 `sync_revision`；审计 4 条动作完整。
4. **附件**：`POST /api/mobile/v1/attachments` 返回 201，`biz_attachments` 元数据正确（uploader_user_id=9203、image/png、68 bytes）；授权 URL 仅指向 `http://127.0.0.1:5697/`；legacy token 映射 200、未知 token 404 `LEGACY_ATTACHMENT_NOT_MIGRATED`。
5. **巡查**：小程序提交成功并落 `grid_inspection_records`，照片关联 attachmentId；`patrol/meta`、`patrol/records`、`summary`、`inbox`、`dispatched`、`roster`、`org/subordinates`、`training/list|todos|summary` 均 200。
6. **AI 失败不伪造**：`hazard/ai-fill` 返回 503 `AI_PROVIDER_NOT_CONFIGURED`，未返回假结果。
7. **断库 fail-closed**：第二个 Express 连接错误 DB 端口，业务提交返回 503，无内存假成功，正常库无新增记录。
8. **最终对账**：`hazards=2`、`outbox=9`、`hazard_versions=11`、`biz_attachments=1`。

## 3. 修复的 P0 跨端状态缺陷

**问题**：`server/services/mobileV1OpsService.js` 的 `hazardRowToItem` 只识别旧中文状态 `待验收/已闭环`，但标准库存状态为 `discovered/processing/pending_review/closed`。PC 关闭后小程序仍显示 `待整改`，列表筛选与详情状态不一致。

**修复**（`mobileV1OpsService.js`）：
- 用 `toCanonicalStatus` 归一后映射为小程序展示词 `待整改/待验收/已闭环`，新增输出 `canonicalStatus`；
- `closedAt` 按 canonical closed 计算；`overdue` 仅对 discovered/processing；`rejectCount` 识别 `不通过/fail/rejected`；
- `listHazards` 的 `status` 筛选用 `toCanonicalStatus` + `statusValuesOf` 兼容全部历史值；
- 导出 `mapHazardRowToMobileItem` 供回归测试。
- 新增回归测试 `server/__tests__/fix03-mobile-hazard-status-mapping.unit.test.js`：**9/9 PASS**，日志 `logs/jest-fix03-status-mapping.log`。
- 修复后 E2E 验证：PC 关闭 → 小程序详情返回 `已闭环`（canonicalStatus=closed）。

## 4. 隔离与边界声明

- 未连接腾讯云生产 PG；未执行生产 DDL/DML/迁移；未修改生产配置；未覆盖 D 盘原始小程序。
- 本地 PG 为一次性目录 `C:\hse-fix03-pgdata`，可停库并删除；测试数据均为合成数据。
