# HSE-UNIFIED-PRODUCTION-READINESS-01 统一生产上线准备与阻断项核查报告

- 任务级别：最高优先级
- 报告时间：2026-12-31（UTC+8）
- 固定基线：远端 `main` 实际 HEAD `dfb6b9c0cab8f48ec5af7d29552f503fd0a15e80`（Tree `057f4a001cf6209aed81671f2a63c669b79b2068`，Parent `30317ab189e28d925e8e3d7c71d861f15ddf0b00`）
- 代码候选：分支 `integration/hse-sprint13-fix06-acceptance03-candidate`，HEAD `c0f23a1810c6e1326b097c6a7ffd2e263e110936`，Tree `98041dd049d26f68fed89d508515a4e2f65b984c`，Parent `e8d3a7ba559744014c5bbf177b50835720be1ed4`
- 交付分支：`docs/hse-unified-production-readiness-01`（基于固定基线新建的独立文档 worktree；不修改业务代码、`main`、PR #7/#8/#9 或生产环境）
- 执行边界遵守声明：本轮只读盘点真实腾讯云生产主机；未部署、未重启服务、未改 Nginx/systemd/配置/密钥、未执行生产 DDL/DML、未写入生产数据库或飞书、未关闭旧 H5、未修改 `D:\WeChatProjects\miniprogram-1`、未修改/合并/关闭 PR #7/#8/#9，未执行付费操作。

---

## 一、最终结论（先看这一节）

```
本轮文档核查交付：COMPLETED — WAITING FOR CHATGPT INDEPENDENT ACCEPTANCE
生产上线最终判定：EXTERNAL_APPROVAL_REQUIRED
```

- **当前不是生产 READY，不是 GO-LIVE 批准。**
- 真实生产当前运行的是 **旧 H5 → 飞书直写链路**，不是 HSE Express/PostgreSQL；生产只读盘点已完成，但 **生产 PostgreSQL 只读连接未取得，Schema 兼容性为 `EXTERNAL_BLOCKED`**。
- 最核心的四项阻断：
  1. **B-01** 生产没有运行统一 HSE Express/PostgreSQL/Outbox；
  2. **B-02** 生产 PostgreSQL Schema/迁移兼容性无法验证（缺少只读入口/账号，生产主机也无本机 PG）；
  3. **B-03** 旧 H5/Worker 仍直接写飞书，必须先完成数据导出、PG 回填、停旧写入口的受控切换；
  4. **B-04** D 盘小程序当前无微信 OpenID 绑定，38 个旧 `/api/mobile/*` 端点与候选 `/api/mobile/v1` 存在接口/附件协议缺口，不能直接切换。
- 此外，当前候选 SHA 在 GitHub Actions 上 **没有任何 Run**（`total_count=0`），原因是 workflow 触发分支/无 PR，不是代码测试通过；旧 SHA 的账户计费失败 annotation 有原始证据，不能外推到当前 SHA。

---

## 二、工作流完成状态与证据范围

