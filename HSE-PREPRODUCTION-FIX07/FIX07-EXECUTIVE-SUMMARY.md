# HSE-PREPRODUCTION-FIX07 独立交付报告（FIX07-EXECUTIVE-SUMMARY）

**最终交付状态：`COMPLETED — WAITING FOR CHATGPT INDEPENDENT ACCEPTANCE`**

本轮由开发与测试执行方在**不触碰任何生产环境**的前提下完成：FIX07 发布树安全加固（A）、本机 WSL2 隔离 Linux 预发真实演练（B）、生产上线阻断一次性收敛（C）、首批上线范围与最短发布路径（D）。执行方不自行宣布生产 READY、不合并 main、不部署生产。

---

## 1. 最终状态表

| 项目 | 最终状态 | 说明 |
|---|---|---|
| 基线核验 | PASS | 远端 `FIX06 Commit 98bf0d918af2926e4e4d24ffb885eb864eed3e16`、Tree `7417d2a663261bc7fea2b0f40061020906020029`、Parent `4126a64559843a6f31e451c6a63deb34a6e5a2b2` 核验一致；FIX07 代码/文档分支与公开证据目录开工前均不存在（404） |
| 发布目录安全闭环（符号链接逃逸 + 敏感文件拦截） | PASS | 新增 `deploy/fix07/release-tree-security.cjs`，接入部署前后与回滚前门禁；真实 root + 非 root `ubuntu` 攻击测试 **40/40 PASS**（exit 0），模板静态校验 **44/44 PASS** |
| 运行账号代码只读验证 | PASS | 真实 WSL2 预发中 `hse-production.service` 以 `ubuntu` 运行；`ubuntu` 追加 `app.js`、在 release 创建文件、删除 `web/index.html` 均 DENIED；只读 `app.js` OK；release 全树 `root:root` |
| 本机 Linux 隔离预发真实演练（B） | PASS（WSL2 隔离发行版） | PID1 = `systemd`；PostgreSQL 14.25 Server 运行；Node v22.23.2；Express 候选 release 真实部署；systemd start/stop/restart、kill -9 自动恢复、PG 读写/重启、真实登录 API、失败回滚、重启后持久化均实测通过 |
| 生产上线阻断一次性收敛（C） | PASS（产出《生产上线阻断总表》） | 逐项分类为 CODE_FIXABLE / LOCAL_TESTABLE / OWNER_AUTH_REQUIRED / ADMIN_PERMISSION_REQUIRED / EXTERNAL_SERVICE_REQUIRED / POST_LAUNCH；未把方案写成 PASS，未连接生产 |
| 首批上线范围和最短发布路径（D） | PASS（产出可执行方案） | 逐模块三类判定、依赖路径、并行标记、不编造上线日期 |
| 双数据底座架构核验 | PASS_WITH_GAPS | 代码主干成立；FIX07 重跑飞书直写审计 exit 0（34 findings）；旧 Cloudflare Worker 仍为 legacy direct writer；生产实际未核验 |
| 证据包完整性 | PASS | 原始 ZIP、解压目录、SHA256SUMS、FILE_SIZES、REMOTE_VERIFY、失败日志、原始测试日志、机器可读 JSON 全部齐备 |
| 远端逐文件核验 | PASS | 见 `REMOTE_VERIFY.json` 与 `REMOTE_VERIFY.md`（上传后逐文件回读大小与 SHA256） |

### 状态字段

- `CODE_STATUS`: **PASS**（代码候选分支已上传并回读一致；仅新增 `deploy/fix07/*` 12 个文件）
- `LOCAL_TEST_STATUS`: **PASS**（安全攻击 40/40、权限套件 PASS、模板校验 44/44、候选 release 扫描 1754 文件 0 findings；本轮无业务 server 代码改动，全量 Jest 沿用 FIX06 178 suites/2872 tests PASS 基线，本轮未重复执行）
- `PREPROD_DEPLOYMENT_STATUS`: **PASS_ISOLATED_WSL2**（真实 systemd + PostgreSQL Server + Node22 + Express 候选 release 全链路演练通过；生产主机未触碰）
- `PRODUCTION_READINESS`: **NOT_READY**
- `EXTERNAL_APPROVAL_REQUIRED`: **YES**
- `GO_LIVE_DECISION`: **NO_GO（等待外部授权、生产只读审计与独立验收）**

