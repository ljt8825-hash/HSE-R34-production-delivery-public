# HSE-Sprint-10-FIX03 外部责任方交付状态矩阵

- 候选：`integration/hse-sprint10-fix03` @ `813c6c34fb8f8b81dc85fa0d8d1e23e52c73a3ba`
- 更新日期：2026-12-29
- 说明：截至本报告生成，双底座、DBA、运维、业务负责人均未提交正式材料；以下逐项标记 `EXTERNAL_APPROVAL_REQUIRED`，不得视为已完成。

## 1. 双底座权威契约（WP-C）

| 序号 | 交付项 | 责任方 | 当前状态 | 收到后验收动作 |
|---|---|---|---|---|
| 1 | 完整权威 DDL | 双底座工作线负责人 | `EXTERNAL_APPROVAL_REQUIRED` | 只读比对候选 SQL/迁移引用，列出缺失/多出/类型差异；禁止把本机 fixture 当 Schema |
| 2 | Schema 对象指纹 | 双底座工作线负责人 | `EXTERNAL_APPROVAL_REQUIRED` | 复算指纹并核对表/视图/索引/约束/函数/触发器 |
| 3 | 权威迁移账本 | 双底座工作线负责人 | `EXTERNAL_APPROVAL_REQUIRED` | 核对版本/顺序/checksum/已应用记录；与候选迁移对账 |
| 4 | employee 组织关系字段定义 | 双底座工作线负责人 | `EXTERNAL_APPROVAL_REQUIRED` | 核对 employee、hse_employee_relation、hse_org_unit、hse_operation_unit、position、v_employee_org_full 字段与枚举 |
| 5 | 考核事件日志定义 | 双底座工作线负责人 | `EXTERNAL_APPROVAL_REQUIRED` | 核对日志表/字段/幂等键/保留策略 |
| 6 | 三张事故辅助表定义 | 双底座工作线负责人 | `EXTERNAL_APPROVAL_REQUIRED` | 核对与 accidents、accident_investigations 的外键/生命周期 |
| 7 | Outbox/Worker 契约 | 双底座工作线负责人 | `EXTERNAL_APPROVAL_REQUIRED` | 核对事务边界、重试退避、幂等、飞书只读副本单向性 |
| 8 | 附件接口与存储契约 | 双底座工作线负责人 | `EXTERNAL_APPROVAL_REQUIRED` | 核对 COS 对象键、PG 元数据、下载签名、文件安全限制 |
| 9 | 事务边界、幂等规则、错误码 | 双底座工作线负责人 | `EXTERNAL_APPROVAL_REQUIRED` | 对照 Express 服务事务与错误响应逐项差异 |
| 10 | 概览卡片接口依赖表/视图定义（含 `hse_dashboard_card_config` 权威归属） | 双底座工作线负责人 | `EXTERNAL_APPROVAL_REQUIRED` | 确认创建/迁移责任或替代方案；决定 BLK-13 外部项是否关闭 |

## 2. DBA（WP-D）

| 序号 | 交付项 | 责任方 | 当前状态 | 验收条件 |
|---|---|---|---|---|
| 1 | 生产 PostgreSQL 版本及 Schema 只读盘点 | DBA | `EXTERNAL_APPROVAL_REQUIRED` | 脱敏只读输出，含版本/扩展/对象清单，零写操作 |
| 2 | 权威 DDL 与生产 Schema 差异 | DBA | `EXTERNAL_APPROVAL_REQUIRED` | 对象级差异报告，与双底座基线对账 |
| 3 | 备份策略、保留周期、真实备份文件校验 | DBA | `EXTERNAL_APPROVAL_REQUIRED` | 策略文档 + 最近备份大小/SHA256/可读性校验 |
| 4 | 隔离恢复演练 | DBA | `EXTERNAL_APPROVAL_REQUIRED` | 真实备份恢复隔离库记录、耗时、数据校验、RPO/RTO |
| 5 | 权威 Schema 迁移方案 | DBA | `EXTERNAL_APPROVAL_REQUIRED` | 迁移步骤、检查点、校验 SQL、失败判定 |
| 6 | 迁移失败恢复及应用回滚顺序 | DBA | `EXTERNAL_APPROVAL_REQUIRED` | 明确 DB 恢复与应用回滚先后、兼容窗口与负责人 |
| 7 | 生产执行审批要求 | DBA/运维/业务 | `EXTERNAL_APPROVAL_REQUIRED` | 审批人、时间窗、回滚授权、变更单 |