| 工作流 | 输出文件 | 完成状态 | 真实检查范围 | 主要边界/缺口 |
|---|---|---|---|---|
| WP-A GitHub/CI | `WP-A-CI-AND-CANDIDATE-AUDIT.md` | COMPLETED（审计） | 重新调用 GitHub API 核实 main、候选分支/commit、PR #7/#8/#9、当前 SHA Actions Run、旧 SHA Run annotation、基线 workflow 触发配置 | 当前 SHA 无 Run；未修改 PR/workflow/账户 |
| WP-B 生产服务器只读盘点 | `WP-B-PRODUCTION-SERVER-INVENTORY.md` | COMPLETED | SSH 登录真实生产主机 `VM-0-17-ubuntu` 只读检查 OS/资源/Node/npm/git/python、systemd、进程、端口、/opt 目录、运行源码、Nginx、健康检查、日志、配置键名（无敏感值） | `h5-mobile.env` 因 `root:www-data 0640` 无法由 `ubuntu` 读取；未提权；原脚本 03/04 尾部语法错误已由 05/06 补齐 |
| WP-C 生产 PG 审计 | `WP-C-PRODUCTION-PG-SCHEMA-AUDIT.md` | COMPLETED（文档+S SQL）；生产执行 **EXTERNAL_BLOCKED** | 确认生产主机无 psql/postgres/pg_dump、无 5432、无 Express、旧 Worker 无 PG/Outbox 痕迹；读取候选 011 迁移源码；编写严格只读 SQL 清单 | **未连接生产 PG，未读取任何生产 Schema/数据；不得把本地隔离 PG17 当生产结论** |
| WP-C 迁移与回滚方案 | `WP-C-MIGRATION-AND-ROLLBACK-PLAN.md`、`WP-C-READONLY-SQL.sql` | COMPLETED（方案，待审批） | 011 幂等/孤儿/重复版本重编号分析、执行前置 Gate、维护窗口、备份恢复、回滚边界 | 未执行任何生产 DDL/DML/迁移；权限/入口/备份授权未提供 |
| WP-D 旧 H5 收口方案 | `WP-D-LEGACY-H5-CUTOVER-PLAN.md` | COMPLETED（调查+方案） | 清点 `/opt/h5-mobile` 运行源码、旧 Worker 路由/写调用、健康检查、Nginx、访问日志、`/wps/records/create`、认证代码线索 | 未导出飞书实际数据；未逐路由渗透测试；未关闭旧写入口 |
| WP-E 小程序盘点 | `WP-E-MINIPROGRAM-REUSE-ASSESSMENT.md` | COMPLETED | 只读盘点 `D:\WeChatProjects\miniprogram-1`：157 文件、30 页面、52 TS、38 端点模板、认证/请求封装/存储目标/密钥扫描、与候选 v1 路由差异 | 未修改原目录；未运行真机；微信 AppID/Secret 配置未动；绑定流程待适配 |
| WP-F 统一方案 | 本报告、`BLOCKERS.md`、清单文件 | COMPLETED | 汇总 A-E，形成上线顺序、最短任务链、阻断分级、回滚与授权清单 | 需项目所有者授权后进入下一阶段 |

---

## 三、已验证事实（本轮直接证据）

### 3.1 GitHub 与 CI

- `main` HEAD = `dfb6b9c0cab8f48ec5af7d29552f503fd0a15e80`；候选 HEAD = `c0f23a1810c6e1326b097c6a7ffd2e263e110936`（Tree `98041...`，Parent `e8d3a7ba...`）。
- PR #7/#8/#9：均 `open`、`draft`、`merged_at=null`，base 均为 `main`；head 分别为 `a14382ea...`、`7cc9e537...`、`e8d3a7ba...`。本轮未修改。
- 对当前候选 SHA 的 Actions Runs 查询：`{"runs":[],"total_count":0}`。
- 基线 workflow 触发配置：`ci-cd.yml` push 仅 `main/master/develop/release/**` + paths，PR 仅 `main/master/develop`，另有 `workflow_dispatch`；`ci-quality-gate.yml`/`ci.yml` 仅 `main/develop` push、`main` PR；`deploy.yml`/`docker-build.yml` 更窄。候选分支不在 push 列表且没有指向它的 PR，因此无 Run。
- 旧 SHA `e8d3a7ba` 的 Run `52785945366/52785945336/52785945353` 失败 annotation 原文为账户计费/额度错误（“recent account payments have failed or your spending limit needs to be increased”）；这只是旧 SHA 的 GitHub 账户层事实，不能当作当前 SHA 的测试结论，也不能当作当前 SHA 已经通过。
- 候选相对 `main` 的 Compare：172 个提交、546 个文件变化、+186,848 / -3,997；Compare URL：
  `https://github.com/ljt8825-hash/HSE/compare/dfb6b9c0cab8f48ec5af7d29552f503fd0a15e80...c0f23a1810c6e1326b097c6a7ffd2e263e110936`

### 3.2 真实生产服务器（只读）