---

## 2. 固定基线与候选版本

### 2.1 基线核验（开工前只读）

| 对象 | 核验结果 |
|---|---|
| 仓库 | `ljt8825-hash/HSE` |
| FIX06 Commit | `98bf0d918af2926e4e4d24ffb885eb864eed3e16`（远端只读 API 回读） |
| FIX06 Tree | `7417d2a663261bc7fea2b0f40061020906020029` |
| FIX06 Parent | `4126a64559843a6f31e451c6a63deb34a6e5a2b2` |
| FIX06 分支 | `integration/hse-preproduction-fix06-release-hardening` 指向该 Commit |
| 新代码分支（开工前） | `integration/hse-preproduction-fix07-release-tree-security` 不存在（HTTP 404） |
| 新文档分支（开工前） | `docs/hse-preproduction-fix07-release-readiness` 不存在（HTTP 404） |
| 公开证据仓库 | `ljt8825-hash/HSE-R34-production-delivery-public` main 起点 `18ccf448b8a61f806249f3b9fd7a6f4afd6f7c07` |
| `HSE-PREPRODUCTION-FIX07/` | 开工前不存在（HTTP 404），未覆盖 FIX05/FIX06 任何成果 |

### 2.2 FIX07 候选版本

| 项 | 值 |
|---|---|
| 代码分支（远端） | `integration/hse-preproduction-fix07-release-tree-security` |
| 远端 Commit SHA | `bdc974286d7094c6077af02dc6d0d12b7ffb590a` |
| 远端 Tree SHA | `0a1b67b3562bde70b63887b54c431bd8157ff362` |
| 远端 Parent SHA | `98bf0d918af2926e4e4d24ffb885eb864eed3e16` |
| 本地隔离提交（worktree） | `85a41a91c3454b8508c467426659db24e466d131`，Tree 同上，Parent 为本地同树 FIX06 重建提交 `96f939f4e598bf52a2ceb89a0d7a7889a1358d1c`（Tree 同为 `7417d2a...`） |
| 文档分支（远端） | `docs/hse-preproduction-fix07-release-readiness`（提交哈希见根目录 `DOCS_BRANCH_VERIFY.json`） |
| 修改文件 | 仅新增 `deploy/fix07/*` 12 个文件（1540 行），未修改 `deploy/fix06/*`、`server/`、Vben、小程序、数据库或生产配置 |
| 上传方式 | GitHub Git Data API（blob → tree(base_tree=7417d2a…) → commit(parent=98bf0d…) → create ref），回读 remote commit/tree/parent 全部一致；证据 `evidence/code-branch-remote-fix07.json` |

修改文件清单、原因、风险见 `FIX07-CHANGED-FILES.txt`；完整 diff 见 `FIX07-SOURCE-CHANGES.patch` 与 `FIX07-SOURCE-CHANGES-STAT.txt`。

---

## 3. 本轮实际完成（按任务 A/B/C/D）

### 3.1 任务 A：发布目录安全闭环（P0，全部实际修复并测试）

实现在 `deploy/fix07/`（FIX06 原目录保持不变）：

1. **`release-tree-security.cjs`（新增，只读验证器）**
   - `symlinks --root <dir>`：递归枚举全部符号链接；逐组件从 release 根解析，遇 symlink 拼接剩余路径组件并重入，最终与 `fs.realpathSync` 比对；任何一跳跳出 release 根一律拒绝（不以目标权限替代越界判定）；拒绝断链、循环、非 root 持有链接/路径组件、组或其他用户可写组件、非普通文件/目录目标。
   - `secrets --root <dir>`：文件名 + 权限 + 内容三重扫描，POSIX 下拒绝组/其他可写、setuid/setgid、白名单模板可执行；内容覆盖 PEM/OpenSSH 私钥块、AWS Access Key、腾讯云 AKID、GitHub/Slack/OpenAI/Google key、字面量 Bearer Token、含口令 DB URL、敏感键非占位符字面量赋值（含 JS `const/let/var` 声明前缀）；仅精确白名单 `.env.example/.env.sample/.env.template/env.production.example`，白名单文件仍做权限与内容扫描；输出 `hse.fix07.release-sensitive-scan.v1` 报告。
   - `all --root <dir> --json-dir <dir>`：组合输出。
