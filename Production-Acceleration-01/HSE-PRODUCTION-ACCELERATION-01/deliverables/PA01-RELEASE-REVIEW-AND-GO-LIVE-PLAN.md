# HSE-PRODUCTION-ACCELERATION-01 最终发布审查与上线执行方案

| 项 | 内容 |
| --- | --- |
| 日期 | 2026-12-30（Asia/Shanghai） |
| 候选分支 | `integration/hse-production-acceleration-01`（本地）；远端 ref **未创建** |
| 最终代码候选 | `009debc40219a0dce88f92b5e109da5181398b94`（tree `73071bb5c70072ecca22aee7ebdcb164b7d7cce4`） |
| FIX03 基线 | `21e6c36dd0e4ae95cd6f481eb8673a8413c49fff`（tree `e049e1118642e70418f972e5a907feebe99fd6a3`） |
| 差异 | 2 提交（`1f8a94c`、`009debc`），15 文件，+865 / −104，仅 WP-A Worker 发布门禁与测试 |
| 技术状态 | `TECHNICAL_CANDIDATE_READY`（本地候选 + 本地测试/构建；真实运行态与远端交付仍阻断，见下） |
| 外部审批状态 | `EXTERNAL_APPROVAL_PENDING` |
| 生产发布审批 | **未达到 `READY_FOR_PRODUCTION_RELEASE_APPROVAL`**（P0 外部材料 0 项已核验、运行态 EXTERNAL_BLOCKED、远端分支未创建） |
| 授权状态 | 未申请/未获得生产发布批准；`PRODUCTION_RELEASE_APPROVED`=否、`PRODUCTION_DEPLOYED`=否 |

> 本文件是审查材料与执行预案，不构成生产部署、迁移、切流、回滚授权。任何生产动作须在全部准入门禁满足并由用户明确批准后执行。

## 1. 最终代码候选审查

### 1.1 本轮落地（仅 WP-A）

| 项 | 落地内容 | 本地验证 | 真实运行态 |
| --- | --- | --- | --- |
| A1 部署硬门禁 | `deploy/scripts/worker-health-gate.sh` 共享 fail-closed 门禁；`deploy.sh` 移除 `wait_worker_running \|\| true`；Worker 健康必须同时满足：容器存活 + 心跳新鲜 + status=running + DB `SELECT 1` + 连续错误可控 + `runsCompleted>=1` + `lastRunAt` 新鲜；不满足则部署非 0 退出且不输出部署成功 | bash -n / node --check / YAML 校验 / 单测 / fake-docker 6/6 PASS | NOT_RUN / EXTERNAL_BLOCKED |
| A2 回滚硬门禁 | `rollback.sh` 回滚后调用同一 Worker 硬门禁；Worker 未恢复则 `all_healthy=false` → 回滚 `exit 1`；镜像覆盖同时作用于 `hse-backend` 与 `hse-outbox-worker` | 语法/静态/单测通过 | NOT_RUN / EXTERNAL_BLOCKED |
| A3 CI/CD 统一 | `ci-cd.yml` deploy job 成为唯一正式发布入口：仅 `workflow_dispatch` + `deploy_enabled=true`，统一调用 `deploy/deploy.sh`；`deploy.yml` 移除 SSH/`up -d`，降级为 `build-verify`（lint/typecheck/test/build），保留构建保护 | YAML 解析与结构断言通过 | GitHub Actions 当前 0 job 失败，EXTERNAL_BLOCKED |
| A4 Worker 监控 | 心跳文件（/tmp，只读根文件系统 + tmpfs）；容器内 CLI `outbox-worker-healthcheck.cjs`；管理员只读端点 `GET /api/admin/outbox/worker-health`；字段覆盖存活、最后成功消费时间、pending/dead/retry、最老未处理事件年龄、DB 连接、连续错误 | 单测/静态通过 | 真实端点/数据面 NOT_RUN / EXTERNAL_BLOCKED |

### 1.2 关键文件（最终树）

