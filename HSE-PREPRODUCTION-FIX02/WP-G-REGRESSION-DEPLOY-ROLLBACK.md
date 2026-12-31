# WP-G 全量回归、部署回滚与剩余阻断

## 本轮全量回归汇总
| 回归项 | 结果 | 原始证据 |
| --- | --- | --- |
| 完整 Jest | PASS：172/172 suites，2810/2810 tests，exit 0 | `logs/fix02-jest-full.log`、`logs/fix02-jest-results.json` |
| PostgreSQL 空库初始化 | PASS：200 公共表 / 9 ledger / users=0 | `logs/wp-a-b-matrix.log`、`logs/wp-ab/a_fresh_up.log` |
| 历史库 198 表采纳与负向矩阵 | PASS：22/22 | `logs/wp-a-b-matrix.log`、`evidence/wp-a-b-matrix.json` |
| 隐患生命周期 / 版本链 / Outbox 原子事务 | 既有全量 Jest 套件全部 PASS；独立真实 PG+HTTP E2E 验证 PG 原子写入/回滚/重复消费/Worker 审计 16/16 PASS | `logs/fix02-jest-full.log`、`evidence/wp-f-outbox-http-e2e-report.json` |
| 微信绑定与 Mock 安全 | PASS：`r03-wechat-binding` 11/11、`r03-closure-wechat-auth` 11/11、`fix01-wechat-mock-security` 7/7 | `logs/fix02-jest-full.log` |
| 小程序 API 配置安全 | PASS：`fix01-miniprogram-config` 5/5 | `logs/fix02-jest-full.log` |
| Vben build/typecheck/lint | build exit 0；typecheck 229 错误；lint 未通过（详见 WP-D） | `logs/fix02-vben-*.log` |
| 小程序静态/编译 | 静态 10/10 PASS；开发者工具编译 BLOCKED（见 WP-E） | `logs/fix02-miniprogram-*.log` |
| Worker HTTP E2E | PASS：16/16 | `logs/wp-f-outbox-http-e2e.log` |

测试库清理：所有 `test_hse_fix02_*` 临时库仅存在于隔离端口 55432 的一次性测试集群；测试脚本只操作 `test_` 前缀库，未连接 5432，未连接生产库。测试集群使用独立临时数据目录，不修改本机既有 PostgreSQL 服务。

## 完整部署方案（仅候选审批后执行，本轮未执行）
1. 审批：由独立验收方复核本候选与证据；确认生产备份可恢复、目标 commit/tree 与审批记录一致；冻结发布窗口与回滚负责人。
2. 预检：在生产 PG 只读副本/维护窗口执行 schema 兼容性只读审计（只 SELECT，不运行迁移）；备份生产库并校验备份可恢复；记录生产当前 schema/ledger/AI 开关/飞书配置。
3. 代码发布：在生产应用目录检出经审批的候选 commit；`npm ci`/冻结依赖安装；不修改前端框架依赖；构建 server；确认 `NODE_ENV=production`、真实微信密钥、生产 JWT 密钥由密钥管理注入，不写入仓库或日志。
4. 数据库迁移：仅当审批明确授权生产变更时，使用专用生产迁移流程（带目标库确认、迁移前备份、advisory lock、SHA256 校验）。全新空库才允许执行 000；已有完整历史库先只读指纹预检通过后只登记采纳；部分/不兼容库立即停止并人工处理，禁止直接套 000。
5. 首次管理员：空库上线不创建默认管理员。运维通过隐藏交互执行一次性 `bootstrap-admin.cjs`（生产目标确认与非测试端口策略按生产流程单独审批），初始密码通过安全通道交付并要求首次改密；不在 CI 日志、脚本或聊天中固化密码。
6. 验证：受控账号登录、隐患创建/整改/复查/关闭/版本链/审计/Outbox 冒烟、飞书副本异步展示验证、附件上传下载；观测错误率与数据库连接。
7. 启动/切流由发布负责人单独授权；本轮不执行。

## 回滚方案
- 应用回滚：切回审批前镜像/上一个稳定 release commit，保留新代码目录与日志；不删除数据库。
- 数据库回滚：迁移前全量备份为首选恢复路径；若已执行 001/005–011 且需回退，先停止写入、按版本逆序使用仓库 `server/db/migrations/rollback/` 对应脚本（需审批并验证），000 历史库采纳只删 ledger 记录不改历史表；绝不直接 DROP 业务表。恢复后复核 ledger/SHA 与业务行数。
- 管理员引导回滚：禁用一次性创建的管理员并删除/轮换其凭据，不在日志中回显密码。
- 飞书回滚：Outbox 失败不阻塞 PG；暂停 Worker 即可，不将飞书写回 PG。修复后通过审计化重放处理死信。

## 仍未解决的外部阻断
1. 生产 PostgreSQL 只读兼容性审计尚未执行（本轮禁止连接生产 PG）。
2. 小程序微信开发者工具真实编译 BLOCKED：测试占位 AppID 被拒（code 10），且本轮不允许使用真实 AppID/Secret。
3. Vben typecheck 229 诊断与 lint 全量问题未在本轮清零，已提供逐文件/规则/影响分级基线；需后续技术债迭代。
4. 生产发布审批、维护窗口、备份恢复演练与正式切流均未授权，不在本候选范围。