2. **`lib/release-permissions.sh`**：新增 `verify_release_symlinks_safe`、`verify_release_sensitive_files`、`verify_release_tree_security`，失败 fail-closed。
3. **`deploy-production.sh`**：复制前对 `$RELEASE_SRC` 做敏感文件/软链接预检；安装/权限收敛后对最终 `$TARGET` 做全树安全门禁；失败拒绝继续。真实预发演练中发现并修复两个实际缺陷：
   - Node 安装包校验原用 `sha256sum -c` 匹配官方文件名，但下载文件名为 `node.tar.xz` 会必然失败；改为显式提取官方期望 SHA256 并与实际值比对（本次实测 `d60acfe00a2932254bb0ad20e01b0d74397a0875595de719654b214f4b03f307` 一致）。
   - `npm ci --omit=dev` 第三方依赖 README 中示例私钥/连接串触发敏感扫描误报（均为依赖文档而非代码）；安装后裁剪 `node_modules` 下 `README*.md/CHANGELOG*.md/HISTORY*.md` 再进入最终门禁，不放宽扫描规则、不改依赖代码。
4. **`rollback-production.sh`**：新增回滚前对 `previous_release` 的软链接与敏感文件门禁，异常拒绝回滚。
5. **`validate-deploy-templates.cjs`**：在 FIX06 基础上增加 5 项 FIX07 检查（源预检、目标后检、回滚扫描、安全函数、验证器存在与外部链接拒绝），总 **44/44 PASS**。
6. **`test-release-security.sh`（新增）**：真实 root + 真实非 root `ubuntu` 攻击测试 **40 项**（A1 合法内部/多级内部链接、指向 `/tmp`、运行用户可写目录、`/var/lib/hse-production`、release 外部可写文件、多级外部链接、断链、循环、内部目标 world-writable、路径组件 group-writable、非 root 持有链接、非 root 经内部链接写/删/新建失败且可读；A2 干净模板通过、`.env`/`.env.production`/`.env.example.local`/`id_rsa`/`server.key`/`credentials.json`/`.htpasswd`、伪造 RSA/OpenSSH 私钥、白名单模板真实口令、JWT/API Token/DB URL/AWS/腾讯云/Bearer/GitHub/通用 key、JS 字面量口令、0666、setuid、模板可执行、占位符不误报、运行时代码引用不误报）。
7. **A3 前端公开变量风险说明**：调查确认 `VITE_APP_STORE_SECURE_KEY=hse-web-naive-local-state-key` 位于 `安全看板vben/apps/web-naive/.env:5`，被 `packages/stores/src/setup.ts:46-51` 作为 `SecureLS` 客户端持久化混淆密钥（`packages/stores/src/modules/access.ts:102-105` persist 含 `accessToken` 等）。`VITE_` 前缀变量会进入前端 bundle，**不是秘密、不是服务端安全边界**；当前仅用于浏览器本地存储混淆，不能保护真实敏感数据。真实授权必须由服务端 JWT/角色/数据权限与密钥管理保证；未重写登录/JWT 体系。详见 `RELEASE-TREE-SECURITY-VERIFICATION.md`。

**验证结果**：最终 WSL2 真实 root + 非 root `ubuntu` 运行 `test-release-security.sh`：`FIX07_SECURITY_TEST_SUMMARY pass=40 fail=0`、`FIX07_SECURITY_TEST_PASS`、exit 0；`validate-deploy-templates.cjs`：`passed=true,total=44,failed=0`、exit 0；对实际候选 release 源（server + Vben dist + deploy 模板，**1754 文件**）扫描：`passed=true, findingCount=0, symlinkCount=0`。失败与修正过程日志完整保留。

### 3.2 任务 B：本机 Linux 隔离预发真实演练（P0，实际执行）