- 主机 `VM-0-17-ubuntu`；Ubuntu 22.04.5 LTS、`5.15.0-181-generic`、x86_64、2 vCPU、3.6 GiB RAM、无 swap、根盘 59G 可用 50G。
- 默认 Node `v20.20.2`、npm `10.8.2`、git `2.34.1`、Python `3.10.12`、nginx `1.18.0`；`/opt/hse-node22/bin/node` 为 `v22.23.2` 但未使用；无 pm2。
- `h5-mobile.service` active：`www-data` 运行 `/usr/bin/node /opt/h5-mobile/node/server.mjs`，127.0.0.1:8787，EnvironmentFile `/etc/h5-mobile/h5-mobile.env`，启动于 2026-12-23 08:59:36 CST（MainPID 995838）。
- `hse-readonly-api.service` active：`ubuntu` 运行 `/opt/hse-readonly-api/server.js`，仅 127.0.0.1:8790 只读代码 API；`nginx.service` active。
- 监听端口只有 22/53/80/443/8787/8790（及 IPv6 对应），**无 5432**；无 PostgreSQL 进程、无 psql/pg_dump。
- Nginx 站点 `njbkxxhpt.cn`/`www.njbkxxhpt.cn`，80→443，443 反代 `http://127.0.0.1:8787`；日志 `/var/log/nginx/h5-mobile.access.log`、`h5-mobile.error.log` 有持续写入。
- 健康检查 `http://127.0.0.1:8787/__health` 返回 `{"ok":true,"service":"h5-mobile","backend":"feishu",...}`。
- `/opt/h5-mobile/node/server.mjs` SHA256 `cb4d86751e8efa6d9a06e4492701dc68759d93eed6e2eee5fa8eb1c814ce6500`，导入 `../worker/deploy.js`；旧 Worker `deploy.js`/`index.js` 大量飞书多维表格写调用（`createRecords`/`updateRecord`/`batchDelete`/`uploadMedia`/`ensureField` 等）；`postgres`/`DATABASE_URL`/`DB_HOST`/`outbox`/`pg_sync_outbox`/`/api/mobile/v1` 关键词均为 0。
- `/opt/hse-readonly` 只读镜像 HEAD `33c820a2...`（2026-12-05），非生产运行代码；`/opt/hse-candidate/releases/{fix05-39dd958,fix05-551718f,fix06-fd516a5}` 是未运行暂存目录，迁移只到 010，无 011。
- `/etc/h5-mobile/h5-mobile.env` 权限 `root:www-data 0640`，`ubuntu` 不可读；未提权、未输出内容。仅从 `wrangler.toml` 提取键名（不输出值），含 `STORAGE_BACKEND`、`FS_*`、`ALLOW_WPS_WRITE`、`WPS_*` 等，无 `DB_*`/`DATABASE_URL` 键名。

### 3.3 小程序

- `D:\WeChatProjects\miniprogram-1`：157 文件、1,329,792 bytes；`.ts` 52、`.json` 38、`.less` 33、`.wxml` 32；30 页面；原生 TS+Less 小程序。
- `API_BASE=https://njbkxxhpt.cn`（当前指向旧 H5/Worker）；请求封装统一 Bearer token，401 回登录；38 个 `/api/mobile/*` 端点模板；`pages/login` 为手机号+密码；无 `wx.login` / OpenID / unionid / 手机号授权快捷登录真实实现。
- 关键词扫描未发现硬编码 `app_secret`/`tenant_access_token`/`secret`/云厂商密钥/测试密码；客户端 role 仅用于 UI 显示，不能当后端安全边界。
- 候选工作树 `c0f23a18` 的 `server/app.js` 已挂载 `/api/mobile/auth`、`/api/wechat-auth`、`/api/mobile/v1`、`/api/admin/outbox`；`routes/mobileV1*.js` 已有大部分隐患/巡查/任务/培训接口；`middleware/mobileAuth.js` 强制 active `wechat_user_bindings`（未绑定 401、绑定员工不一致 409、token 早于绑定时间 401）。D 盘小程序没有对该绑定流程的接入，且上传/下载/`org/towns`/`org/teams`/`geo/regeo` 存在路径或能力差距。

---

## 四、对任务书关键问题的直接回答

### 4.1 当前候选距离生产上线还有哪些实质阻断？

见 `BLOCKERS.md`。实质阻断为 B-01（生产仍是旧 H5/飞书）、B-02（生产 PG 无法只读验证）、B-03（旧写入口未收口）、B-04（小程序不能直接接统一 API）；加上 HIGH：当前 SHA CI 无 Run、Node20→22、资源/容量未压测、备份监控门禁、配置密钥盘点不完整、缺少受控灰度证据。

