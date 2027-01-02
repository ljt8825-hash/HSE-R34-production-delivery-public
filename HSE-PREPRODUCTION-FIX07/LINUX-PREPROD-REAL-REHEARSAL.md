# Linux 隔离预发真实演练报告（LINUX-PREPROD-REAL-REHEARSAL）

**结论：本机 Windows 11 + WSL2 导入独立 Ubuntu 22.04.5 发行版 `hse-fix07`，实现真实 `systemd` PID 1、真实 PostgreSQL 14.25 Server、Node.js v22.23.2 + Express 候选 release 的隔离预发环境，并按 B3 要求完成部署、权限、启停/重启、崩溃恢复、健康/就绪检查、PG 连接读写、业务最小闭环、发布失败回滚、整发行版重启持久化、日志审计的真实演练。未使用、未连接、未修改任何腾讯云生产服务器或生产数据库。**

**范围说明**：Nginx 反向代理与 TLS/正式证书生产配置未在本机 WSL2 预发安装（生产域名/TLS/证书归运维/云平台管理），本报告明确标记为 **NOT_RUN / EXTERNAL**，不将静态模板检查写成部署演练通过；FIX06 已提供 Nginx 模板静态校验，FIX07 保持 44/44 模板检查通过。

---

## 1. 执行前只读环境盘点（B1）

| 检查项 | 实测结果 | 说明 |
|---|---|---|
| Windows 版本 | Windows 11 专业版，Build 26300 | `winver`/系统查询，只读 |
| 虚拟化 | Hypervisor 可用 | WSL2 必需能力存在 |
| WSL | 已安装 WSL 2.7.8.0，内核 6.18.33.1 | `wsl --version` |
| 已有 Linux 分发 | **无**（初始 `wsl -l -v` 为空） | 因此新建独立发行版 |
| Docker / Podman / VirtualBox / QEMU | 未安装 | 未要求/未擅自安装这些软件 |
| C 盘可用空间 | 约 15 GB free（用户曾发生 C 盘耗尽） | **不在 C 盘安装大软件、不复制完整源码** |
| F 盘可用空间 | 约 1.3–1.8 GB free（期间持续监控） | 预发 vhdx、rootfs tar、日志、release 源均放 F 盘；未打大量副本 |
| 本机 PostgreSQL | 有本地 PG 17 服务/数据（此前 FIX02–FIX06 使用） | **未触碰、未覆盖**；WSL2 内独立安装 PG 14.25 Server 供预发 |
| Node/npm | Windows 有 Node 22；WSL 初始无 | 在 WSL 内独立安装官方 Node v22.23.2 |
| systemd | WSL 初始 Ubuntu Base 无 init | 在 WSL 内安装 `systemd`/`systemd-sysv`/`dbus` 并配置 `/etc/wsl.conf`，重启后 PID1=systemd |
| 现有隔离环境 | 无容器/VM；本机 WSL2 可用 | 选择 WSL2，不触碰生产 |

**资源结论**：无需新增服务器、未新增云资源；所有演练数据在 F 盘 WSL2 独立发行版与 test DB 中，不污染通用测试库、不覆盖本地 PG 17、不写入 C 盘大量临时文件。

---

## 2. 隔离预发环境搭建（实际执行）

### 2.1 发行版导入
- 下载官方 `ubuntu-base-22.04.5-base-amd64.tar.gz`：29,832,285 bytes，SHA256 `242cd8898b33ea806ef5f13b1076ed7c76f9f989d18384452f7166692438ff1a`（`logs/wsl-environment/wsl-rootfs-download.log`）。
- 导入：
  `wsl.exe --import hse-fix07 F:\hse-preproduction-fix07\wsl\hse-fix07 F:\hse-preproduction-fix07\tmp\ubuntu-base-22.04.5-base-amd64.tar.gz --version 2`
  成功（`logs/wsl-environment/wsl-import.log`）。