**没有使用腾讯云正式服务器，也没有连接任何生产环境。** 采用用户本机 Windows 11 上 WSL2 导入的独立 Ubuntu 22.04.5 发行版 `hse-fix07`（位于 F 盘 `F:\hse-preproduction-fix07\wsl\hse-fix07`），完全隔离。

实际完成：
- 只读盘点：Windows 11 专业版，Hypervisor 可用，WSL 已安装（WSL 2.7.8，内核 6.18.33.1），原无任何 Linux 分发；无 Docker/Podman/QEMU/VirtualBox；C 盘余量紧张，故未在 C 盘安装大软件。
- 下载 Ubuntu Base 22.04.5（29,832,285 bytes，SHA256 记录在 `logs/wsl-environment/wsl-rootfs-download.log`），`wsl --import hse-fix07 F:\...\wsl\hse-fix07 <tar> --version 2` 成功。
- 在 WSL 内安装 `systemd`（含 `systemd-sysv`、`dbus`）、`postgresql-14`（14.25）；启用 `/etc/wsl.conf [boot] systemd=true`；`--terminate` 重启后 **PID1 = systemd**（`systemctl is-system-running=degraded` 仅因最小 rootfs 下 `kmod-static-nodes.service` 失败，不影响目标服务；详见演练报告）。
- 创建运行账号 `ubuntu`（uid 1000）；安装经官方 SHA256 校验的 Node v22.23.2/npm 10.9.8 到 `/opt/hse-node22`。
- PostgreSQL 监听 `127.0.0.1:55440`（isolated test port），创建独立测试角色 `hse_app` 与测试库 `test_hse_fix07_preprod`；执行迁移账本 000/001/005/006/007/008/009/010/011 共 9 个版本，206 张 public 表，双次执行结果一致。
- 初始化一次性管理员（`ADMIN_BOOTSTRAPPED`，`mustChangePassword=true`，无凭据落盘/打印），生成 root-only 管理员 JWT 用于就绪探针。
- 实际部署候选 release：`HSE_APPLY=YES HSE_RELEASE_SRC=/opt/hse-fix07-release-src HSE_RELEASE_ID=fix07-candidate-wsl-20270102` 执行 `deploy-production.sh`，部署成功 `DEPLOY_APPLY_EXIT=0`，就绪 `readiness=OK`；`/etc/hse-production.env` root:root 0600（仅测试随机值，不进证据）。
- 实测演练项（全部在 `logs/wsl-rehearsal/rehearsal-run.log` 原始记录）：
  - 匿名 `/api/health` HTTP 200，响应最小化（无 `database` 字段）；管理员 JWT `/api/postgres/status` HTTP 200 且 `online:true`（PostgreSQL 14.25，数据库 `test_hse_fix07_preprod`，`hse_app@127.0.0.1:55440`）。
  - 真实登录 `POST /api/auth/login` HTTP 200（`admin|admin`），`GET /api/auth/current-user` HTTP 200；数据库实测 `users=1`、`login_attempts=1`、`sys_operation_log=5`、迁移账本 9 条、最大版本 011。
  - systemd `stop` → `inactive` 且端口不可达（HTTP 000）；`start` → 新 PID 552、健康 200、PG 就绪 `online=true`；`restart` → 新 PID 602、健康 200、PG 就绪 `online=true`。
  - 异常退出恢复：`kill -9 602`，systemd `Restart=always` 自动拉起新 PID 663、`NRestarts=1`、健康 200、PG 就绪 `online=true`。
  - release 权限：运行账号 `ubuntu` 追加 `server/app.js`、创建 release 文件、删除 `web/index.html` 全部被拒（DENIED_OK）；读取 `app.js` OK；服务实际 `User=ubuntu`，`ExecStart=/opt/hse-node22/current/bin/node /opt/hse-production/current/server/app.js`。
  - PostgreSQL 持久化：建专用测试表 `hse_rehearsal_marker` 写入标记；临时关闭 fsync 仅用于慢盘初始化 schema，演练中已恢复 `fsync=on/synchronous_commit=on/full_page_writes=on` 并重启 PG；`/api/postgres/status` 仍 `online=true`，标记仍在。`pg_tables=206`。
  - 日志与审计：`/var/lib/hse-production/logs/combined-%DATE%.log` 9316 bytes，`error-%DATE%.log` 0 bytes，属主 `ubuntu:ubuntu` 权限 0640（注意：文件名模板未展开，见演练报告观察项）；`sys_operation_log` 中 `action='login'` 1 条，`login_attempts` 1 条；journalctl 40 行留存。
  - 二次发布（`fix07-candidate-wsl-20270102-b`）exit 0 → `current` 指向 b、`previous_release` 指向首版；健康 200、PG 就绪。
  - 真实回滚 `rollback-production.sh` exit 0 → `current` 回到首版、健康 200、PG 就绪 `online=true`、标记仍在；最终 PID 1135 active。
  - **整发行版重启后**（新 WSL 会话）：PID1 systemd，服务自动 active，`current` 仍首版，匿名健康 200（uptime 16.88s），`/api/postgres/status` 200 `online=true`，`fsync=on|on|on`，测试标记仍在（`fix07-preprod-20270102|WSL2 isolated rehearsal marker`），表数 206、账本 011、登录尝试 1，主 PID 87、`NRestarts=0`。
  - 浏览器 `Accept: text/html` 请求 `/` HTTP 200、3410 bytes、标题 `<title>宁津环卫HSE安全管理系统</title>`（此前默认 `Accept: */*` 得 404 是 SPA 回退仅对 HTML GET 生效的预期行为，不是缺陷）。