- `deploy/scripts/worker-health-gate.sh`
- `deploy/deploy.sh`
- `deploy/rollback.sh`
- `deploy/docker-compose.production.yml`（Worker healthcheck + 心跳 tmpfs/env）
- `.github/workflows/ci-cd.yml`、`.github/workflows/deploy.yml`
- `server/workers/outboxWorkerHealth.js`、`server/workers/outboxWorkerRuntime.js`
- `server/scripts/outbox-worker-healthcheck.cjs`、`server/scripts/run-outbox-worker.cjs`
- `server/routes/outboxAdmin.js`
- `server/__tests__/wp-a-worker-health.unit.test.js`

### 1.3 安全与范围核对

- 未引入无关功能；未改小程序、未改自动考核、未放开跨组织权限、未重建双底座。
- 未修改 `main`、未合并 PR #7、未触碰 FIX01/FIX02/FIX03 历史目录。
- 未连接/修改腾讯云生产数据库、未部署/重启正式服务、未切流/回滚生产。
- 未公开生产秘密、真实业务数据或未授权源码。

## 2. 远端交付与公开证据

| 项 | 状态 | 说明 |
| --- | --- | --- |
| 候选分支远端创建 | **FAIL（阻塞）** | `git push` 被 GitHub 拒绝：`refusing to allow an OAuth App to create or update workflow .github/workflows/ci-cd.yml without workflow scope`；`integration/hse-production-acceleration-01` 远端 ref 不存在 |
| 最小授权请求 | 待用户执行 | 当前 `gh` token scopes 为 `gist, read:org, repo`，缺 `workflow`。需用户通过 GitHub 官方授权流程补齐 `workflow` scope，或用具备 workflow 权限的凭据/人工执行推送；**不得**绕过、删除 workflow 文件或伪造推送成功 |
| 推送恢复后动作 | 待执行 | 原样推送已验证提交 `009debc40219a0dce88f92b5e109da5181398b94` 到 `refs/heads/integration/hse-production-acceleration-01`，随后远端回读 ref/commit/tree 核验 |
| 公开证据仓库 | 详见 `PA01-PUBLISH-AND-READBACK.md` | 仓库 `ljt8825-hash/HSE-R34-production-delivery-public`，目录 `Production-Acceleration-01/`；不覆盖 FIX01/FIX02/FIX03 及其他工作线证据 |

## 3. 生产上线仍存在的 P0 阻断

| # | P0 阻断 | 责任方 | 当前证据/状态 |
| --- | --- | --- | --- |
| P0-1 | 候选分支未真正推送/远端 ref 未创建 | 用户/发布负责人（需补 `workflow` scope） | push-attempt.log 拒绝原文；远端 ref 404 |
| P0-2 | 真实 Docker/Compose Worker 运行态未验证（Compose 启动、真实消费、幂等、异常退出自动恢复、DB 断连恢复、部署失败、回滚恢复、backlog 下降、健康故障反映） | 运维（提供隔离环境）+ 实施方执行 | `EXTERNAL_BLOCKED`；环境申请单与 `tools/wp-b/runtime-verify.sh` 已备 |
| P0-3 | 权威 PostgreSQL DDL 缺失；空库 bootstrap 被 `public.users` 阻断；BASE users/employee 权威定义缺失 | DBA | `EXTERNAL_BLOCKED`（DBA-1/DBA-2） |
| P0-4 | 正式 Schema 指纹与表/字段/约束/索引权威清单缺失 | DBA | `EXTERNAL_BLOCKED`（DBA-3/DBA-5） |
| P0-5 | 正式迁移账本为空；正式迁移顺序与回滚策略、正式/预发迁移回滚执行记录缺失 | DBA | `EXTERNAL_BLOCKED`（DBA-4/DBA-6） |
| P0-6 | 生产备份恢复证明、PITR 能力与 RPO/RTO 未取得/未演练 | DBA + 运维 | `EXTERNAL_BLOCKED` / `PARTIAL`（DBA-7/8/9） |
| P0-7 | 双底座权威契约未签字：PG 权威定义、飞书只读副本契约、Outbox/Worker 契约、失败重试幂等、COS 附件契约、事务边界/错误码 | 双底座负责人 | `EXTERNAL_BLOCKED`（DB-1~DB-6，6 项） |
| P0-8 | 生产只读盘点/版本与编排形态/环境变量名称与责任人/Worker 监控证明/旧 H5 与旧 Worker 写入路径处置方案缺失 | 运维 | `EXTERNAL_BLOCKED` / `PARTIAL`（OPS-1~9） |
| P0-9 | D-1~D-6 权限书面裁定、首批事故模块开放范围、三违首批业务范围、自动考核关闭范围、非首批入口隔离确认缺失 | 业务负责人 | `EXTERNAL_BLOCKED`（BIZ-1~5）；当前保持 fail-closed/自动考核默认关闭 |
| P0-10 | GitHub Actions 不可用（最近运行 0 job 立即失败，self-hosted runner=0） | 运维/GitHub 账号管理员 | `EXTERNAL_BLOCKED`（WP-B 已取证） |