### 2.2 systemd / PostgreSQL / Node / 工具
- `apt-get update` 与安装 `systemd systemd-sysv dbus postgresql-14 postgresql-client-14 curl ca-certificates xz-utils` 等（`logs/wsl-environment/wsl-apt-install-systemd-pg.log`、`wsl-install-systemd-sysv.log`）；确认 `/sbin/init -> /lib/systemd/systemd`。
- `/etc/wsl.conf` 写入 `[boot] systemd=true`、`[user] default=root`；`wsl --terminate hse-fix07` 后重进，**PID1=systemd**。
- `systemctl is-system-running` = `degraded`，唯一 failed unit：`kmod-static-nodes.service`（最小 rootfs 的可选静态设备节点服务，缺少 kmod/udev 环境；不影响网络、PG、Node、目标服务；日志 `logs/wsl-environment/wsl-systemd-check.log`、`wsl-systemd-debug.log`、`logs/wsl-rehearsal/01-deployment-state.txt`）。
- 创建运行账号 `ubuntu`（uid/gid 1000，真实非 root，用于 systemd 服务），与生产候选模板 `User=ubuntu` 一致。
- Node v22.23.2 安装到 `/opt/hse-node22`：下载官方 `node-v22.23.2-linux-x64.tar.xz`，从官方 `SHASUMS256.txt` 提取期望值并校验实际 SHA256 = `d60acfe00a2932254bb0ad20e01b0d74397a0875595de719654b214f4b03f307` 一致（`logs/wsl-environment/wsl-node-install.log`）。此前发现 `deploy-production.sh` 原 `sha256sum -c -` 因下载文件名不同会失败，已修复为显式比对。
- 在 `/opt/hse-fix07-prereq` 预装 server 生产依赖 `npm ci --omit=dev`（191 packages，用于隔离预发准备；部署时 release 内由 root 安装并由部署脚本裁剪第三方 markdown 后扫描）。

### 2.3 隔离 PostgreSQL 测试实例
- PostgreSQL 14.25 集群：`listen_addresses='127.0.0.1'`，**port=55440**（独立测试端口），使用独立数据目录/集群，与本地 Windows PG 17 及生产完全隔离。
- 创建独立角色 `hse_app`（随机密码，仅存 WSL `/root/hse-fix07-rehearsal-secrets.env`，权限 0600，**不入证据包**）与独立数据库 `test_hse_fix07_preprod`（owner `hse_app`）。
- 说明：初始 schema 迁移在 F 盘 vhdx 上 `000_baseline_schema.sql` 因 `DataFileImmediateSync` IO 极慢出现长时间等待；为完成隔离 test DB 初始化，临时将测试 PG 集群 `fsync=off / synchronous_commit=off / full_page_writes=off` 执行 000–011 迁移，随后立即恢复 `fsync=on / synchronous_commit=on / full_page_writes=on` 并重启 PG 验证读写正常。该调整仅限隔离 test DB，**不属于生产配置，也不进生产方案**；生产必须保持 fsync/同步提交开启。日志：`logs/wsl-environment/wsl-pg-fsync-off.log`、`wsl-migrations.log`、`wsl-pg-check.log`。

### 2.4 数据库迁移与管理员引导
- 执行 `node server/scripts/run-migrations.cjs --up`：成功（`logs/wsl-environment/wsl-migrations.log`）；`schema_migrations` 共 **9** 条，最大版本 **011**；`public` 表 **206** 张（应用运行后 `pg_tables` 计数 206；`/api/postgres/status` 的 `tableCount` 为 219，含视图等对象）。
- 执行 `node server/scripts/bootstrap-admin.cjs --confirm-db test_hse_fix07_preprod`：`ADMIN_BOOTSTRAPPED`（id=1, username=admin, role=admin, mustChangePassword=true；初始随机密码仅存 WSL root-only secrets 文件，未打印/未入证据；`logs/wsl-environment/wsl-bootstrap-admin.log`）。
- 无生产数据库连接、无生产 schema 改动。

