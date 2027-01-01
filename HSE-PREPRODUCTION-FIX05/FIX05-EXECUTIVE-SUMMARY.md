# FIX05 执行摘要（生产上线关键路径集中准备）

基线：`304c544d41fdf8057723e3ab0966da65befb1cdf`（Tree `6e037bc48f7ac8267e6ac847eace472555ce61bd`）
代码分支：`integration/hse-preproduction-fix05-release-readiness`
文档分支：`docs/hse-preproduction-fix05-release-readiness`
本地代码提交：`07cb012dcae7471056038aa28c47ec858e2dd426`（本地父 `6721f33c...`，Tree `e51b530a...`；远端最终 Commit/Parent/Tree 以最终回执为准）
公开证据目录：`HSE-PREPRODUCTION-FIX05/`

## 1. 最终状态（分项报告）

| 字段 | 值 | 说明 |
|---|---|---|
| `CODE_STATUS` | **PASS_WITH_GAPS** | 完成 FIX05 生产准备相关代码/模板/工具：HOST 监听修复、DB SSL/连接池配置、Health scheduler 开关、Worker SSL、只读审计 SQL、API 盘点、部署/回滚脚本与模板；无生产部署/迁移执行。差距为外部资源与生产真实验证未完成 |
| `LOCAL_TEST_STATUS` | **PASS（单元测试）/ PARTIAL（集成夹具）** | 全量 Jest 第2轮：177/177 套件、2870/2870 用例通过，exit 0；首轮失败日志保留。专项本地验证（只读 SQL、Express 生产模式本地启动、模板、API 盘点、飞书静态审计、迁移盘点）均 exit 0。既有 schema-status 集成测试 1/3 失败（测试专用夹具库不匹配，日志保留），不计 PASS |
| `PRODUCTION_READINESS` | **NOT_READY** | 生产 PG 未只读审计、迁移未审批、生产主机/Nginx 未盘点、旧 Worker 直写飞书未隔离、微信/飞书/COS 未联调等 P0 阻断未关闭 |
| `EXTERNAL_APPROVAL_REQUIRED` | **YES** | 需生产只读 PG 账号、生产主机只读盘点权限、DBA 迁移/备份窗口、Cloudflare 旧 Worker 下线/隔离、微信/飞书/COS 测试资源、域名/TLS 审批 |
| `GO_LIVE_DECISION` | **NO_GO / NOT_READY** | 本轮仅完成方案、模板、静态审查和本地隔离验证，提交 ChatGPT 独立验收；不得部署、迁移、切流或宣布生产 READY |

## 2. 本轮已实际完成并验证

### WP-A：腾讯云生产 PostgreSQL 接入与迁移准备

- 全量迁移资产盘点：194 个相关文件（core_migration 23、pending_approval 13、legacy_sql_or_doc 157、other 1）；核心执行器 `run-migrations.cjs` 仅识别 9 个核心迁移（000、001、005–011），且只允许 `test_*/*_test` 库，**不能直接用于生产库名**。
- 生成纯只读 `PRODUCTION-PG-READONLY-AUDIT.sql`（145,971 bytes，41 条 SELECT/WITH，40 个 check_id：A1–A11、D01–D26，含 A7C 额外表识别），只使用系统目录/只读查询，无临时表/函数/DML/DDL。
- 本地隔离 PG 验证：静态只读违规 0；`test_hse_fix03_safety`（205 public 表）与临时空库各 41/41 执行成功，空库缺失表/列走 SKIP 不报错；修复了 bigint/text CASE 类型冲突。
- 输出 `PRODUCTION-PG-READONLY-AUDIT.md`（每条检查目的/预期/异常判定）与 `PG-MIGRATION-ROLLBACK-PLAN.md`（空库初始化顺序、兼容性检查顺序、依赖图、历史数据前置、迁移后校验、失败回滚、不可回滚补偿、备份与 PITR 验证）。
- 本地 `--status` 只读执行（exit 0）显示账本 9 条但 `structuralCheck.ok=false`（通用测试库含额外测试表/列），印证执行器对非精确指纹 fail-closed；未做出任何生产兼容性结论。

### WP-B：Express 统一 API 生产部署准备

