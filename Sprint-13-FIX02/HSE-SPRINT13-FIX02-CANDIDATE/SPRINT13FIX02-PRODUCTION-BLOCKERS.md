# SPRINT13FIX02-PRODUCTION-BLOCKERS — 生产阻断清单（首批发布审批口径）

- 候选：`integration/hse-sprint13-fix02-release-gate` @ `8aab5c50a8f069e009d5e57b15498cadc3b6a2e5`
- 固定基线：`integration/hse-sprint13-fix01-release-candidate` @ `a585862f3b0b275b8f7bcd4ae52072dafd94230c`
- 执行终态：**COMPLETED — WAITING FOR CHATGPT INDEPENDENT ACCEPTANCE**；技术状态 **PASS_WITH_GAPS**；生产状态 **NOT_READY**
- 唯一可执行清单：`SPRINT13FIX02-PRODUCTION-APPROVAL-CHECKLIST.md`（18 项，逐项含责任角色/材料/状态/影响/验收方式/最迟完成节点）；机器可读 `evidence/wp-d/approval-checklist.json`。本文为其阻断摘要，不新增/不替代任何条目。

## 1. 外部阻断总览（WP-D 清单统计）

| 组 | 总数 | 已提供 | 部分 | 缺失 | EXTERNAL_BLOCKED | 阻断 | 条件阻断 | 非阻断 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| P0 | 6 | 0 | 0 | 0 | 6 | 6 | 0 | 0 |
| P1 | 4 | 0 | 0 | 0 | 4 | 0 | 4 | 0 |
| DBA/运维 | 8 | 0 | 6 | 1 | 1 | 6 | 1 | 1 |
| **合计** | **18** | **0** | **6** | **1** | **11** | **12** | **5** | **1** |

## 2. P0 阻断（6 项，全部 EXTERNAL_BLOCKED，全部阻断首批上线）

| 编号 | 条目 | 责任角色 | 状态 | 阻断原因摘要 |
|---|---|---|---|---|
| P0-1 | 权威 PostgreSQL 完整 DDL（除 BASE 身份表外全量基础表） | DBA / 数据架构权威方 | EXTERNAL_BLOCKED | 正式迁移 001-010 仅覆盖 R03/R04 局部表；未交付全量 DDL、幂等口径与历史碎片 SQL 处置关系 |
| P0-2 | BASE `public.users` / `public.employee` 身份表定义 | DBA + 双底座负责人 | EXTERNAL_BLOCKED | 空库 bootstrap 阻断于两表；未交付定义与权威归属 |
| P0-3 | 权威 Schema 指纹 | DBA | EXTERNAL_BLOCKED | 未交付生产只读导出的权威指纹（本仓 `t3-schema-compat-audit.json` 为代码侧兼容审计，不是权威 Schema 指纹） |
| P0-4 | 权威迁移版本账本 | DBA / 发布经理 | EXTERNAL_BLOCKED | 候选迁移（含 `pending-approval/20261230_fix01_assessment_event_compensation.sql`）仅 `EXTERNAL_APPROVAL_REQUIRED`，未入正式账本 |
| P0-5 | 完整表 / 字段 / 约束 / 索引权威清单 | DBA | EXTERNAL_BLOCKED | 未交付生产只读盘点清单 |
| P0-6 | 数据库错误码 / 事务边界 / 幂等契约 | DBA + 后端负责人 | EXTERNAL_BLOCKED | 未成文；本轮仅代码侧遵守，无权威契约对照 |

## 3. P1 条件阻断（4 项，全部 EXTERNAL_BLOCKED）

| 编号 | 条目 | 责任角色 | 状态 | 影响 |
|---|---|---|---|---|
| P1-1 | Outbox / Worker 契约 | 双底座负责人 | EXTERNAL_BLOCKED | 条件阻断（同步链对外验收） |
| P1-2 | 数据访问接口契约 | 双底座负责人 + 后端负责人 | EXTERNAL_BLOCKED | 条件阻断（API 权限/数据范围权威定义） |
| P1-3 | COS 文件及预签名访问契约 | 双底座负责人 + 运维 | EXTERNAL_BLOCKED | 条件阻断（附件闭环放行） |
| P1-4 | 经理岗三违与月度考核权威台账定义 | 业务负责人 | EXTERNAL_BLOCKED | 对首批人工闭环非阻断；条件阻断自动考核后续解锁 |

## 4. DBA / 运维阻断（8 项）