> 详细 29 项逐项状态见 `PA01-EXTERNAL-APPROVAL-MASTER-LEDGER.md` 与 `evidence/wp-c/pa01-approval-ledger.json`（已提供/已核验=0）。

## 4. 上线执行方案（仅在获批后执行）

### 4.1 组织与职责

| 角色 | 职责 |
| --- | --- |
| 发布总指挥（用户/项目负责人） | 批准上线窗口、冻结变更、决定继续/暂停/回滚 |
| DBA | 迁移前备份校验、迁移执行与账本登记、回滚数据库、指纹核对 |
| 运维 | 隔离/预发验证、生产服务器检查、Compose 部署、Nginx/HTTPS 与旧链路处置、监控告警 |
| 后端实施方 | 部署脚本执行/日志核对、API/Worker 健康确认、问题定位 |
| 业务负责人 | 首批开放范围与权限裁定、业务验收、自动考核关闭确认 |
| 安全/独立验收人 | 证据复核、权限与密钥边界核验、生产准入签字 |

### 4.2 上线前置门禁（全部满足方可进入窗口）

- [ ] 29 项外部审批材料中所有阻断项为 `VERIFIED`；已提供/已核验不为 0；
- [ ] 双底座权威契约签字；正式迁移账本、DDL、Schema 指纹、迁移顺序/回滚策略齐备；
- [ ] D-1~D-6 书面裁定，未批准权限继续关闭；首批范围冻结清单经业务/安全签字；
- [ ] 运维已提供隔离/预发环境并通过 `tools/wp-b/runtime-verify.sh`（`RESULT= PASS`），原始日志归档；
- [ ] 候选分支已推送并由远端回读 commit/tree 一致；
- [ ] 生产备份经校验可恢复，PITR 与 RPO/RTO 已确认；
- [ ] 上线窗口、通知范围、回滚决策人明确；
- [ ] 自动考核保持关闭（`HSE_AUTO_ASSESSMENT_ENABLED` 非 `true`/缺省）。

### 4.3 执行步骤（顺序执行，任一步失败即停止并评估回滚）