- 代码修复（均在隔离 worktree 并提交）：
  1. `server/utils/deployConfig.js` 新增 `resolveListenHost`、连接池 env 配置（默认 30/30000/5000）、`buildSslConfig`（DB_SSL/CA/默认校验证书）、health scheduler 开关；
  2. `server/config/db.js` 支持连接池 env 与 SSL（默认行为不变）；Worker `run-outbox-worker.cjs`/`feishuOutboxWorker.js` 同步 SSL；
  3. `server/app.js` 读取 `HOST`（显式 HOST 时传绑定地址，未设置保持历史两参 listen 行为）；`employeeHealthCheckScheduler.js` 支持 `HEALTH_CHECK_ENABLED=false` 关闭（默认仍启用）。
- 新增 `fix05-deploy-config.unit.test.js` 4 用例全部通过。
- 静态 API 盘点：107 路由挂载、544 条唯一 method+path（GET 287、POST 169、PUT 47、DELETE 39、PATCH 2）；鉴权分布：全局 JWT 503、公开 8、`mobileAuthGuard` 32、路由级 JWT 1；形成 `EXPRESS-API-INVENTORY.md`（含 `express-api-inventory.json`）。
- 真实本地 Express（`NODE_ENV=production`）验证通过：`HOST=127.0.0.1` 仅回环监听；匿名 `/api/health` 200 无 `database`；管理员 JWT `/api/postgres/status` 200 且 `online=true`；无 token 401，未绑定员工 `/api/mobile/v1/me` 403 `EMPLOYEE_NOT_BOUND`；DB 不可达时服务仍监听、匿名 health 仍 200、admin postgres status 503 → 证明匿名 health 不可作为 DB 就绪探针，部署脚本改用管理员 JWT 就绪校验。
- 部署模板/脚本：`env.production.example`、主服务/Worker systemd 模板、Nginx 草案、`deploy-production.sh`（默认 PLAN_ONLY）、`rollback-production.sh`（默认 PLAN_ONLY）、`validate-deploy-templates.cjs`（通过）。模板默认关闭调度器/WPS/飞书/Outbox，默认 HOST=127.0.0.1、DB_SSL=true；不修改旧 H5/旧 Nginx、不执行迁移。

### WP-C：历史数据与外部联调准备

- `HISTORICAL-DATA-MIGRATION-MAP.md`：来源清单（飞书/旧 H5/旧 Cloudflare Worker/旧小程序）、实体→PG 表映射、字段转换规则、重复/缺失/冲突处理、增量与最终切换顺序、数据量/抽样/全量核对、失败回滚与旧入口关闭。明确 `r04-legacy-migration.cjs` 正式写入仅覆盖活动/培训与附件 staging，员工/组织/用户/绑定/巡检/隐患仅控制面 staging，未实现全量自动迁移。
- 路由矩阵：24 条旧路由，`v1Available=24`、`v1Missing=0`（静态契约）。
- `FEISHU-DIRECT-WRITE-AUDIT.md`：静态审计 34 findings（allowed 1、legacy_runtime_direct_writer 1、legacy_worker_other 3、development_tool_only 14、test_only 15、unclassified 0）；唯一允许生产写端 `server/services/feishuBitableClient.js`；**上线阻断**：旧 CF Worker `worker/storage/feishuAdapter.js` 仍具直接写飞书能力（默认守卫关闭不等于生产环境已关闭）；人工补充 WPS `/api/wps/dbsheet/integration-test|cleanup` 具外部写删能力，生产必须保持关闭且不配置 WPS 凭证。
- `WECHAT-FEISHU-COS-EXTERNAL-RESOURCE-CHECKLIST.md`：逐项列出微信 AppID/AppSecret/HTTPS 白名单/测试员工/绑定规则、飞书测试租户/表副本/最小权限/字段映射/幂等重试死信对账、COS 隔离桶最小权限与测试场景，并给出缺什么/为什么/谁提供/提供后能做什么/不提供对上线影响。
- `CROSS-PLATFORM-ARCHITECTURE-GAP-REPORT.md`：10 项目标架构逐项判定、代码位置与修复建议，列出 P0/P1 差距。

## 3. 哪些生产上线阻断已由代码/隔离环境证据解决？

- 只读审计 SQL 工具已就绪并验证（不解决“生产已审计”，B01 仍 OPEN）；
- Express HOST 监听、DB SSL/连接池、Worker SSL、scheduler 开关、模板默认安全项已实现并在本地验证；
- 匿名 health 不能做 DB 就绪探针的坑已识别并写入部署脚本/方案；
- API 清单、飞书写入路径审计、迁移盘点、历史映射与外部资源清单已交付；
- 本地单元全量测试通过（第 2 轮 2870/2870），首轮失败日志保留。

## 4. 哪些仍必须依赖真实外部资源？