### 2.5 候选 release 源与外部环境文件
- 候选 release 源 `F:\hse-preproduction-fix07\release-src` 同步到 WSL `/opt/hse-fix07-release-src`（root:root，仅运行时文件：`server/` 排除测试/README、Vben 生产 dist 429 文件、`deploy/fix07` 4 个模板/示例；共 **1754 文件**；不携带 `.env`/密钥；日志 `logs/wsl-environment/wsl-env-stage.log`、`wsl-stage-sync.log`、`logs/wsl-rehearsal/release-src-scan*.json/log`）。
- `/etc/hse-production.env`：root:root **0600**（1183 bytes），仅隔离测试随机 JWT/JWT_REFRESH/DB 密码；`DB_PORT=55440`；`NODE_ENV=production`；`HOST=127.0.0.1`；调度器/飞书同步/WPS/微信/COS 默认关闭或空；`ATTACHMENT_STORAGE_DRIVER=local`；真实值仅存在 WSL root-only 文件，**未进入任何证据或公共仓库**。
- 部署控制工具在 `/opt/hse-fix07-deploy-tools/deploy/fix07/`（root:root 0755，与 release 物理分离，运行账号不可修改）。

---

## 3. 真实演练步骤与结果（B3 逐项）

所有原始日志位于 `logs/wsl-rehearsal/`，主链路汇总 `rehearsal-run.log`，重启后汇总 `post-reboot-verification.log`。

### 3.1 安装候选 release
- 命令（WSL root）：
  `HSE_APPLY=YES HSE_RELEASE_SRC=/opt/hse-fix07-release-src HSE_RELEASE_ID=fix07-candidate-wsl-20270102 bash /opt/hse-fix07-deploy-tools/deploy/fix07/deploy-production.sh`
- 结果：
  - **尝试 1 FAIL**：staging `web` 目录复制不完整导致 `HSE_RELEASE_SRC/web/index.html 缺失`，脚本按设计拒绝继续、未切换 current（`deploy-apply-attempt1.log`）。
  - **尝试 2 FAIL**：`npm ci --omit=dev` 后最终敏感文件门禁被 7 个第三方依赖 README 示例误报拦截（`dotenv/README*.md`、`pg-connection-string/README.md`、`pg-pool/README.md`；`deploy-apply-attempt2.log`、`deploy-security-report/postinstall-secrets-scan-attempt1.json`）。
  - **修复**：补齐 release-src web dist；部署脚本在 `npm ci` 后裁剪 `node_modules` 下 `README*.md/CHANGELOG*.md/HISTORY*.md` 第三方说明文档，再执行最终全树安全门禁（不削弱规则）。
  - **尝试 3 PASS**：`DEPLOY_APPLY_EXIT=0`，`readiness=OK`（`deploy-apply-attempt3.log`）。
  - **干净第二版发布 PASS**：`HSE_RELEASE_ID=fix07-candidate-wsl-20270102-b` 全新完整部署 `SECOND_DEPLOY_EXIT=0`，`current` → b、`previous_release` → 首版，健康 200、PG 就绪 `online=true`（`deploy-second-release.log`、`rehearsal-run.log`）。这证明全新 release 部署路径本身可一次成功。
- 部署脚本在真实预发中还修复了 Node 安装校验缺陷（见 2.2/安全报告），并在 `/opt/hse-fix07-release-src` 上通过 `release-tree-security.cjs all`：1754 文件、0 敏感 findings、0 symlink、`passed=true`（`logs/wsl-rehearsal/scan-result/`）。

### 3.2 release 权限验证
- 初始状态（`01-deployment-state.txt`）：
  - `PID1=systemd`；`hse-production.service` active (running)，Main PID 141 (node)，进程用户 `ubuntu:ubuntu`；
  - `/opt/hse-production`、`releases`、`releases/fix07-candidate-wsl-20270102` 均 `root:root` 0755；
  - `current` 为 `root:root` 软链接；
  - release ownership summary：`5993` 文件 root:root 0644；`722` 目录 root:root 0755；`12` 符号链接 root:root（经验证器全部内部合法：`symlinkCount=0` 违例/合法内部软链 12 个）；
  - `/etc/hse-production.env` root:root 0600；
  - `/var/lib/hse-production` root:root 0755，下 `uploads/attachments/logs` 均 `ubuntu:ubuntu` 0750。
- 运行账号只读实测（`rehearsal-run.log` 第 4 节）：
  - `UBUNTU_APPEND_APPJS=DENIED_OK`
  - `UBUNTU_CREATE_RELEASE_FILE=DENIED_OK`
  - `UBUNTU_DELETE_RELEASE_FILE=DENIED_OK`
  - `UBUNTU_READ_APPJS=READ_OK`
  - `SERVICE_EFFECTIVE_USER=ubuntu`
  - `SERVICE_EXEC_START=/opt/hse-node22/current/bin/node /opt/hse-production/current/server/app.js`
