# Sprint-10 候选代码审查与缺口清单

候选：`32f581b8ad9e33f25ba941eea20cefd477b3868c`（Tree `e9743593f1178a16850dad955fc2a4c8156e54d7`，分支 `integration/hse-sprint10-production-candidate`）。
说明：本报告是本机代码/测试/隔离 PG 审查结果，不替代 ChatGPT 独立验收或真实生产验证。

## 1. 审查范围与结论

| 领域 | 审查方式 | 结论 |
|---|---|---|
| `server/scripts/r04-legacy-migration.cjs` | 合并 FIXUP02，保留 Sprint09 端口 guard；`fix08-wp-g-fixes` 等测试 PASS | 端口保护与 `voided` 状态保护并存；生产迁移仍需受控包装器（脚本仅允许 test_* 库） |
| `server/scripts/void-activity.cjs` | 合并 FIXUP03；`fixup03-void-activity-cli-security` 8/8 PASS | CLI 目标地址白名单、禁止重定向、超时、脱敏通过；生产真实 API 未验证 |
| 培训作废路由及 Service | `fixup01-activity-void-audit` 真实仓库审计 PASS；`/api/mobile/v1/activities` 矩阵 24/24 | 作废入口已挂载；真实 PG 作废 E2E 未在本轮重跑，历史 FIXUP02/03 有证据 |
| Outbox、Worker、重试、死信 | 001/010 迁移本机应用；历史 FIXUP03 证据 + 单测 | 代码/结构可用；本轮未连接真实飞书、未启动生产 Worker |
| 员工身份绑定与角色权限 | 真实 Express+PG：admin/hse_manager 差异 403/200；用户-员工绑定；移动端未绑定 401 | 基本路径通过；完整权限矩阵/微信真机待外部验证 |
| 附件访问授权 | 合并 mock storage loopback 约束；`r03-attachments` 等 Jest PASS | 后端鉴权/Mock 通过；COS 越权与短时 URL 未实测 |
| 小程序 API 环境隔离 | `fixup01` 审计 cutover_ready=true、v1 routes 36、non-v1=0、unmatched=0、violations=0 | 契约层通过；真机/正式 AppID 未验证 |
| 隐患闭环 | 真实 Express+隔离 PG：create→rectify→submit-review→review(pass)→close 全成功；8 条版本、5 条隐患审计 | 真实通过（隔离环境） |
| 事故/三违 | 真实 Express+隔离 PG：修列后事故列表/创建/调查记录、三违列表/创建成功 | 真实通过（事故辅助三表为本地 fixture，需权威 DDL） |
| 数据库端口保护 | 6 脚本 fail-closed + `sprint09-test-db-isolation` PASS | 默认 5432/缺端口拒绝，已收口 |
| H5 直写飞书路径 | 只读盘点 `grid-mobile-cloudflare` 含飞书 `tenant_access_token`/bitable 探测与 worker 脚本 | 首批不得发布，需运维确认禁用 Cloudflare 路由/Worker；未修改任何文件 |
| 小程序原项目 | 只读确认 `D:\WeChatProjects\miniprogram-1` 存在；仓库 `miniprogram/` 仅骨架配置文件 | 未覆盖原项目；需先用测试 AppID 做接口契约与真机联调 |

## 2. 合并冲突与一致性

- `33374a5`（FIXUP02）与当前分支自动合并成功，无冲突；`f2d731e`（FIXUP03）自动合并成功，无冲突。
- 每次新增测试文件后 T3 审计 JSON 文件计数变化导致 2 个断言失败，已通过重新生成审计 JSON 修复（保留失败日志，未删日志/未跳过测试）。
- 未修改 `main`、PR #7，未合并 PR。

## 3. 未验证清单（不得宣称通过）

- 双底座权威 Schema/DDL 指纹、迁移账本、事务边界/错误码权威交付。
- 生产环境 Ubuntu/Node/PG/Nginx/PM2/systemd/证书/秘密注入只读盘点。
- 生产 PG 备份、隔离恢复与生产回滚演练。
- 真实飞书租户同步/重试/死信/反向隔离。
- 真实 COS 测试桶私有访问/短时 URL/越权/过期。
- 微信测试 AppID 真机登录与绑定。
- Vben PC 前端浏览器级端到端联调（本轮只验证后端 API）。
- 生产冒烟测试与监控。

## 4. 残余技术缺口/告警

- `employee.employment_relation` 列缺失导致三违检查人组织查询降级。
- `hse_assessment_event_log` 表缺失导致月度考核事件日志降级。
- `accident_attachments` / `accident_versions` / `accident_investigations` 暂无权威 DDL，本机用测试 fixture。
- `hse_assessment_rule` 建表依赖 `sprint10d2_assessment_init.sql` 顺序，应用全部 `server/sql/*.sql` 的字典序会先失败回滚；生产迁移需明确顺序。
- `run-migrations.cjs` / `r04-legacy-migration.cjs` 仅允许 `test_*`/`*_test` 库，生产需要受控包装器或 DBA 审批执行方案。
- `PYTHON_PATH` 未设置导致智能导入不可用（非核心链路）。