- 预发环境保留在本机 `hse-fix07` 发行版供复验；未写入生产任何系统/数据。

**边界说明**：WSL2 预发未安装 Nginx/TLS/正式证书；生产 Nginx/TLS 属外部基础设施，仍需生产只读审计和变更审批（见阻断总表）。本报告不把未运行的 Nginx/TLS 写成 PASS。

### 3.3 任务 C：生产上线阻断一次性收敛

产出《生产上线阻断总表》`PRODUCTION-GO-LIVE-BLOCKER-REGISTER.md`，覆盖 C1 腾讯云 PostgreSQL、C2 旧 H5/Cloudflare Worker、C3 微信小程序、C4 飞书、C5 COS 附件、C6 域名/TLS/备份/运维、C7 阻断分类。每项均列：当前事实、已有证据、缺失证据、实际影响、解决办法、执行责任、是否阻断首批上线、最短完成路径、分类标签。未连接生产；静态/本地已验证项与外部授权项严格区分。

关键结论：
- 生产 PostgreSQL 只读审计、schema 指纹、迁移台账、备份/PITR/恢复均**未在生产执行**，属 `EXTERNAL_APPROVAL_REQUIRED` / `ADMIN_PERMISSION_REQUIRED`，阻断生产迁移与发布审批。
- 旧 Cloudflare Worker 仍存在 legacy 直写飞书代码（FIX07 重跑审计 34 findings，`legacy_runtime_direct_writer=1`，唯一允许生产写端 `server/services/feishuBitableClient.js`）；未授权确认/下线生产 Worker 前阻断“飞书只读副本”架构成立。
- 小程序/飞书/COS 真实资源均未提供，只能在真实 AppID、测试租户、测试桶到位后联调；未把本地模拟写成真机/真实联调 PASS。
- 本地可完成且本轮已完成的：发布树安全、隔离 systemd+PG+Express 预发、回滚、持久化、权限只读、飞书直写静态审计复跑、代码候选冻结。

### 3.4 任务 D：首批上线范围和最短发布路径

产出 `FIRST-RELEASE-SCOPE-AND-SHORTEST-PATH.md`：
- 首批必须上线：PC 登录/角色权限与隐患/检查整改复核闭环、员工与组织身份、PG 唯一写入+Outbox 同事务、Express 统一 API、私有附件元数据（local 或已验收私有 COS）、健康/就绪检查与审计日志。
- 首批可以上线但可关闭：统计看板（只读）、飞书展示副本（Worker 默认关闭，待测试租户验收）、AI 辅助（仅建议，默认关闭/不可阻断业务）、小程序基层入口（待真实微信资源与真机验收，未验收则保持关闭不对外发布）。
- 正式上线后补齐：旧 H5 历史数据迁移与旧入口只读归档、全量历史飞书附件迁移 COS、高阶统计/AI 自动化、旧 Cloudflare Worker 最终下线清理。
- 最短依赖路径与可并行项见 D 方案文档；不编造日期，仅给出最乐观/正常路径与最大不确定因素。