- 独立权限套件 `test-release-permissions.sh`：exit 0，`PERMISSION_TEST_PASS`（`permission-test.log`）。

### 3.3 systemd 启动 / 停止 / 重启
- 初始：`systemctl is-active hse-production` = `active`；匿名 `GET http://127.0.0.1:8791/api/health` **HTTP 200**，响应仅 `status/timestamp/uptime/environment/responseTimeMs`，无 `database` 字段。
- 管理员 JWT 探针 `GET /api/postgres/status` HTTP 200：`online=true`，`version=PostgreSQL 14.25 (Ubuntu 14.25-0ubuntu0.22.04.2)`，`database=test_hse_fix07_preprod`，`host=127.0.0.1`，`port=55440`，`user=hse_app`，`tableCount=218`（当时统计）。
- **stop**：`AFTER_STOP_ACTIVE=inactive`，`AFTER_STOP_HEALTH_HTTP=000`（端口不可达）。
- **start**：`AFTER_START_HEALTH=200`，`AFTER_START_MAIN_PID=552`，`AFTER_START_PG_READINESS=online=true`。
- **restart**：`AFTER_RESTART_HEALTH=200`，`AFTER_RESTART_MAIN_PID=602`，`AFTER_RESTART_PG_READINESS=online=true`。
- 日志：`rehearsal-run.log` 第 2 节、`health-initial.json`、`journal-tail-before-rollback.txt`。

### 3.4 健康检查与就绪检查
- 健康：匿名 `/api/health` HTTP 200，最小化响应（不暴露 DB 信息）。
- 就绪：`/api/postgres/status` 需要管理员 JWT，检查 `online=true` 且访问真实 PostgreSQL；脚本 `deploy-production.sh` 的 readiness 探针要求 token，未降级为匿名或假探针。实测健康/就绪在各阶段（初始、新发布、回滚、整机重启）均为 HTTP 200/`online=true`。

### 3.5 静态前端与业务 API 最小闭环（真实登录→库写入→鉴权读取）
- 登录：`POST /api/auth/login`（`admin|admin`）→ **HTTP 200**，返回 token（`LOGIN_TOKEN_PRESENT=yes`）；`GET /api/auth/current-user` → **HTTP 200**，脱敏用户 `{id:1, username:"admin", role:"admin", lastLoginAt:...}`。
- 数据库实际写入验证：
  - `users=1`
  - `login_attempts=1`（登录防爆破/审计记录真实写入）
  - `sys_operation_log=5`（操作审计写入，其中 `action='login'` 1 条）
  - `schema_migrations=9`，`max=011`
  - 专用测试表 `public.hse_rehearsal_marker` 插入 1 行（`INSERT 0 1`），查询 `DB_MARKER_COUNT=1`（标记 `fix07-preprod-20270102 | WSL2 isolated rehearsal marker`）。
- 说明：匿名 `/` `STATIC_INDEX_HTTP=404` 是脚本默认 `Accept: */*` 未触发 SPA HTML fallback；在整发行版重启后用浏览器 `Accept: text/html` 实测 `/` **HTTP 200、3410 bytes、标题 `<title>宁津环卫HSE安全管理系统</title>`**（`post-reboot-verification.log`），Vben 生产 dist 托管正常。

### 3.6 服务异常退出后的恢复
- 对 systemd MainPID 602 执行 `kill -9`：systemd `Restart=always` 拉起新进程 **PID 663**，`NRestarts=1`，健康 200，PG 就绪 `online=true`（`CRASH_RECOVERED=1`）。证明真实崩溃自愈，而非人工重启。

### 3.7 PostgreSQL 连接、读写与 fsync 恢复
- 真实 PG Server 运行且 Express 通过 `pg` 连接（`/api/postgres/status` `online=true`；登录/审计/迁移/标记表读写均走 PG）。
- 演练中临时 fsync-off 的测试集群恢复 `PG_FSYNC_RESTORED=on|on|on`，重启 PG 后 `AFTER_PG_RESTART_APP_PG_READINESS=online=true`，`DB_MARKER_AFTER_PG_RESTART=1`，`DB_TABLE_COUNT=206`。
- 重启后独立核对：`POST_REBOOT_PG_FSYNC=on|on|on`、`POST_REBOOT_DB_TABLE_COUNT=206`、`POST_REBOOT_MIGRATION_LEDGER_MAX=011`。

