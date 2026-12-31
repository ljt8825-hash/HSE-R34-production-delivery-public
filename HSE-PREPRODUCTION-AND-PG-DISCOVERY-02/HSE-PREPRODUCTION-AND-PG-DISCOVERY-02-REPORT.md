# HSE-PREPRODUCTION-AND-PG-DISCOVERY-02 综合报告

## 0. 结论与最终状态

**本轮状态：`EXTERNAL_APPROVAL_REQUIRED`（外部条件阻断；同时存在可继续由 DeepSeek 处理的材料缺口，但生产上线前置条件未满足）。**

不宣布 `PRODUCTION_READY`、`PRODUCTION_RELEASE_READY`、`GO-LIVE_APPROVED`。

一句话结论：**生产主机不是 PG 运行地，腾讯云账号内是否已有 PG 因无 CAM 只读凭据无法查清；候选 Express+PG17+Outbox 在本机隔离环境可运行且 001/005–011 增量迁移通过，但严格空库无法初始化；小程序 34 个旧端点均已给出 38 项矩阵适配，真实微信联调外部待授权；飞书→PG 合成演练 9/9 通过但未触碰真实飞书；当前候选 SHA 的 GitHub Actions 无 run，且账户存在账单阻断，CI 仍为未触发。**

## 1. 固定输入与执行产物

| 项 | 值 |
|---|---|
| 固定代码候选 | `c0f23a1810c6e1326b097c6a7ffd2e263e110936` |
| 代码分支（本轮） | `integration/hse-unified-preproduction-02` @ `12b8f0b11dd061136fa7da2347e0b52c042286a9`（parent `c0f23a18...`） |
| 文档分支（本轮） | `docs/hse-preproduction-and-pg-discovery-02`，基线远端 main `dfb6b9c0cab8f48ec5af7d29552f503fd0a15e80` |
| 上一轮生产盘点 | `docs/hse-unified-production-readiness-01` @ `70d43cb5a3a82f55fd8dbb2ecf4541db15f2860f` |
| 安全边界 | 未改 main/PR #7/#8/#9、未部署/重启生产、未执行生产 DDL/DML、未读生产密钥值、未覆盖 D 盘原小程序 |

## 2. 逐项回答验收问题

### 2.1 正式 PostgreSQL 是否真实存在？在哪里？

- **生产主机**：无本地 PostgreSQL 二进制、无 5432 监听、无 postgres 进程；`/etc/h5-mobile/h5-mobile.env` 仅有飞书/旧 Worker/JWT 类键名，无 `DB_*`/`PG*`/`DATABASE_URL`。因此**生产主机没有 PG，现有旧 H5 也不存在 PG 连接**（已验证事实）。
- **腾讯云账号**：本机与生产主机均无 `tccli`/腾讯云只读凭据，无法查询云数据库实例资产，状态为 **`CLOUD_INVENTORY_BLOCKED`**，不能诚实写账号级 `NOT_FOUND`（外部阻断）。
- 本机 55432/55437 是隔离测试库；529 等本地旧模板库不是生产库。

### 2.2 如果存在，如何以最小权限完成只读审计？

见 `WP-B-READONLY-ACCESS-REQUIREMENTS.md`：CAM `QcloudPostgreSQLReadOnlyAccess`（或只读 Describe 策略）+ 生产库独立只读账号（`default_transaction_read_only=on`、仅 CONNECT/USAGE/SELECT、无 DDL/DML），拿到后执行 `WP-C-READONLY-SQL.sql` 并保存原始退出码与输出。

### 2.3 如果不存在，创建正式 PG 还缺哪些审批？

需所有者审批：腾讯云实例规格/地域/VPC/安全组/备份策略/费用；未创建、未产生费用。仍需先完成云账号只读查询确认“确实不存在”后才能进入创建审批。

### 2.4 候选 Express+PG+Outbox 能否在本地完整运行？

能：Node 22.23.2 + PG17 `127.0.0.1:55432` + Express `127.0.0.1:5699`（已停止）+ mock COS。API 36/36、ACC03 14/14、ACC02 26/26、迁移演练 9/9 通过；无 Docker、未新购服务器、未连生产。

### 2.5 001～011 是否可以从空库完整初始化？