---

## 4. 测试结果（区分真实执行 / 静态检查 / 未执行 / 阻断）

| 测试/检查 | 类型 | 命令/入口 | 结果 | 证据 |
|---|---|---|---|---|
| FIX07 安全攻击测试（最终） | 真实执行（WSL2 root + 非 root ubuntu） | `bash /opt/hse-fix07-deploy-tools/deploy/fix07/test-release-security.sh` | **PASS 40/40，exit 0** | `logs/wsl-rehearsal/security-and-validator.log`、`logs/wsl-rehearsal/security-report/*.json` |
| 首次安全测试失败 | 真实执行（保留失败） | 同上（首轮） | FAIL 39/40：新增 JS 字面量测试暴露扫描器未识别 `const` 声明前缀 | `logs/wsl-rehearsal/security-test-attempt1-fail.log` |
| 第二轮误报/漏检校准 | 真实执行（保留失败） | 同上 | 攻击 40/40 PASS，但候选 release 扫描 7 findings（依赖 README/开发脚本示例）；随后校准并裁剪 | `logs/wsl-rehearsal/security-test-attempt2-fail-candidate-fp.log`、`logs/wsl-rehearsal/scan-result/fix07-release-sensitive-scan.json` |
| 模板静态校验 | 静态检查 | `node deploy/fix07/validate-deploy-templates.cjs` | **PASS 44/44，exit 0** | `logs/wsl-rehearsal/validate-templates.json`、`validate-templates-windows.json` |
| 发布树权限测试 | 真实执行（WSL2 root + ubuntu） | `bash deploy/fix07/test-release-permissions.sh` | **PASS `PERMISSION_TEST_PASS`，exit 0** | `logs/wsl-rehearsal/permission-test.log` |
| 候选 release 敏感/软链扫描 | 真实执行（WSL2） | `release-tree-security.cjs all --root /opt/hse-fix07-release-src` | **PASS 1754 files，0 findings，0 symlinks** | `logs/wsl-rehearsal/scan-result/*.json` |
| 真实部署（首版） | 真实执行（WSL2） | `HSE_APPLY=YES ... deploy-production.sh` | 尝试1 FAIL（web 目录复制未完成）、尝试2 FAIL（依赖 README 误报）、**尝试3 PASS exit 0 readiness=OK** | `logs/wsl-rehearsal/deploy-apply-attempt1.log`、`attempt2.log`、`attempt3.log` |
| WSL2 预发运行态演练 | 真实执行（WSL2） | `rehearsal-run.sh` | **PASS**：健康/就绪、真实登录、systemd 启停重启、kill -9 恢复、ubuntu 只读、PG 持久化、二次发布、回滚、故障恢复全部通过 | `logs/wsl-rehearsal/rehearsal-run.log`、`01-deployment-state.txt`、`journal-tail-before-rollback.txt` |
| 整发行版重启持久化 | 真实执行（新 WSL 会话） | 重启后健康/就绪/标记查询 | **PASS**：服务自动启动，marker 持久化，fsync 恢复 on，账本 011 | `logs/wsl-rehearsal/post-reboot-verification.log` |
| 第二轮发布 + 回滚 | 真实执行（WSL2） | `deploy-production.sh`（release b）→ `rollback-production.sh` | **PASS**：`SECOND_DEPLOY_EXIT=0`、`ROLLBACK_EXIT=0`、`current` 回到首版、健康/就绪 PASS、marker 保留 | `logs/wsl-rehearsal/deploy-second-release.log`、`rollback-to-first.log`、`rehearsal-run.log` |
| 飞书直写静态审计（FIX07 重跑） | 静态检查 | `node server/scripts/audit-feishu-write-paths.cjs --root . --out ...` | exit 0，34 findings，`allowed_production_outbox_writer=1`，`legacy_runtime_direct_writer=1`，`production_ready=false` | `evidence/fix07-feishu-direct-write-audit.json`、`logs/fix07-feishu-audit.stderr`（0 字节） |
| 全量 Jest（178 suites/2872 tests） | 未重复执行（本轮无业务代码修改） | `npm test`（FIX06 基线证据） | **NOT_RUN（本轮）**；沿用 FIX06 PASS 证据；本轮只新增 `deploy/fix07`，不修改 server 业务代码 | FIX06 证据包；本报告不伪造本轮重跑 |
| Vben 生产构建 | 未重跑（本轮无前端改动） | FIX06 `build`（429 files/7,827,701 bytes） | **NOT_RUN（本轮）**；复用 FIX06 dist 429 文件/7.47MB 作为预发布 web 并实测静态托管 200 | `logs/wsl-rehearsal/post-reboot-verification.log` |
| Nginx/TLS/生产主机 | 未执行 | — | **NOT_RUN / EXTERNAL**；WSL2 预发未装 Nginx/TLS，生产零变更 | 阻断总表 C6 |