### 3.8 发布失败回滚与回滚后健康检查
- 发布失败拦截已由尝试 1/2 实际证明（未完成切换）。
- 回滚实测：在第二次发布（b）成功且 `current` 指向 b 后，执行 `HSE_APPLY=YES bash /opt/hse-fix07-deploy-tools/deploy/fix07/rollback-production.sh`：
  - `ROLLBACK_EXIT=0`
  - `AFTER_ROLLBACK_CURRENT=/opt/hse-production/releases/fix07-candidate-wsl-20270102`（回到首版）
  - `AFTER_ROLLBACK_HEALTH=200`
  - `AFTER_ROLLBACK_PG_READINESS=online=true`
  - `DB_MARKER_AFTER_ROLLBACK=1`（回滚不丢数据）
  - `FINAL_MAIN_PID=1135`，服务 active
- 回滚日志：`rollback-to-first.log`、`rehearsal-run.log` 第 7 节。

### 3.9 整发行版重启后持久化（新 WSL 会话）
`wsl --terminate hse-fix07` 后开启全新 WSL 会话（等效系统重启），结果（`post-reboot-verification.log`）：
- `PID1=systemd`，`systemd_state=degraded`（同前，仅最小 rootfs 可选 unit），`service_active=active`；
- `current=/opt/hse-production/releases/fix07-candidate-wsl-20270102`，`previous_release` 同首版；
- 匿名健康 `POST_REBOOT_HEALTH_HTTP=200`，`uptime=16.88s`，`environment=production`；
- `/`（`Accept: text/html`）HTTP 200、3410 bytes，标题 `宁津环卫HSE安全管理系统`；
- `/api/postgres/status` HTTP 200，`online=true`，PG 14.25，`tableCount=219`（含视图等对象；`pg_tables` 实测 206）；
- `fsync=on|on|on`；标记值 `fix07-preprod-20270102|WSL2 isolated rehearsal marker` 仍在；`login_attempts=1`；`migration_ledger_max=011`；`MainPID=87`、`NRestarts=0`；`POST_REBOOT_PERSISTENCE_VERIFIED`。

### 3.10 日志与审计记录检查
- 数据目录 `/var/lib/hse-production/logs`：`drwxr-x--- ubuntu:ubuntu` 0750。
- 文件：`combined-%DATE%.log` 9316 bytes、`-rw-r----- ubuntu:ubuntu` 0640；`error-%DATE%.log` 0 bytes、0640。
- **观察项（P1）**：实际文件名保留了字面 `%DATE%` 模板，未按日期展开；应用仍能写入（9316 bytes），但多日轮转/检索可能不符合预期。需研发核对 Winston 文件传输配置或启动脚本中的日志路径/日期模板；不影响本轮预发服务运行，列入阻断总表 P1 并纳入上线前修复核对项。
- 审计：`journalctl` 40 行快照 `journal-tail-before-rollback.txt`；DB `sys_operation_log` 登录审计 1 条、`login_attempts=1`；无错误日志（error log 0 bytes）。
- 文件/目录写权限仅授予数据运行目录，release 保持 root 只读。

---

## 4. 演练失败与修复记录（全部保留原始日志）