**不能。** 候选只有 `001,005–011`（无 002–004）；严格空库 `run-migrations.cjs --up` 退出码 1，报 `relation "public.users" does not exist`。需从 legacy base schema 起步才能完成增量迁移，dry-run/up/再次 up 均成功。此缺口是生产准入真实缺口（空库灾备/新环境初始化不成立）。

### 2.6 断库和同步失败是否都能安全处理？

部分已验证：ACC02/ACC03 覆盖缺事务连接/缺 actor 拒绝、零部分提交、并发防重、幂等；API 集成覆盖 Outbox 同事务与提交幂等。未连接真实飞书，未做真实飞书失败注入；不能用本地 mock 结果替代生产真实环境验证。

### 2.7 小程序 38 个接口是否全部有明确适配方案？

有：`WP-D-MINIPROGRAM-API-COMPATIBILITY.md` 逐项列出“34 个原旧路径 + 4 个统一新增端点 = 38 项”，29 个旧路径可直接兼容（经统一 request 映射/响应展开），5 个需请求适配（auth/login、auth/password、photo、upload、相关下载流程），0 个后端补充，0 个暂不支持。

### 2.8 微信身份绑定是否完成技术实现？

代码层完成：`/api/wechat-auth/login` → 未绑定 ticket → `/api/wechat-auth/bind`（真实员工手机号/密码）→ `/api/mobile/v1/me` 服务端档案回写；未绑定/停用/不一致/伪造角色均有拒绝路径；本地 mock 与接口测试通过。真实 AppID/Secret + 真机 `wx.login` 联调**未执行，外部待授权**。

### 2.9 飞书历史数据迁移是否完成可重复演练？

合成数据演练完成：9/9 PASS，覆盖中断 checkpoint、恢复、单条失败台账、重复导入幂等、人工修复后补导、行数/状态/责任人/时间/附件绑定/ID 映射对账；未读真实飞书、未执行生产导入。真实迁移需授权与实际导出后重新对账。

### 2.10 生产上线还剩哪些真正 BLOCKER？

见 `BLOCKERS.md`：B1 生产 PG 定位与只读审计未完成（外部凭据）；B2 严格空库无法初始化（迁移基线缺口，可本地修复但需评审）；B3 生产兼容性未验证（依赖 B1）；B4 旧 H5→飞书写入口仍在生产运行（切换方案已有但未审批）；B5 GitHub Actions 账户账单阻断 + 当前 SHA CI 未触发；B6 真实微信/飞书/COS 联调与真实生产数据迁移未授权；B7 生产主机资源/Node22 与统一架构承载需审批验证（3.6GiB 无 swap、默认 Node20 不满足）。另有 HIGH：基线 2 个 Jest 套件 13 失败待独立 FIX、前端未构建、飞书失败注入未做。

### 2.11 哪些工作不再需要项目所有者参与？

DeepSeek 可自行完成：本地修复 002–004/完整空库基线方案（独立分支）、修复 2 个基线 Jest 套件或提交独立 FIX 报告、补前端 CI 本地依赖验证（若允许安装则需批准，当前未装）、补齐合成数据真实失败注入测试、整理小程序静态构建检查、文档整理。凡是涉及腾讯云 CAM/DB 账号、GitHub 账单、生产飞书/微信授权、生产变更审批的必须所有者参与，DeepSeek 不做。

### 2.12 到达受控生产发布审批还需几个实质性阶段？

至少 4 个实质阶段（不是文档阶段）：
1. **生产 PG 真相与只读审计**（取得 CAM+只读 DB 账号并执行只读 SQL）；
2. **迁移基线补齐与生产兼容性确认**（完整空库初始化 + 真实 Schema 差异/锁表/回滚评审）；
3. **外部联动与切换演练审批**（旧 H5 关闭/切统一 API、真实微信登录、真实飞书迁移/COS 附件、备份恢复演练）；
4. **受控发布审批**（GitHub CI 恢复、生产资源与 Node22 启动方案、监控/备份/回滚、小范围灰度与正式发布审批）。

## 3. 各工作流完成状态