> 说明：历史云 VM 预发安全测试（38/40 早期版本，root + 非 root user）日志保留在 `logs/vm-preliminary-security/`，仅作过程参考，最终结论以 WSL2 40/40 与真实预发日志为准。

---

## 5. 代码/文档/证据交付

### 5.1 代码分支
- 分支：`integration/hse-preproduction-fix07-release-tree-security`
- 远端 Commit：`bdc974286d7094c6077af02dc6d0d12b7ffb590a`
- Tree：`0a1b67b3562bde70b63887b54c431bd8157ff362`
- Parent：`98bf0d918af2926e4e4d24ffb885eb864eed3e16`
- 修改文件 12 个（全部新增于 `deploy/fix07/`），见 `FIX07-CHANGED-FILES.txt`、`FIX07-SOURCE-CHANGES.patch`。

### 5.2 文档交付（本证据包）
1. `FIX07-EXECUTIVE-SUMMARY.md` — FIX07 独立交付报告（本文件）
2. `RELEASE-TREE-SECURITY-VERIFICATION.md` — 发布树安全验证报告（含权限矩阵、修复前后对比、失败情况、误报处理）
3. `LINUX-PREPROD-REAL-REHEARSAL.md` — Linux 预发真实演练报告
4. `PRODUCTION-GO-LIVE-BLOCKER-REGISTER.md` — 生产上线阻断总表
5. `FIRST-RELEASE-SCOPE-AND-SHORTEST-PATH.md` — 首批上线范围和最短发布路径
6. `REMAINING-EXTERNAL-AUTHORIZATION-LIST.md` — 剩余外部授权清单
7. `ROLLBACK-AND-INCIDENT-RESPONSE-PLAN.md` — 回滚和故障处置方案
8. `README.md` — 证据包索引与复验命令

### 5.3 证据包
- 原始 ZIP：`HSE-PREPRODUCTION-FIX07.zip`（位于解压目录同级的公开仓库 `HSE-PREPRODUCTION-FIX07/` 根）
- `SHA256SUMS`、`FILE_SIZES`
- `REMOTE_VERIFY.json`（上传后逐文件回读结果，`verified/mismatch/missing` 统计，二次提交自核验）
- 原始测试日志：`logs/wsl-rehearsal/`、`logs/wsl-environment/`、`logs/vm-preliminary-security/`、失败日志保留
- 机器可读结果：`logs/wsl-rehearsal/security-report/*.json`、`scan-result/*.json`、`validate-templates.json`、`evidence/fix07-feishu-direct-write-audit.json`

公开证据仓库：`ljt8825-hash/HSE-R34-production-delivery-public`，证据目录：`HSE-PREPRODUCTION-FIX07/`。上传与逐文件核验最终 commit/结果见 `REMOTE_VERIFY.json` 与本包根 `REMOTE_VERIFY.md`。

---

## 6. 尚未解决的 P0/P1 阻断项摘要

