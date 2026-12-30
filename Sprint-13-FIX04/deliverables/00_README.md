# HSE-Sprint-13-FIX04 — 生产上线阻断集中清理（交付总览）

> 最终状态：**`COMPLETED — WAITING FOR CHATGPT INDEPENDENT ACCEPTANCE`**  
> 生产 Go/No-Go 由 ChatGPT 独立审核判定；本交付不宣称 `PRODUCTION_RELEASE_READY=YES`。

## 唯一候选版本

| 项 | 值 |
|---|---|
| 仓库/分支 | `ljt8825-hash/HSE` / `integration/hse-sprint13-fix04-release-candidate` |
| HEAD | `1dabd89797bd76d5ce440e65ec4aa3c6905c7b34` |
| Tree | `9b305d7e4fc3736ba8228a7a4e209cf0a7f9650f` |
| Parent | `81ccabe710d5ede34a52a8caead6ac9464175d6b`（FIX03 唯一候选） |
| 基线 FIX02 | `a585862f3b0b275b8f7bcd4ae52072dafd94230c` |
| main / PR #7 | 未修改 main（`dfb6b9c0...`）；PR #7 保持 open、未合并、未更新 |
| 远端分支 | 已推送 `integration/hse-sprint13-fix04-release-candidate` 到 HSE 远端（非 main/PR） |

## 状态判定表

| 状态项 | 结果 | 依据 / 说明 |
|---|---|---|
| CODE_CANDIDATE_READY | **PASS** | 唯一候选已冻结、已推送远端；修改手机端隐患 Outbox + 部署脚本 + DBA 工具 + 审计快照 |
| DATABASE_AUTHORITY_PASS | **EXTERNAL_BLOCKED**（未通过） | 无生产 PG 只读入口；已交付只读指纹工具、只读 SQL 与 DBA 一次性提取请求；隔离库已自测 |
| LOCAL_DEPLOYMENT_PASS | **PASS** | 候选在 FIX04 worktree 启动 Express + 隔离 PG17，健康检查/API/小程序 v1/Outbox/Worker/备份恢复通过 |
| CLOUD_SERVER_INVENTORY_PASS | **PASS（只读盘点完成）** | 只读 SSH 盘点完成，未修改服务器；详见 `03` 与脱敏摘要 |
| MOBILE_API_MIGRATION_PASS | **PASS_WITH_GAPS** | 仓库版小程序 32/32 接口匹配 Express v1；隔离 PG 移动端 21 项联调 PASS；真实微信开发者工具/真机未运行；D 盘旧项目未覆盖 |
| LEGACY_H5_CUTOVER_READY | **NO — PENDING VERIFIED ALTERNATIVE** | 旧 H5 仍在线且直写飞书；仓库版小程序与 Express 替代已联调，但真实微信端与生产切换/回滚演练未执行，按约束不得关闭旧入口 |
| CREDENTIAL_AUDIT_STATUS | **PARTIAL — EXTERNAL_BLOCKED** | 旧 H5 环境 4 个已知测试字符串 0 匹配；无生产 PG 用户/密码核验入口；其他环境/数据库用户级复用未证实，继续按潜在泄露处理 |
| PRODUCTION_DEPLOYMENT_READY | **NO / NOT_RUN** | 生产部署、Nginx 切换、systemd 启动、Node22 安装、生产 DB 迁移均未执行；脚本与变更单已准备，待 ChatGPT 审核后执行 |
| PRODUCTION_RELEASE_READY | **NO** | 上述生产阻断未消除 |

## 本轮代码与工具变更（10 个文件，+761/-28）