### 4.2 哪些已具备证据，可以直接判定通过？

以下**只按已核实事实**判定：

| 项 | 判定 | 依据 |
|---|---|---|
| GitHub 固定基线/候选/PR 真实状态 | 已验证 | WP-A 重新 API 查询日志 |
| 真实生产主机只读盘点范围 | 已完成 | WP-B SSH 原始日志 |
| 生产当前运行旧 H5→飞书直写，未运行 Express/PG | 已验证 | 进程、端口、健康检查 `backend=feishu`、源码路由与关键词 |
| 旧 H5 Worker 无 PG/Outbox 代码痕迹 | 已验证 | 关键词计数日志 |
| 候选 011 迁移源码具备结构/孤儿/重复检查与幂等设计 | 源码层已验证 | 候选工作树 011 迁移文件 |
| D 盘小程序现状/端点/无硬编码密钥/无 OpenID 绑定 | 已验证 | WP-E 只读日志 |
| 本轮未修改生产/业务代码/PR/小程序 | 已验证 | 交付范围与命令记录 |

**注意**：前序任务报告中的隔离 PostgreSQL 测试（如 ACCEPTANCE-03 的专项/回归/Jest 结果）属于**执行方历史证据**，本轮 README 不把它们当作生产兼容性验证，也不替代当前 SHA 的 GitHub Actions Run。

### 4.3 哪些只是文档问题，不应继续阻断上线？

- 报告格式/目录命名、中文排版、历史证据文档编号整理、非关键 LOG 文档补全、旧报告归档；
- 性能优化建议、监控面板美化、非关键日志清理、旧备份目录整理（可 POST_RELEASE）；
- 不应为了追求形式上的全部 PASS 无限新增 FIX/复核轮次；但任何涉及真实数据一致性、身份权限、备份恢复、生产 Schema 的项不能降格为文档问题。

### 4.4 哪些必须在上线前完成？

1. 项目所有者提供生产 PostgreSQL 只读入口并执行 `WP-C-READONLY-SQL.sql`（B-02）；
2. 根据只读结果完成差异/孤儿/重复版本评估、维护窗口、备份恢复演练与 011 迁移审批（B-02/B-08/B-11）；
3. 旧 H5/飞书写入口的受控停写与历史数据快照/回填方案（B-03）；
4. 小程序身份绑定与接口适配（B-04）；
5. 生产部署方案、Node22 启动单元、资源容量评估/增强、备份监控、受控灰度与回滚验收（B-01/B-06/B-07/B-08/B-10）；
6. 当前候选 SHA 的 CI 证据（B-05）——至少要有真实触发的 Run 结果；若账户仍计费阻断则如实记录 `CI_BLOCKED`，不能伪造 PASS。

### 4.5 哪些可以在上线后迭代？

- 公网扫描噪声治理/告警白名单、日志轮转与访问日志归档；
- 性能参数调优、容量扩容后续优化、监控看板增强；
- 非阻断的 Vben UI/体验优化、旧目录归档清理、报表字段优化；
- 视数据质量审计结果的历史数据清洗（若涉及正式数据完整性则必须上线前处理）。

### 4.6 哪些外部条件必须项目所有者授权？

- 生产 PostgreSQL 只读账号/地址/网络白名单，以及后续迁移/备份账号和窗口；
- 腾讯云生产主机上的部署、systemd/Nginx 配置变更、服务重启、备份/恢复执行；
- 旧 H5 写入口关闭/切换、域名/Cloudflare/Worker 路由变更；
- 飞书/WPS 数据只读导出及迁移授权；
- 微信小程序 AppID/Secret、服务器域名、OpenID 绑定配置和正式发布；
- GitHub Actions 触发权限、GitHub 账户 Billing & plans，以及是否创建新草稿 PR；
- 资源扩容/外部托管 PostgreSQL 的预算与停机窗口；
- 任何凭据/密钥轮换与生产环境变量配置。

### 4.7 哪些工作 DeepSeek 可以自行完成，不需要用户介入？

