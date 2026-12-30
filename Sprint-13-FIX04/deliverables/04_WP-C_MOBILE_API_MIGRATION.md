# 04 WP-C 旧 H5 → Express 统一入口与微信小程序迁移

> 状态：`MOBILE_API_MIGRATION_PASS=PASS_WITH_GAPS`（接口静态核对 + 真实隔离 PG 联调 PASS；真实微信开发者工具/真机未运行）。  
> `LEGACY_H5_CUTOVER_READY=NO — PENDING VERIFIED ALTERNATIVE`；未关闭旧 H5，未修改 D 盘小程序。

## 1. 两套小程序与旧 H5 盘点结论

| 对象 | 状态 | 说明 |
|---|---|---|
| `D:\WeChatProjects\miniprogram-1`（用户现有 D 盘项目） | **旧版，只读未修改** | miniprogram 目录共 34 个静态 `/api/mobile/*` 接口全部指向旧 H5 路径（无 `/v1` 前缀）；`miniprogram/utils/config.ts` 的 `API_BASE` 仍配置旧 H5 域名；存在 3 个旧特有能力接口需替换：`/api/mobile/auth/password` → `/api/mobile/v1/account/password`，`/api/mobile/upload` 与 `/api/mobile/photo` → `/api/mobile/v1/attachments`；其余按 `/api/mobile/v1/*` 映射 |
| 候选仓库内 `miniprogram/` | **已迁移版，可复用** | 32 个静态 API 路径全部已是 `/api/mobile/v1/*`（0 个非 v1）；静态匹配 Express v1 路由 32/32；使用 `wx.uploadFile` → `/api/mobile/v1/attachments`，授权下载 `/api/mobile/v1/attachments/:id/url`；未直连 PG、未直写飞书 |
| 线上旧 H5 `/opt/h5-mobile/worker/index.js` | **仍在线活跃、直写飞书** | 36 个静态写/路由入口含 `hazard/submit|assign|rectify|review`、`patrol/*`、`training/*`、`upload/photo`、`wx/bind`、`/wps/records/create`；旧 H5 依赖 Feishu 表，不经过 Express。禁止在替代方案验证及审批前关闭 |

详细接口对比数据：`evidence/miniprogram-api-comparison.json`。

## 2. 本轮补齐/验证的 Express 接口与事务闭环

- Express 已有完整 `/api/mobile/v1/*`（profile、roster/org、hazard 全流程、patrol、assign、training、attachments 等），本轮**补齐了移动端隐患写入路径的事务 Outbox 缺口**：
  - `server/services/mobileV1OpsService.js` 的 `submitHazard / assignHazard / rectifyHazard / reviewHazard` 均在真实 PG 事务内更新业务表并写 `pg_sync_outbox(aggregate_type='hazard')`，版本由数据库 `COALESCE(MAX(sync_revision),0)+1` 原子分配；
  - 同一事务回滚保证：Outbox 插入失败不会留下已创建/已流转的隐患状态；
  - 保留 fake db fallback 以兼容旧单元测试；
- 移动端没有直连 PG 的客户端代码；所有数据访问经 Express + 身份守卫（JWT + `mobileAuthGuard`：active 微信绑定、员工一致性、账号锁定检查、token 签发时间不早于绑定时间）。

## 3. 隔离环境联调（真实 PG17 + 真实 Express）

脚本：`tools/mobile-v1-replay.cjs`；环境：候选 worktree `1dabd...`、Express `127.0.0.1:15855`、PG `127.0.0.1:55433`、DB `test_hse_fix04_iso`（clone 自 FIX03 隔离库）。

结果（exit 0，**21/21 检查 PASS**，`evidence/mobile-v1-replay.json`）：

- 健康检查 200；未登录 `/api/mobile/v1/me` 401；JWT + active 绑定下 `/me` 200；
- `/roster`、`/org/subordinates`、`/hazard/list`、`/hazard/todos`、`/patrol/meta`、`/summary`、`/inbox` 均 200；`/training/list` 200；
- 附件上传 201（mock 存储，生成 `biz_attachments` 元数据，`attachmentId=1`）；授权 URL 200；
- 移动端隐患 `id=10`：`submit` 200（client_request_id 重复提交幂等 200/idempotent=true）；`assign` 200；`rectify` 200；`review(action=pass)` 200；最终 DB 状态 `closed`；
- Outbox：`aggregate_type='hazard', aggregate_id=10` 生成 **rev [1,2,3,4]** 全部 `pending/upsert`；`sys_operation_log` 可读。

附：仓库既有测试 `server/__tests__/sprint04-mobile-v1.pg.integration.test.js` 在本轮隔离库运行 **FAIL（13/13）**，原因：fixture 仍写已移除的 `employee.department` 列（旧 schema 假测试，非移动端服务失败），日志 `logs/jest-mobile-v1-pg.log` 已保留；本轮未改该测试或降低断言，改以符合当前真实 schema 的 `mobile-v1-replay.cjs` 联调覆盖。

## 4. 小程序迁移清单与后续操作

1. **不覆盖 D 盘原项目**；后续经用户授权，先将 `D:\WeChatProjects\miniprogram-1` 备份，再以候选仓库 `miniprogram/`（已 v1 化）作为升级包替换或人工合并（本次未执行写入 D 盘）。
2. 微信公众平台服务器域名需指向 Express/Nginx 新入口，配置合法 HTTPS 证书；`API_BASE` 环境配置需在发布构建启用（禁止 local/test 指向生产）。
3. 真机/开发者工具联调（NOT_RUN）：登录（`/api/mobile/auth/login`）、微信绑定、上传、隐患提交/整改/审核、培训、巡查、附件。
4. 旧 H5 关闭前置条件：小程序新版本全量灰度成功、Express `/api/mobile/v1/*` 真实流量验证、旧接口日志无新写请求、回滚开关与旧 H5 快照可用、ChatGPT 审核批准。
5. 旧 H5 回滚/过渡：保留 `/opt/h5-mobile` 与现有 Nginx 配置不删；先切换 Nginx 路由/小程序发布，观察期保留旧入口；若异常，恢复旧 Nginx upstream/旧小程序版本（具体操作方案在 `03`/`08` 中列明，执行前审批）。

## 5. 当前判定

- `MOBILE_API_MIGRATION_PASS=PASS_WITH_GAPS`（接口静态 + Express 真实 PG 联调 PASS；真机/微信开发者工具 NOT_RUN；D 盘旧版未替换）；
- `LEGACY_H5_CUTOVER_READY=NO`（旧 H5 未关闭，替代入口未完成真实微信端及生产切换验证）；不得宣称旧入口已安全关闭。