### P0（阻断首批上线或生产发布审批）
1. **生产 PostgreSQL 只读审计与 schema/迁移兼容性**：无生产只读账号/网络授权；未执行只读 SQL；生产 schema 指纹、迁移基线、兼容性未知 → 需要 DBA/云管理员提供只读账号与来源白名单并配合执行只读审计。
2. **生产备份、PITR 与恢复演练**：无备份策略/时间点/隔离恢复权限与记录 → DBA 提供策略并完成隔离恢复演练记录（RTO/RPO）。
3. **生产主机/Nginx/TLS/旧 H5/Worker 只读审计**：无生产主机只读权限；旧 Cloudflare Worker 直写飞书能力未确认下线/隔离；生产 Nginx location/旧 H5 入口未知 → 运维/管理员只读盘点并审批旧 Worker 下线/隔离、域名证书与 Nginx 变更。
4. **旧 Cloudflare Worker 直写飞书**：代码层存在 `legacy_runtime_direct_writer`（FIX07 审计重跑确认）；未授权前不能证明生产不存在双主写/绕过 Outbox 直写 → 管理员只读确认生产部署版本和环境变量，审批停用/隔离。
5. **生产发布变更方案与授权**：本轮无生产变更授权，未部署、未迁移、未切流量；需独立变更方案审核与项目所有者/管理员授权后方可执行。
6. **微信小程序真实上线**（若首批包含）：真实 AppID/Secret、HTTPS 业务域名白名单、测试员工账号未提供，真机登录→绑定→权限→解绑联调未执行 → 小程序管理员/业务/运维提供资源。
7. **飞书真实同步上线**（若首批开启 Worker）：测试租户、最小权限应用、表副本、字段映射未提供，限流/重试/死信/对账未验证 → 飞书管理员/业务提供资源与映射确认，验收前 `FEISHU_SYNC_ENABLED=false`。

### P1（阻断特定能力或历史迁移，可延后/按模块关闭）
1. **COS 私有测试桶**：无隔离桶/最小权限子账号；当前生产模板 `ATTACHMENT_STORAGE_DRIVER=local`；COS 上传/短时 URL/越权/删除/生命周期未联调 → 云管理员提供。
2. **历史飞书/H5 数据导出、迁移与完整性核对**：无只读导出，员工/组织/用户/绑定/巡检/隐患迁移脚本与试迁核对未完成；旧飞书数据不得直接写正式 PG → 业务+DBA+研发。
3. **生产监控告警与日志脱敏验证**：预发已见日志文件名为 `combined-%DATE%.log` 未展开（可能因 winston 配置日期轮转未替换或实际模板文件名；需在部署前修正/确认日志轮转配置），生产告警通道未配置 → 研发修复建议+运维配置。
4. **旧 H5 入口关闭/降级**：本轮只审计提出方案，未关闭任何生产入口；切流后按观察期方案处理。

完整分类、责任方与最短路径见 `PRODUCTION-GO-LIVE-BLOCKER-REGISTER.md` 与 `REMAINING-EXTERNAL-AUTHORIZATION-LIST.md`。

---

## 7. 风险声明与停止条件

- **本轮是否触及生产**：**否**。未连接生产 PostgreSQL、未对生产执行 DDL/迁移/写入、未部署或重启腾讯云生产服务、未修改生产 Nginx/TLS/systemd/环境/凭据、未关闭或修改生产 Cloudflare Worker、未切换生产流量、未合并 main 或操作 PR、未覆盖/删除 D 盘原始小程序、未删除用户本地 Git 仓库/worktree/历史证据。
- 所有预发布测试仅在本机隔离 WSL2 发行版 `hse-fix07` 与测试库 `test_hse_fix07_preprod` 执行；测试随机凭据仅存在隔离 WSL root-only 文件，不进证据包。
- 候选版本上传仅到独立代码分支和公开证据仓库；不修改 `main`、不修改 FIX05/FIX06 成果。
- 最终停在 **`COMPLETED — WAITING FOR CHATGPT INDEPENDENT ACCEPTANCE`**；执行方不自行宣布 `PRODUCTION_READY`。本地测试通过、隔离预发通过、代码上传成功均不等同于生产可上线；生产上线决定待 ChatGPT 独立验收及项目所有者/管理员授权。
