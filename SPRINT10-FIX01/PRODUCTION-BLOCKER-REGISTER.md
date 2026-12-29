# PRODUCTION-BLOCKER-REGISTER（HSE-SPRINT10-FIX01）

状态汇总原则：开发可闭环项标注 `RESOLVED_IN_ISOLATION` 或 `RESOLVED_CODE_PENDING_REVIEW`；需外部确认项标注 `EXTERNAL_APPROVAL_REQUIRED`；未执行项标注 `NOT_RUN` / `NOT_VERIFIED`。不把代码完成等同于生产批准。

## A. 开发侧已关闭 / 隔离库已验证

| ID | 事项 | 处置 | 证据 | 状态 |
|---|---|---|---|---|
| DEV-01 | `hse_assessment_rule` / `hse_assessment_event_log` 迁移字典序依赖问题 | 新增显式 11 条 manifest + 有序执行器，auto_init/rule_engine 固定在 `sprint10d2` 之后 | `sprint10-migrations-up-first.log`, `schema-postverify.log` | `RESOLVED_IN_ISOLATION` |
| DEV-02 | 缺少可重复、失败停止、账本校验的迁移清单 | `run-sprint10-migrations.cjs` 校验 SHA256、`sprint10_migration_ledger`、前置 `schema_migrations` 001/005-010、advisory lock、失败 ROLLBACK、拒绝 5432/非 test 库 | `manifest-verify.log`, `up-first/second` | `RESOLVED_IN_ISOLATION` |
| DEV-03 | 回滚不可验证 | 克隆库追加探针 SQL，验证失败回滚且探针表不存在、账本保持 11 条 | `rollback-probe.log` | `RESOLVED_IN_ISOLATION` |
| DEV-04 | 迁移执行器开发缺陷（pending 依赖、COMMIT 识别、phase2 encoding 位置） | 修复并复测 | 定向 Jest 2 suites / 32 tests PASS | `RESOLVED_IN_ISOLATION` |
| DEV-05 | T3 Schema 兼容审计基线更新 | 重生成 `server/db/audit/t3-schema-compat-audit.json`，扫描 1100 JS 文件、3419 occurrences | `audit-regen.log`, 定向 Jest | `RESOLVED_CODE_PENDING_REVIEW` |

## B. 需要双底座提供方（`EXTERNAL_APPROVAL_REQUIRED`）

| ID | 阻断项 | 需要的交付 |
|---|---|---|
| DB-01 | 权威 DDL 与 Schema 指纹 | 双底座发布版 DDL、对象清单、Schema 指纹 |
| DB-02 | 迁移账本 | 权威迁移版本账本与对 `001,005-010` 的确认 |
| DB-03 | `employee.employment_relation` / `leave_date` / `direct_supervisor` | 版本化 DDL、类型/可空/索引/约束定义 |
| DB-04 | `accident_attachments` / `accident_versions` / `accident_investigations` | 权威建表 DDL、外键/索引/保留策略 |
| DB-05 | `hse_assessment_event_log` 候选定义确认 | 确认 `server/sql/sprint_assessment_auto_init.sql` 的字段/唯一键/索引/禁删触发器权威性 |
| DB-06 | Outbox / Worker 契约 | 幂等键、状态机、错误码、重试/死信、飞书单向同步边界 |
| DB-07 | 附件存储契约 | COS/PG 元数据关联、上传/下载/删除/版本接口契约 |
| DB-08 | 事务边界与错误码 | 正式业务事务边界和统一错误码清单 |

## C. 需要 DBA（`EXTERNAL_APPROVAL_REQUIRED`）

| ID | 阻断项 | 需要的动作 |
|---|---|---|
| DBA-01 | 生产 Schema 与候选补列差异 | 只读比对 `hazards.checker_id/fixer_id`、`accidents.handler_id`、`violation_records.source_type`、`sys_operation_log` 补列 |
| DBA-02 | 生产迁移前备份与恢复确认 | 执行备份、验证隔离恢复、确认可回滚窗口 |
| DBA-03 | 生产迁移清单审批 | 依据 manifest 审批顺序、幂等与回滚策略，授权维护窗执行 |
| DBA-04 | 外部 Schema 对象缺失影响评估 | 对 DB-03/DB-04/DB-05 给出生产是否已存在、补列/建表方案 |

## D. 需要运维（`NOT_VERIFIED` / `NOT_RUN`）

| ID | 阻断项 | 需要的动作 |
|---|---|---|
| OPS-01 | 腾讯云生产只读盘点 | 按 `PRODUCTION-ENVIRONMENT-READINESS.md` 回执版本、Express 运行目录/提交、Nginx/证书、systemd/PM2、变量名缺失、账本、备份/磁盘、H5/飞书旧直写入口、日志监控 |
| OPS-02 | 生产备份/隔离恢复/回滚演练 | 执行演练并回传脱敏回执 |
| OPS-03 | 生产兼容性确认 | 生产 Node/npm/pnpm/Git/PG 版本与候选兼容性确认 |
| OPS-04 | 非首批入口关闭 | 小程序/H5/实时同步/COS 若不发布，需实际关闭写入路径并回执 |
| OPS-05 | 部署与冒烟 | 仅在获得明确生产发布授权后执行部署、迁移、冒烟；本轮未授权 |

## E. 需要业务负责人

| ID | 阻断项 | 需要的确认 |
|---|---|---|
| BIZ-01 | 首批发布范围签字 | 确认 Express + PG + Vben PC + 隐患闭环 + 事故/三违纳入范围；小程序/H5/实时同步/COS 分阶段安排 |
| BIZ-02 | 事故/三违业务规则验收 | 确认事故登记/调查/附件版本流程与三违闭环口径（与 PC 浏览器联调结果闭环） |
| BIZ-03 | 非首批模块关闭确认 | 确认暂不发布模块的关闭措施与用户告知 |

## F. 开发/测试未完成项（不能算通过）

| ID | 事项 | 状态 |
|---|---|---|
| TEST-01 | 候选 Vben 源码构建与 PC 全量浏览器闭环（登录退出、权限菜单、用户角色、隐患登记→分派→反馈→复查→关闭、事故登记/调查、三违登记、刷新持久化、401/403/503 UI） | `BLOCKED`/`NOT_RUN`（旧 dist 缺候选路由与默认首页；详见 PC-BROWSER-E2E-REPORT） |
| TEST-02 | 全量 Jest 最终结果 | `PASS`：166/166 suites、2776/2776 tests（最终日志 `jest-fix01-full.err.log`、JSON `jest-fix01-full.json`；前两次 sparse 缺目录失败日志保留在 evidence/logs） |