- 获得只读连接后执行 `WP-C-READONLY-SQL.sql` 并整理差异/孤儿/重复版本报告（需用户先给只读入口一次授权）；
- 准备迁移/备份/回滚/部署脚本、单元文件草案、健康检查与 Outbox 监控方案（不部署）；
- 在独立分支/隔离环境补齐小程序对 `/api/mobile/v1`、`/api/wechat-auth`、COS 附件的适配与测试；
- 在独立分支补 CI 触发方案与测试证据（需 owner 授权触发/授予 Actions 权限）；
- 维护阻断项台账、证据清单、SHA256 校验与交付包（本轮已完成）。

### 4.8 是否可以先进行小范围、可回滚的受控上线？

**当前不能直接对现有生产用户做切流。** 可以在获得授权并满足前置后，按以下最小范围路径进行：

1. 先在生产/预发隔离环境（独立端口、独立数据库/隔离 schema）部署 Express+Worker，仅开放内部健康检查/只读接口，不切 `/`、不切旧 `/api/mobile/*`；
2. 完成 WP-C 只读审计、备份、迁移演练及旧 H5 停写窗口演练；
3. 仅对内部测试账号/单个乡镇或测试项目开启 `/api/mobile/v1` 灰度，核对 PG 版本/审计/Outbox 与飞书副本；
4. 验证失败即在 Nginx/路由层切回旧服务，且切换前冻结写入完成数据对账；
5. 全量切换需项目所有者审批，且必须先关闭旧写入口。

### 4.9 正式上线前需要的备份、监控、验收与回滚措施

- **备份**：迁移前生产 PG 全量可验证备份（记录 SHA256/时间/位置），备份在隔离环境恢复验证；飞书/WPS 数据快照；旧 H5 代码与 Nginx/systemd 配置备份及 SHA256。
- **监控**：Express `/health` 与错误率/延迟、PostgreSQL 连接/慢查询/锁等待/磁盘/WAL、Outbox 积压/失败重试/死信、飞书同步失败告警、Node 内存（3.6 GiB 无 swap 重点监控）、Nginx 5xx。
- **验收**：当前 SHA Actions Run 证据；生产只读 SQL 输出；备份恢复演练；迁移后重复=0/孤儿=0/索引有效；业务读写/附件/版本/审计/Outbox 同事务验证；小程序内部权限负向测试（跨乡镇/跨部门/离职/未绑定）。
- **回滚**：旧 H5 服务/Nginx 配置保留可切回；PG 迁移 011 事务失败自动回滚；已执行后的 down 脚本仅撤索引/外键不清审计；重大数据故障按备份恢复（需业务确认 RPO/RTO）；切换期间 PG 新增数据必须先快照对账，不能直接重启旧写入口形成双写。

### 4.10 从当前状态到生产审批的最短任务链（按依赖排序）

| 顺序 | 任务 | 责任方 | 预计/前置 | 成功判据 |
|---|---|---|---|---|
| 1 | 项目所有者确认 GitHub Billing 状态；授权对 `c0f23a18` 执行 `ci-cd.yml workflow_dispatch`（`deploy_enabled=false`）或新建独立草稿 PR | 项目所有者 + DeepSeek 可代办触发（获授权后） | 需 Actions 写权限；不碰 PR #7/#8/#9 | 新 Run `head_sha=c0f23a18` 有原始结论；若计费仍阻断记录 `CI_BLOCKED` |
| 2 | 项目所有者提供生产 PG 只读入口/账号（或确认生产 PG 实际部署位置与方案） | 项目所有者/DBA | 最小只读权限/网络白名单 | 获得连接并执行只读 SQL，原始 `.out`+退出码归档 |
| 3 | 执行 `WP-C-READONLY-SQL.sql`，完成生产 Schema/孤儿/重复/权限差异报告 | DeepSeek（执行分析）+ DBA 复核 | 步骤 2 | `05-08/11-15/17` 结果明确；列出所有 CONFLICT / MISSING |
| 4 | 基于只读结果定稿迁移/备份/回滚方案，完成隔离恢复演练；项目所有者批准维护窗口 | DBA + DeepSeek + 项目所有者 | 步骤 3 | Gate G0-G6 通过；备份可恢复；迁移脚本/回滚人签字 |
| 5 | 解决生产 Node22 启动、资源配置与部署方案；准备备份/监控/健康检查/Outbox 监控 | 运维 + DeepSeek + 项目所有者 | 容量评估；变更审批 | 隔离/预发按生产规格演练通过；内存/连接/磁盘有阈值 |
| 6 | 旧 H5 飞书/WPS 数据快照、回填 PG 的受控脚本与对账（隔离环境演练） | DeepSeek + 项目所有者授权数据导出 | 步骤 3/4；飞书只读权限 | 数量/字段/附件对账一致；回填幂等；无正式写飞书 |
| 7 | 小程序独立分支适配 `/api/mobile/v1`、`/api/wechat-auth`、COS 附件与内部权限负向测试 | DeepSeek + 项目所有者配置授权 | 候选接口验证；AppID 配置 | 逐端点契约通过；未绑定/跨部门/离职拒绝；真机内部测试 |
| 8 | 生产受控部署（独立端口/只读）→ 备份/迁移 → 灰度 → 停旧写入口 → 切流 → 验收 | 项目所有者批准，运维执行，DeepSeek 支持 | 步骤 1-7 | 旧写入口无成功写入；PG 唯一写入；Outbox 同步可追踪；回滚演练通过 |
| 9 | 最终独立验收与发布审批 | ChatGPT 独立验收 + 项目所有者 | 步骤 8 | 允许的发布结论；不由执行方自行宣布 READY |