1. `server/services/mobileV1OpsService.js`（+75/-12 区域）：小程序 v1 隐患 `submit/assign/rectify/review` 在真实 PG 事务内写入业务状态并调用 `enqueueOutboxNextRevision` 生成 `hazard` Outbox（rev1→rev4 链）；无 `db.connect` 的旧单元测试 fake db 保留直查 fallback，不破坏既有测试；Outbox 失败回滚业务事务。
2. `server/db/audit/t3-schema-compat-audit.json`：按修改后的 `mobileV1OpsService.js` 行号重新生成 T3 静态 SQL 审计快照（未删改断言）。
3. `deploy/fix04/db-schema-fingerprint.cjs`：生产可用的只读 Schema 指纹工具（强制 `default_transaction_read_only=on` + 只读事务；采集表/列/约束/索引/序列/视图/函数/触发器/权限/迁移账本摘要；输出 SHA256 schemaFingerprint）。
4. `deploy/fix04/dba-readonly-extract.sql`：DBA 一次性只读提取 SQL（11 个分区，含列/约束/索引/权限/角色/迁移账本/基线对象存在性/重复预检/行数）。
5. `deploy/fix04/inventory-migrations.cjs`：迁移/DDL 静态盘点工具（分类、风险标记、SHA256）。
6. `deploy/fix04/deploy-candidate.sh`：正式服务器候选部署脚本（默认 PLAN_ONLY；显式 `HSE_APPLY=YES` 才执行；并行安装 Node22 到 `/opt/hse-node22`；不改旧 H5/Nginx/DB；健康检查 `/api/health`）。
7. `deploy/fix04/rollback-candidate.sh`：候选服务回滚脚本（仅回滚 `hse-candidate.service` 软链/服务，不触碰旧 H5/Nginx/DB）。
8. `deploy/fix04/hse-candidate.service.template`、`deploy/fix04/nginx-hse-candidate.conf`、`deploy/fix04/env.candidate.example`：systemd、Nginx、环境变量模板（无秘密）。

## 本机隔离验证摘要

- 隔离 PG17 端口 55433，候选 Express 端口 15855（`db=test_hse_fix04_iso`，clone 自 FIX03 隔离快照）与 15856（`db=test_hse_fix04_worker`，用于 Worker 回归）。
- 小程序 v1 真实 PG 联调：**21/21 检查 PASS**；隐患 `id=10` 经 `submit→assign→rectify→review` 最终 `closed`，Outbox rev `[1,2,3,4]` 全部 `pending`；附件上传/授权 URL 201/200；`sys_operation_log` 可读；详见 `evidence/mobile-v1-replay.json`。
- Outbox Worker（模拟飞书适配器，不连生产飞书）：**20/20 检查 PASS**，覆盖消费、Outbox 失败回滚业务、幂等、同聚合批量、超时重试、死信重放、双 Worker 并发、重启租约回收；详见 `evidence/outbox-integration.json`（本机隔离测试库存在 2 条历史测试 dead 事件，不影响场景断言）。
- 备份恢复：`pg_dump -Fc test_hse_fix04_iso` exit 0（1,077,172 bytes）；`pg_restore --exit-on-error` exit 0；逐表比对 **169 表、719 行、0 差异、identical=true**；dump 仅留本机，不公开上传。
- Vben clean build：exit 0，429 文件 / 7,825,276 bytes，`index.html` SHA256 与 FIX03 一致（前端未改）。
- 既有 `server/__tests__/sprint04-mobile-v1.pg.integration.test.js` 在本轮数据库 clone 上 **FAIL（13/13）**，日志保留：其 fixture 使用已移除的 `employee.department` 列（旧 schema 假测试，非服务缺陷）。未删改用例或降低断言；改写为真实 schema fixture 超出本轮范围；本轮以 `mobile-v1-replay.cjs` 真实 schema 联调替代，并如实保留该失败日志。
- 全量 Jest：exit 0，**167/167 suites、2781/2781 tests PASS**（190.7s；`logs/jest-full.log`、`logs/jest-full.exit`）；受影响专项单测 86/86 PASS（exit 0）；详见 `07_WP-F_REGRESSION.md`。

## 公开证据上传

- 目录：`ljt8825-hash/HSE-R34-production-delivery-public/Sprint-13-FIX04/`
- 上传内容：解压目录、原始 `HSE-SPRINT13-FIX04.zip`、`SHA256SUMS`、`FILE_SIZES`；上传后逐文件回读大小与 SHA256。
- 公开证据提交 SHA / Tree / Parent 与回读结果见最终回执（打包后写入 `release/remote-verify.json` 与上传日志）。

## 剩余阻断

见 `08_GO_NOGO_AND_NEXT.md`：生产 DB 权威（P0，EXTERNAL_BLOCKED）、生产部署与 Node22/密钥/Nginx/systemd（P0，待审核）、旧 H5 直写飞书与 D 盘小程序旧版切换（P0）、凭据数据库层复用核验/轮换（P0）、Docker/真实微信端（NOT_RUN）、事故/三违飞书 Outbox（P1_DEFERRED）。