| 编号 | 条目 | 状态 | 影响 |
|---|---|---|---|
| OPS-1 | 生产只读盘点 | EXTERNAL_BLOCKED | 阻断 |
| OPS-2 | 生产备份策略及真实校验 | 部分（生产侧缺失） | 阻断 |
| OPS-3 | RPO / RTO | 缺失 | 阻断 |
| OPS-4 | 迁移失败恢复与应用回滚顺序 | 部分（生产成文基准缺失） | 阻断 |
| OPS-5 | Node / PostgreSQL / Git 版本基线 | 部分（生产版本未核查） | 条件阻断 |
| OPS-6 | 运行目录、Nginx、HTTPS、systemd/PM2 | 部分（生产侧 EXTERNAL_BLOCKED） | 阻断 |
| OPS-7 | 日志、监控、磁盘、备份观测 | 部分（监控/磁盘/生产备份 NOT_RUN） | 阻断 |
| OPS-8 | 旧 H5 / 旧 Worker 写入路径处置 | 部分（后置隔离成文；切流下线待裁定） | 非阻断 |

## 5. 本轮非外部类阻断/缺口（内部，如实披露）

| 编号 | 缺口 | 状态 | 影响与处置 |
|---|---|---|---|
| G-B | 正式 Docker Compose 运行态验证 | **EXTERNAL_BLOCKED** | 本机 Windows 与云主机 `vm` 均无容器运行时；GitHub Actions 无 runner。需隔离 Docker Engine 24+ / Compose v2 主机（≥4 GB 内存、可拉镜像、隔离网络）执行 `tools/wp-b/compose-runtime-verify.sh`。静态审查 7 项观察项 O-1…O-7 一并复核 |
| G-C | 权限业务裁定（《待确认决策表》D-1…D-6） | 待业务负责人书面确认（未批准） | 未裁定前员工域跨组织宽读一律 403 保守拒绝；不影响已放行人工链路；不得伪造批准 |
| G-A | 自动考核"扣分/快照/事件状态单事务"改造 | NOT_RUN（按任务书本轮不做） | 自动考核继续隔离（默认关闭 fail-closed）；上线后独立任务 |
| G-A2 | WP-A 残留说明 | 记录 | `fillMissingDeductions*` 历史补扣路径当前生产未调用、未挂开关；台账喂数调度未随开关停用；解锁需 WP-B 运行态 PASS + 经理岗台账 + 迁移入账本 + 独立验收签字 + 运维显式置 `HSE_AUTO_ASSESSMENT_ENABLED=true` 灰度 |
| G-P | COS/预签名、镜像/容器/日志秘密扫描、生产只读核查 | NOT_RUN / EXTERNAL_BLOCKED | 沿用 FIX01 缺口口径，见审批清单 P1-3 / OPS-1 |

## 6. 解除阻断的最小外部条件（按角色）

| 角色 | 必须提供 | 关联条目 |
|---|---|---|
| DBA / 数据架构权威方 | 权威 DDL、BASE 两表定义、权威 Schema 指纹、权威迁移账本（含候选迁移入账裁定）、表/字段/约束/索引权威清单、错误码/事务边界/幂等契约；生产只读盘点（配合）；生产备份策略与一次真实恢复校验、RPO/RTO、迁移失败恢复与回滚顺序确认、版本基线核实 | P0-1…P0-6、OPS-1…OPS-7 |
| 双底座负责人 | Outbox/Worker 契约、数据访问接口契约、COS 及预签名访问契约；旧 H5/旧 Worker 写入路径下线处置裁定 | P1-1…P1-3、OPS-8、P0-2 会签 |
| 业务负责人 | 经理岗三违与月度考核权威台账定义；《待确认决策表》D-1…D-6 的书面授权口径（逐项：批准范围 + 生效日期 + 签字） | P1-4、G-C |
| 运维 / 发布经理 | 一台隔离 Docker 主机或临时 CI Runner（Docker Engine 24+ / Compose v2）执行正式编排运行态验证并回填 `SPRINT13FIX02-COMPOSE-RUNTIME-VERIFICATION.md`；生产侧 Nginx/HTTPS/进程管理/日志监控磁盘/备份观测现状材料 | G-B、OPS-2/6/7 |

## 7. 声明

- 本清单未把任何缺失材料写成"已确认"；未自行生成权威 Schema 替代 DBA 交付；未伪造业务批准。
- 代码候选完成 ≠ 生产发布审批完成；生产发布审批完成 ≠ 获得实际部署授权。当前无生产授权，生产环境零变更。