只允许生产只读盘点；备份、恢复、迁移、部署和配置变更必须另行授权。

## 3. 运维（WP-D）

| 序号 | 交付项 | 责任方 | 当前状态 | 验收条件 |
|---|---|---|---|---|
| 1 | 腾讯云生产 Node、PostgreSQL、Git 版本 | 运维 | `EXTERNAL_APPROVAL_REQUIRED` | 只读版本命令输出 |
| 2 | Express 实际运行目录、代码版本 | 运维 | `EXTERNAL_APPROVAL_REQUIRED` | 目录、进程、commit/tree、启动命令（不含秘密值） |
| 3 | Nginx、HTTPS、systemd/PM2 | 运维 | `EXTERNAL_APPROVAL_REQUIRED` | 配置摘要、TLS 到期、进程托管、反向代理目标 |
| 4 | 生产配置变量名称与缺失清单 | 运维 | `EXTERNAL_APPROVAL_REQUIRED` | 仅变量名/来源/缺失状态，禁止输出任何 secret 值 |
| 5 | 日志、监控、磁盘、备份任务 | 运维 | `EXTERNAL_APPROVAL_REQUIRED` | 日志路径/轮转、监控告警、磁盘使用率、cron |
| 6 | H5 旧入口及飞书直写路径 | 运维 | `EXTERNAL_APPROVAL_REQUIRED` | 真实可达入口/写入路径清单 |
| 7 | 非首批入口安全关闭方案 | 运维/开发/业务 | `EXTERNAL_APPROVAL_REQUIRED` | 网络/路由/权限/开关级关闭，不是仅隐藏菜单 |

## 4. 业务负责人（WP-E）

| 序号 | 确认项 | 责任方 | 当前状态 | 验收条件 |
|---|---|---|---|---|
| 1 | 首批上线范围（Express、PG、Vben PC、隐患闭环、员工身份/RBAC、审计附件、备份恢复监控） | 业务负责人 | `EXTERNAL_APPROVAL_REQUIRED` | 书面确认范围清单 |
| 2 | 事故模块首批是否开放 | 业务负责人 | `EXTERNAL_APPROVAL_REQUIRED` | 明确开放/暂缓及前提（权威 Schema 到位） |
| 3 | 三违模块首批开放范围 | 业务负责人 | `EXTERNAL_APPROVAL_REQUIRED` | 明确功能范围与验收人 |
| 4 | 事故报告人强制规则 | 业务负责人 | `EXTERNAL_APPROVAL_REQUIRED` | 确认新接口是否全部强制 reporter；当前兼容省略字段 |
| 5 | 小程序、H5、飞书实时同步、COS、非关键报表分阶段策略 | 业务负责人/运维 | `EXTERNAL_APPROVAL_REQUIRED` | 分阶段开放清单及关闭/回退方案 |

## 5. 开发侧状态（本候选已交付）

| 项 | 状态 | 证据 |
|---|---|---|
| BLK-12 权限收口 | CLOSED（开发侧） | 主 E2E A15/A16/A17a/A17b/A19/A20 |
| 报告人必填契约 | CLOSED（开发侧，业务规则待确认） | 单测 5/5、A10a/A10、API 400 |
| 事故调查流程 | CLOSED（开发侧） | A11/A11b/A11c/A11d、DB/审计输出 |
| BLK-13 接口 500 | 降级 CLOSED；权威部分 `EXTERNAL_APPROVAL_REQUIRED` | A2b、`server/routes/overview.js` |
| BLK-14 干净构建 | CLOSED（开发侧） | `BUILD-REPRODUCTION.md`、build 日志 |
| 浏览器故障/超时/权限测试 | CLOSED（真实 502 与真实超时；503 未产生记录为 GAP-04） | `browser-fault-e2e-result.json`、`browser-timeout-e2e-result.json` |
| 全量 Jest | 最终结果见 `evidence/jest-full-fix03-final.log` | 首次失败日志保留 |