1. **窗口前冻结**：记录当前生产版本（前端/后端/Worker 镜像 digest/tag、Compose 文件校验和、当前数据库迁移版本/Schema 指纹）；停止非紧急变更。
2. **数据库备份**：DBA 执行生产备份并验证可恢复（`pg_restore --list`/恢复演练基线）；记录备份文件路径、大小和 SHA256。
3. **数据库迁移**：仅执行已入正式迁移账本并由 DBA 签字批准的 SQL；记录开始/结束时间、退出码、迁移后指纹/行数；失败立即停止并按回滚策略恢复。
4. **部署**：由唯一入口（`ci-cd.yml` 手动 `workflow_dispatch` + `deploy_enabled=true`，或经批准的等效 `deploy/deploy.sh` 执行）部署；确认脚本退出码 0，部署日志不得含密钥/连接串。
5. **硬门禁验收**：`hse-outbox-worker` 容器 healthy + CLI 健康门禁通过（心跳新鲜、running、DB 可连、连续错误可控、`runsCompleted>=1`、`lastRunAt` 新鲜）；API `/api/health` 正常；前端可访问；数据库健康。
6. **业务冒烟**：按首批范围冻结清单逐项验证（人工 MANUAL 三违/事故/隐患链路、权限 fail-closed 403 验证、未批准入口关闭、自动考核关闭探针）；越权请求零写库。
7. **Outbox 验证**：观察 pending/dead/retry 数量、最老未处理年龄、最后成功消费时间；验证 pending 可下降至 0，重复消费幂等。
8. **观察期**：至少 30 分钟观测错误率、日志、Worker 状态；期间禁止开启自动考核与未批准权限。
9. **收尾**：记录上线证据（命令、退出码、日志、健康 JSON、截图/查询结果）、更新台账；通知相关方；保留回滚窗口。

### 4.4 回滚触发与步骤

**触发条件（任一）**：API/前端连续不可用；Worker 健康门禁失败且无法在窗口内恢复；Outbox pending 持续增长/出现死信且无法解释；数据库迁移/指纹异常；权限越权或自动考核误开启；业务验收严重失败。

1. 发布总指挥下令回滚，记录时间与原因；
2. 执行 `deploy/rollback.sh`（需保证目标版本镜像存在且 `.env.production` 可用）；回滚脚本内 Worker 恢复为硬门禁，**Worker 未恢复则回滚必须报失败并继续人工处置**；不得把 API 健康当完整系统健康；
3. 如涉及数据库：按 DBA 已批准的数据库回滚/恢复预案执行（含备份恢复/PITR），记录指纹；
4. 回滚后验证：服务健康、Worker 心跳+消费循环重新建立、Outbox pending 可继续消费、权限与自动考核开关状态未变；
5. 归档回滚日志并复盘；未完成回滚验证前不得报告“已恢复”。

### 4.5 沟通与证据

- 上线前/完成/回滚各发一次通知（模板与责任人在发布审批时确认）；
- 所有命令、退出码、日志、健康快照、DB 查询结果、证据路径入台账；
- 生产秘密不得贴入聊天/工单/日志；环境变量只登记名称与责任人。

## 5. 可进入正式生产审批的条件与责任方

| 条件 | 责任方 | 当前状态 |
| --- | --- | --- |
| 代码候选已验证并推送远端（含 workflow 权限） | 实施方 + 用户 | 本地候选完成；推送 EXTERNAL_BLOCKED |
| 真实运行态验证 PASS | 运维（环境）+ 实施方（执行） | EXTERNAL_BLOCKED |
| DBA 9 项材料齐备并 VERIFIED | DBA | 0 项 VERIFIED |
| 双底座 6 项契约签字并 VERIFIED | 双底座负责人 | 0 项 VERIFIED |
| 运维 9 项材料齐备并 VERIFIED | 运维 | 0 项 VERIFIED |
| 业务 5 项裁定/范围确认并 VERIFIED | 业务负责人 | 0 项 VERIFIED |
| 首批范围冻结清单签字 | 发布总指挥 + 业务/安全 | 待签字 |
| 正式生产发布审批 | 用户/发布审批人 | 未批准 |

## 6. 状态判定

- `TECHNICAL_CANDIDATE_READY`：**是（限本地代码候选；真实运行态与远端交付未完成）**；
- `EXTERNAL_APPROVAL_PENDING`：**是**；
- `READY_FOR_PRODUCTION_RELEASE_APPROVAL`：**否**（P0-1~P0-10 尚未关闭）；
- `PRODUCTION_RELEASE_APPROVED`：**否**；
- `PRODUCTION_DEPLOYED`：**否**。