---

## 五、当前生产状态摘要（逐项）

| 状态项 | 当前值 |
|---|---|
| `PRODUCTION_SCHEMA_COMPATIBILITY` | `EXTERNAL_BLOCKED`（无生产只读连接；生产主机无本机 PG） |
| `PRODUCTION_MIGRATION` | `NOT_EXECUTED / BLOCKED` |
| `PRODUCTION_DEPLOYMENT` | `NOT_PERFORMED`（本轮只读；生产仍运行旧 H5/飞书） |
| `GITHUB_ACTIONS_CI` | `NOT_TRIGGERED / CI_BLOCKED_BY_WORKFLOW_FILTER`（当前 SHA `total_count=0`；旧 SHA 有 billing annotation） |
| `LEGACY_H5_DIRECT_FEISHU` | `CONFIRMED_ACTIVE` |
| `HSE_EXPRESS_RUNNING_IN_PRODUCTION` | `NO` |
| `MINIPROGRAM_DIRECT_SWITCH_READY` | `NO` |
| `FINAL_STATUS` | `EXTERNAL_APPROVAL_REQUIRED`（文档核查完成，等待 ChatGPT 独立验收；非生产 READY） |

---

## 六、交付物清单与校验

本目录包含：

- 报告：`WP-A-CI-AND-CANDIDATE-AUDIT.md`、`WP-B-PRODUCTION-SERVER-INVENTORY.md`、`WP-C-PRODUCTION-PG-SCHEMA-AUDIT.md`、`WP-C-MIGRATION-AND-ROLLBACK-PLAN.md`、`WP-D-LEGACY-H5-CUTOVER-PLAN.md`、`WP-E-MINIPROGRAM-REUSE-ASSESSMENT.md`、`HSE-UNIFIED-PRODUCTION-READINESS-REPORT.md`、`BLOCKERS.md`
- SQL：`WP-C-READONLY-SQL.sql`
- 原始只读日志（公开包中 IP 已替换为 `<IP>`）：`evidence/`
- 只读采集脚本：`tools/`
- 校验清单：`SHA256SUMS`、`FILE_SIZES`；原始打包与远端回读记录见交付包根目录 `HSE-UNIFIED-PRODUCTION-READINESS-01.zip`、`REMOTE_VERIFY.json`

---

## 七、最终状态声明

```
COMPLETED — WAITING FOR CHATGPT INDEPENDENT ACCEPTANCE
（文档与只读核查交付；生产上线实际判定：EXTERNAL_APPROVAL_REQUIRED）
```

本报告未宣布且不得宣布：`PRODUCTION_READY`、`PRODUCTION_RELEASE_READY`、`GO-LIVE_APPROVED`。所有生产变更、数据库迁移、旧 H5 关闭/切换、小程序适配发布、CI 触发/账户付费均需项目所有者明确授权。