| 阶段 | 现象 | 原因 | 处置 | 原始日志 |
|---|---|---|---|---|
| 首次部署尝试 1 | `web/index.html` 缺失，脚本退出且未切 current | staging 复制脚本漏复制 `web/` 内容 | 补齐 `release-src/web`（Vben 429 文件） | `deploy-apply-attempt1.log` |
| 部署尝试 2 | postinstall 最终安全门禁拦截 7 findings | 第三方 npm README/CHANGELOG 示例私钥/连接串误报 | 部署脚本在 npm ci 后裁剪第三方 markdown 文档后扫描；候选源全树 1754 文件 0 findings | `deploy-apply-attempt2.log`、`deploy-security-report/postinstall-secrets-scan-attempt1.json` |
| 安全测试 WSL 首轮 | 39/40 失败 | 新加 JS `const API_TOKEN=` 测试暴露扫描器未识别 const/let/var 声明前缀 | 修正为含声明前缀检测并回归 40/40 | `security-test-attempt1-fail.log` |
| 候选扫描首轮 | 40/40 测试通过但候选 release 扫描失败（7 findings；早期 2 findings 版本） | 依赖文档误报 + 对 `feishuBitableClient.js` 变量引用误报 + 模板文件 0755 | 收紧运行时代码“字面量 vs 引用/调用”识别、部署后裁剪依赖文档、模板文件权限 0644 | `security-test-attempt2-fail-candidate-fp.log`、`release-src-scan-summary.json` |
| Node 安装 | 原部署脚本 `sha256sum -c` 会因文件名不匹配失败 | 官方 SHASUMS 文件名为 `node-v22.23.2-linux-x64.tar.xz`，下载名 `node.tar.xz` | 改为显式提取期望 SHA256 与实际 `sha256sum` 比对，实测一致 | `logs/wsl-environment/wsl-node-install.log` |
| WSL 迁移慢 | 000 baseline 在 F 盘 vhdx 上长时间卡住 | vhdx 上 PG 同步刷盘性能低 | 仅隔离 test DB 临时关闭 fsync 完成初始化，随后恢复 on 并重启验证 | `logs/wsl-environment/wsl-pg-fsync-off.log`、`wsl-migrations.log` |
| WSL systemd | `degraded`，`kmod-static-nodes.service` failed | 最小 rootfs 缺 udev/kmod 环境 | 非目标服务，确认不影响 PG/Node/systemd 服务；如实记录 | `01-deployment-state.txt` |

以上失败均**保留日志**，没有删除失败测试、跳过测试或伪造 PASS。

---

## 5. 未执行 / 阻断 / 环境边界

| 项 | 状态 | 原因与最小外部资源 |
|---|---|---|
| Nginx 反向代理真实部署与 TLS 握手 | **NOT_RUN / EXTERNAL** | WSL 预发未安装 Nginx 和正式证书；模板已静态校验（44/44），但真实域名 DNS/TLS 证书/生产 Nginx 位置需运维/云平台提供只读配置和变更窗口；不得在未授权下改生产 Nginx |
| 生产主机/生产 PostgreSQL 演练 | **NOT_RUN（禁止）** | 本轮无生产变更授权；腾讯云服务器是正式生产，严禁当作预发；需生产只读审计权限与后续变更审批 |
| 飞书真实同步/微信小程序真机/COS 真实上传 | **NOT_RUN / EXTERNAL** | 无真实测试租户/AppID/测试桶；默认关闭（`FEISHU_SYNC_ENABLED=false`、`ATTACHMENT_STORAGE_DRIVER=local`），不伪造通过 |
| 全量 Jest / Vben 重新构建 | **NOT_RUN（本轮无业务代码改动）** | 本轮仅新增 `deploy/fix07/*`；沿用 FIX06 178 suites/2872 tests 与 Vben 429 文件构建 PASS 证据，未声称本轮重跑 |
| 日志文件名 `%DATE%` 未展开 | 观察项，P1 | 应用可写日志但轮转命名异常，需上线前修复/确认；不影响本轮隔离预发通过 |

---

## 6. 复验方式（保留的本机隔离预发环境）

- 环境：WSL2 发行版 `hse-fix07`，vhdx `F:\hse-preproduction-fix07\wsl\hse-fix07\ext4.vhdx`；无生产数据。
- 复验命令示例：
  - `wsl.exe -d hse-fix07 -- bash -lc 'systemctl is-active hse-production; curl -sS http://127.0.0.1:8791/api/health'`
  - 需要系统重启后：新 WSL 会话等待自动启动（约 15–20 秒）再查健康与 PG 状态。
- 注意：WSL 内 root-only secrets/token 仅存在隔离环境，镜像/日志不含真实值；预发服务为测试随机凭据，不属于生产配置。运行账号只读、systemd 加固、`current` 切换和回滚脚本行为以原始日志为准。

**结论：Linux 隔离预发真实演练（B2/B3）在本机 WSL2 上 PASS；未将任何生产服务器当作预发；Nginx/TLS/生产环境事项如实标记 NOT_RUN/EXTERNAL。**