- 生产 PG 只读审计与 DBA 迁移/回滚/备份 PITR；
- 生产主机只读盘点、域名/TLS、旧 H5/旧 Worker 实际配置与切流演练；
- 旧 Cloudflare Worker 下线/隔离（飞书直写阻断）；
- 微信 AppID/AppSecret/HTTPS 白名单/测试员工；
- 飞书测试租户/表副本/最小权限应用/字段映射；
- COS 隔离桶与最小权限账号；
- 真实 TLS 端点/CA 验证、生产监控与日志脱敏验证。

## 5. 距离正式生产发布审批还差哪些事项？

1. 关闭 B01–B08、B12、B14、B16 等 P0 阻断（见 `PRODUCTION-GO-LIVE-BLOCKER-MATRIX.md`）；
2. 完成真实生产只读审计并出具兼容性判定；完成隔离库迁移全流程/回滚演练与备份 PITR 验证；
3. 完成生产部署预发演练（Linux systemd + Nginx + TLS + 健康/就绪/回滚）和旧入口切流/回退演练；
4. 完成微信/飞书/COS 真实测试资源联调并逐项留证；
5. 补齐历史数据正式迁移脚本（员工/组织/用户/绑定/巡检/隐患）与真实导出对账；
6. 生产配置核验（WPS 关闭/凭证空、调度器/Worker 默认关闭、密钥注入、Vben 构建产物）；
7. 提交发布审批材料与最终变更窗口。

## 6. 可并行推进的任务

- 生产只读盘点与生产只读 PG 审计（运维/DBA 授权后并行）；
- 微信、飞书、COS 三类外部资源申请与测试环境准备可并行；
- 历史数据只读导出与实体映射脚本开发（在隔离库）可并行；
- Vben 生产构建产物校验与 Linux 预发部署演练可并行；
- 旧 Worker 下线/隔离审批与旧入口访问日志盘点可并行。

## 7. 有没有任务因缺少权限未执行？

有：生产 PG 只读审计、生产主机/Nginx/systemd 只读盘点、生产部署/迁移/备份 PITR 演练、Cloudflare 旧 Worker 核实与下线、微信/飞书/COS 真实联调、生产 TLS 真实连接验证均因缺少账号、权限或外部资源未执行（均标 `NOT_RUN` / `EXTERNAL_APPROVAL_REQUIRED`）；未尝试绕过或未授权连接。

## 8. 实际验证 vs 方案/静态审查

- **实际验证**：本地全量 Jest（2870 用例，exit 0，重跑日志）、FIX05 4 单项单测、只读审计 SQL 在本地满库/空库实际执行、本地真实 Express 生产模式启动与 HTTP 探针、部署模板静态校验、迁移状态只读实际执行、API 静态盘点脚本、飞书写入静态审计脚本、迁移盘点脚本。
- **方案/静态审查**：生产部署预案、Nginx/systemd 模板、迁移与回滚/备份 PITR 方案、历史数据映射、外部资源清单、跨端架构差距、阻断矩阵、生产只读审计 SQL 在生产上的结果（未执行）。
- **未通过项**：既有 `r04-t3-schema-status.integration.test.js` 1/3 失败（通用测试库夹具不匹配，日志保留，不宣称通过）。

## 9. 交付物索引

必需 14 项文档 + SQL 均在本目录：`FIX05-EXECUTIVE-SUMMARY.md`、`PRODUCTION-PG-READONLY-AUDIT.md`、`PRODUCTION-PG-READONLY-AUDIT.sql`、`PG-MIGRATION-ROLLBACK-PLAN.md`、`EXPRESS-PRODUCTION-DEPLOYMENT-PLAN.md`、`EXPRESS-API-INVENTORY.md`、`HISTORICAL-DATA-MIGRATION-MAP.md`、`FEISHU-DIRECT-WRITE-AUDIT.md`、`WECHAT-FEISHU-COS-EXTERNAL-RESOURCE-CHECKLIST.md`、`CROSS-PLATFORM-ARCHITECTURE-GAP-REPORT.md`、`PRODUCTION-GO-LIVE-BLOCKER-MATRIX.md`、`TEST-RESULTS.md`、`UNVERIFIED-ITEMS.md`、`CHANGELOG.md`；另有 `FIX05-SOURCE-CHANGES.patch`、`FIX05-SOURCE-CHANGES-STAT.txt`、`source/`、`evidence/`、`logs/`、`exit-codes/`、`env.production.example`、systemd/Nginx 模板与 API 盘点 JSON。