| 工作流 | 状态 | 关键结果 | 主要产物 |
|---|---|---|---|
| WP-A 生产证据核对 | COMPLETED（本轮范围） | 旧 exit=2 根因定位为单引号脚本语法；补采 exit=0；云账号资产仍缺凭据 | `WP-A-PRODUCTION-EVIDENCE-RECONCILIATION.md` |
| WP-B 生产 PG 定位 | PARTIAL / EXTERNAL_BLOCKED | 主机无 PG、env 无 PG 配置；云账号资产 `CLOUD_INVENTORY_BLOCKED` | `WP-B-PRODUCTION-PG-DISCOVERY.md`、`WP-B-READONLY-ACCESS-REQUIREMENTS.md` |
| WP-C 本地隔离预演 | PASS_WITH_GAPS | API 36/36、ACC03 14/14、ACC02 26/26、空库失败 exit1、增量迁移 0 | `WP-C-LOCAL-PREPRODUCTION-REPORT.md`、`WP-C-TEST-RESULTS.md`、`WP-C-LOCAL-DEPLOY-AND-ROLLBACK.md` |
| WP-D 小程序 38 接口 | PASS_WITH_GAPS | 38 行矩阵；复制适配 6 文件；静态 10/10；真实微信外部待授权 | `WP-D-MINIPROGRAM-API-COMPATIBILITY.md`、`WP-D-MINIPROGRAM-ADAPTATION-REPORT.md` |
| WP-E 飞书迁移演练 | PASS（合成） / 生产未执行 | 9/9 PASS，17/17 映射，无重复；未触真实飞书 | 演练报告、CSV、校验报告 |
| WP-F CI 恢复 | EXTERNAL_APPROVAL_REQUIRED | 当前 SHA 0 run（分支过滤）；账单注解阻断；未 dispatch | `WP-F-CI-RECOVERY-PLAN.md` |
| 代码分支 | COMPLETED（已提交/推送） | 分支 `integration/hse-unified-preproduction-02` @ `12b8f0b1...` | 代码仓库 |
| 文档分支/公开仓库 | 本包生成后提交/上传 | 见最终回执/远端核验 | 本目录 + ZIP |

## 4. 受控上线最短路径（按风险而非追求全 PASS）

1. 所有者提供腾讯云 CAM 只读权限与生产 PG 只读账号（如已有实例）或确认无实例并审批创建；
2. 用 `WP-C-READONLY-SQL.sql` 做生产只读 Schema 审计，核对 001/005–011、`hazard_versions`、`biz_attachments`、`legacy_migration_*`、`pg_sync_outbox` 结构/索引/约束/孤儿数据；
3. DeepSeek 在独立分支补完整空库初始化方案（002–004/完整 baseline）并在隔离 PG 验证空库→全量→重复执行；
4. 所有者处理 GitHub 账单并按 WP-F 安全参数触发当前候选 SHA CI；DeepSeek 处理 2 个基线 Jest 失败与前端构建；
5. 生产只读盘点结果确认后，选低峰窗口做备份（PG dump/快照）+ 受控切换旧 H5 写入口（只关写入、保留读取，先切统一 Express API），验证 PG 业务与 Outbox 正常、飞书异步复制失败不影响 PG；
6. 小范围灰度上线（内部员工 + 管理员），监控健康检查、错误率、PG 连接/锁/慢查询，保留一键回滚（旧 H5 恢复写入口、候选版本回退、数据库快照恢复）；
7. 满足验收后再提交正式生产发布审批；任何生产变更本轮均未执行。

## 5. 备份/监控/验收/回滚要求

- 上线前：PG 全量+增量备份、关键表行数/校验和、当前旧 H5 目录与配置只读备份（不含密钥外泄）、COS 附件清单、回滚脚本；审批后才执行。
- 监控：`/api/health`、Express 5xx、PG 连接数/锁等待/慢查询、Outbox 积压/死信、飞书同步失败率、磁盘/内存。
- 验收：小范围员工真实登录、隐患全流程、附件上传下载、历史 token 下载、旧 H5 数据只读查看；以生产真实证据记录，不用本地测试替代。
- 回滚：旧 H5 写入入口可在审批后切回（数据保留）、候选服务回退至上一版本、数据库用上线前备份恢复；回滚需同样审批与演练。
