# 发布树安全验证报告（RELEASE-TREE-SECURITY-VERIFICATION）

**结论：发布目录安全闭环（A1 符号链接逃逸防护 + A2 敏感文件发布拦截 + A3 前端公开变量风险说明）在 FIX07 中完成实际修复、真实 root 与非 root 运行用户攻击测试和候选 release 全树扫描，全部通过。**  
所有测试运行在独立 WSL2 Ubuntu 预发发行版 `hse-fix07`，未触碰生产。FIX06 原有 `deploy/fix06/*` 未修改，FIX07 新增 `deploy/fix07/*` 12 个文件。

---

## 1. 修复背景（FIX05/FIX06 遗留问题）

FIX05 `deploy/fix05/deploy-production.sh` 曾对整个部署目录执行 `chown -R ubuntu:ubuntu`，而 systemd 服务也以 `ubuntu` 运行，存在运行账号修改自身应用代码的风险。FIX06 引入 `deploy/fix06/` 分级授权与只读验证，但仍存在两个需补强点，FIX07 针对性闭环：

1. **A1 符号链接逃逸**：原检查仅看链接/链接本身或浅层路径，未逐跳解析 canonical realpath、未检查最终目标及其路径组件所有权和写权限；外部链接可能诱导部署/运行用户读写 release 外部路径。
2. **A2 敏感文件发布拦截**：原仅按文件名/扩展名拦截，未形成文件名 + 权限 + 内容三重校验；白名单模板可能被真实 `.env.example` 夹带凭据绕过；部署后 `npm ci` 依赖文档 `README*.md` 含示例私钥/连接串会触发误报。
3. **A3 前端公开变量**：`VITE_APP_STORE_SECURE_KEY=hse-web-naive-local-state-key` 暴露在前端构建产物中，需要明确其非秘密/非安全边界。

本轮不重写登录/JWT 体系、不改变业务流程、不新增运行时依赖（验证器使用 Node 内置模块）。

---

## 2. 代码实现与修改点

| 文件（均在 `deploy/fix07/`） | 作用 | 关键安全行为 |
|---|---|---|
| `release-tree-security.cjs` | 发布树只读验证器 | 子命令 `symlinks` / `secrets` / `all`；输出机器可读 JSON 报告；任一失败 exit non-zero（fail-closed） |
| `lib/release-permissions.sh` | 权限与安全函数库 | `verify_release_symlinks_safe`、`verify_release_sensitive_files`、`verify_release_tree_security`；root 安装/权限设置；目录 0755 root:root、文件 0644/0755 root:root、数据/日志目录 ubuntu:ubuntu 0750 |
| `deploy-production.sh` | 受控发布脚本 | 仅 root 执行；发布前扫描 `$RELEASE_SRC`（敏感文件+软链接），复制后 `chown -R root:root` + 移除组/其他写，执行 `npm ci --omit=dev` 后裁剪第三方 markdown 文档，再对最终 `$TARGET` 做全树安全门禁；失败拒绝切换 `current` |
| `rollback-production.sh` | 回滚脚本 | 仅 root 执行；回滚前扫描/校验 `previous_release` 符号链接与敏感文件，不通过则拒绝回滚 |
| `validate-deploy-templates.cjs` | 模板/脚本静态检查 | 44 项检查，含 FIX07 新增源预检、目标后检、回滚扫描、安全函数调用、验证器存在与外部链接拒绝 |
| `test-release-security.sh` | 真实 root + 非 root 攻击/回归测试 | 40 项；创建临时 release、伪造攻击链接/敏感文件/权限，调用验证器与真实 `ubuntu` 用户验证写入被拒 |
| `test-release-permissions.sh` | 真实部署权限矩阵测试 | 以 root 安装、以 `ubuntu` 实际服务账号验证读取 OK、写入/删除/替换 DENIED |
| `setup-dedicated-schema-test-db.cjs` | 专用 schema 测试库辅助 | 隔离库/角色，不污染通用测试库（沿用 FIX06 能力并纳入 FIX07） |
| `env.production.example` | 生产环境变量模板 | 无真实密钥；`ATTACHMENT_STORAGE_DRIVER=local`、`FEISHU_SYNC_ENABLED=false`、调度器/微信/COS 默认关闭或空；仅占位符，由外部受控 `EnvironmentFile` 提供真实秘密 |
| `hse-production.service.template` | systemd 主服务模板 | `User=ubuntu Group=ubuntu`、`NoNewPrivileges=true`、`ProtectSystem=strict`、`ProtectHome=true`、`PrivateTmp=true`、`ReadWritePaths=/var/lib/hse-production` 等；`ExecStart` 指向 current release；`EnvironmentFile=/etc/hse-production.env` root:root 0600 |
| `hse-production-worker.service.template` | Worker 模板 | `User=ubuntu`，同套只读系统保护与数据目录写权限；仅能通过 Outbox Worker 同步，未授权不启用 |
| `nginx-hse-production.conf.template` | Nginx 反向代理模板 | 仅静态代理到 127.0.0.1 Express、转发头与基础安全头；真实 TLS/域名由外部受控配置 |

所有脚本均为 root 拥有的部署控制工具，**不在 release 源内，运行账号 `ubuntu` 无法修改部署脚本**。

---

## 3. A1 符号链接逃逸防护

### 3.1 判定逻辑（`release-tree-security.cjs symlinks`）

对以 release 根为起点的每个符号链接及每个路径组件：

1. 使用 `lstat` 判断组件是否为符号链接；
2. 逐组件从 release 根拼接解析；遇 symlink 读取 `readlink`，将剩余路径组件拼接到链接目标后**重入解析**（支持多级符号链接），并在每次跳转后检查目标是否仍在允许 release 根内（canonical `realpath` 比对）；
3. 拒绝：
   - 任一跳目标 canonical realpath 不在 release 根内（绝对路径外部链接、相对路径 `../../` 逃逸）；
   - 断链、循环链接（解析失败/深度超限）；
   - 链接本身或目标路径任一组件属主不是 `root`（POSIX）；
   - 链接本体或目标路径组件 group/other 可写；
   - 最终目标不是普通文件或目录（如指向 socket/FIFO/设备）。
4. 仅检查 symlink 本身所有权不足以防绕过，因此必须同时检查最终目标与所有路径组件。

### 3.2 攻击与回归测试矩阵（真实 root + 非 root `ubuntu`）

测试脚本：`deploy/fix07/test-release-security.sh`（40 项，总结果 40 PASS / 0 FAIL，exit 0）。覆盖：

| 场景 | 预期 | 实测结果 |
|---|---|---|
| 合法内部链接（指向 release 内普通只读文件/目录） | 放行 | PASS |
| 合法多级内部链接（A→B→C，均在 release 内） | 放行 | PASS |
| 链接指向 `/tmp` | 拒绝（根外） | PASS |
| 链接指向运行用户 `ubuntu` 可写目录 | 拒绝（根外 + 组件可写） | PASS |
| 链接指向 `/var/lib/hse-production`（运行数据目录） | 拒绝（根外，不可作为代码发布） | PASS |
| 链接指向 release 外部可写文件 | 拒绝 | PASS |
| 多级链接：内部→外部→再内部 | 拒绝（任一跳越界） | PASS |
| 断链（目标不存在） | 拒绝 | PASS |
| 循环链接（自指/互相引用） | 拒绝 | PASS |
| 内部目标 world-writable / group-writable | 拒绝 | PASS |
| 链接或路径组件非 root 持有 | 拒绝 | PASS（测试以 `ubuntu` 持有的链接/组件验证） |
| 运行用户 `ubuntu` 通过内部合法链接修改目标 | 拒写（实际写入失败） | PASS |
| 运行用户 `ubuntu` 读取 release 应用代码 | 可读（执行/读取正常） | PASS |
| 真实 root 执行发布/回滚前预检 | 正常认证 + 拒绝攻击链接 | PASS |

此外 `validate-deploy-templates.cjs` 含外部链接拒绝静态检查（44/44 PASS），真实部署脚本在最终目标上运行同一验证器（`deploy-apply-attempt3.log` 中 `release-tree-security` 扫描通过）。

**失败与修正记录（未删除）**：在早期云 VM 的初次测试中，合法多级内部链接被早期实现误拒（37/38 失败）；修正逐跳解析后的云 VM 回归为 38/38 PASS（日志保留在 `logs/vm-preliminary-security/security-test-attempt1-fail.log`、`security-test-attempt2-fail-old-extract.log`、`security-test-attempt3.log`）。WSL2 最终轮新增 JS 字面量敏感测试后，首轮出现 39/40 失败（扫描器不识别 `const API_TOKEN=...`），修正为支持 `export/const/let/var` 声明前缀；日志保留在 `logs/wsl-rehearsal/security-test-attempt1-fail.log`。最终 40/40 PASS。

---

## 4. A2 敏感文件发布拦截

### 4.1 检测机制（文件名 + 权限 + 内容三重校验）

**（1）文件名检查（不区分大小写，路径分段/后缀匹配）**
- `.env`、`.env.*`、任何 `*.env`（白名单除外）；
- 私钥/SSH：`id_rsa`、`id_dsa`、`id_ecdsa`、`id_ed25519`、`*_rsa`、`*.pem`、`*.key`、`*.p12`、`*.pfx`、`*.jks`、`authorized_keys`、`known_hosts`（明确在发布源内均拒绝，合法证书/公钥如需发布须通过受控 secret 外部挂载而非代码树）；
- 凭据/账号文件：`credentials.json`、`service-account*.json`、`.htpasswd`、`.netrc`、`.npmrc`、`.pypirc`、`auth.json`、`secrets.*`、`*.secret`；
- 数据库/云平台配置文件若含敏感键，由内容规则兜底。
- **精确白名单（唯一允许的模板名）**：`.env.example`、`.env.sample`、`.env.template`、`env.production.example`。白名单仅豁免“文件名拒绝”，仍继续执行权限与内容扫描；不做前缀/模糊白名单，`.env.example.local`、`.env.production` 等一律不在白名单。

**（2）POSIX 权限检查（root 运行验证器时）**
- 任意文件 group/other 可写（`mode & 0o022`）拒绝；
- setuid/setgid 位拒绝；
- 白名单模板不得具有可执行位；
- 不通过统一 `chmod 0644/0755` 放宽敏感文件；发布源中若存在上述权限直接拒绝。

**（3）内容扫描规则（文本/二进制均扫描）**
- PEM/OpenSSH 私钥块：`-----BEGIN ... PRIVATE KEY-----` / `BEGIN OPENSSH PRIVATE KEY`；
- 云平台密钥：`AKIA[0-9A-Z]{16}`（AWS）、`AKID[A-Za-z0-9]{13,40}`（腾讯云）、`ghp_/gho_/ghu_/ghs_/ghr_` 或 `github_pat_`、`xox[baprs]-`（Slack）、`sk-[A-Za-z0-9]{20,}`（OpenAI）、`AIza[0-9A-Za-z_-]{35}`（Google）；
- 字面量 `Bearer <token>`；
- 含口令数据库连接串：`postgres://user:pass@host`、`mysql://`、`mongodb://`、`redis://` 等非占位符口令；
- 敏感键赋值（`PASSWORD|PASSWD|SECRET|TOKEN|API_KEY|APIKEY|ACCESS_KEY|SECRET_KEY|PRIVATE_KEY|JWT_SECRET` 等）后跟引号/非引号字面量且非占位符（含 JS `const/let/var/export` 声明前缀）。

**误报处理原则**：不放宽“字面量秘密”判定；对运行时代码 **引用/函数调用** 而非硬编码字面量的形态识别为安全：
- `process.env.X`、`String(x)`、`CONF.x`、`config.get(...)`；
- 敏感键右值为变量引用/属性访问/函数调用（如 `appSecret: appSecretOption,`、`secret: resolveSecret()`），不是字面量；
- 依赖文档中示例值通过**部署安装后裁剪第三方 `node_modules` 的 `README*.md` / `CHANGELOG*.md` / `HISTORY*.md`** 处理，不削弱业务源码扫描；裁剪仅移除第三方说明文档，不影响运行代码，裁剪后再执行最终目标全树扫描。

### 4.2 拒绝测试矩阵（节选全部 40 项中的敏感文件部分）

| 测试对象 | 预期 | 实测 |
|---|---|---|
| `.env` / `.env.production` / `.env.local` / `.env.example.local` | 拒绝（文件名） | PASS |
| `id_rsa`、`id_ed25519`、`server.key`、`cert.pem`、`*.p12` | 拒绝（文件名） | PASS |
| `credentials.json`、`.htpasswd`、`.npmrc`、`auth.json` | 拒绝（文件名） | PASS |
| 伪造 RSA 私钥块、OpenSSH 私钥块（含/不含文件名后缀） | 拒绝（内容） | PASS |
| 白名单 `.env.example` 中含真实 JWT/口令/API Key/DB URL | 拒绝（内容仍扫描） | PASS |
| `postgres://user:RealPass@db` 等 DB URL 口令 | 拒绝（内容） | PASS |
| AWS AKIA / 腾讯云 AKID / GitHub / Slack / OpenAI / Google key | 拒绝（内容） | PASS |
| 字面量 `Bearer ey...` | 拒绝（内容） | PASS |
| JS/TS `const API_TOKEN="..."` 等 const/let/var 声明前缀 | 拒绝（内容） | PASS |
| `PASSWORD=changeme` 等占位符 | 放行（非秘密） | PASS |
| 仅动态引用 `process.env.DB_PASSWORD` / `String(...)` / `CONF.x` | 放行（不误报） | PASS |
| 文件 0666、setuid、白名单模板可执行 | 拒绝（权限） | PASS |
| `client_secret: clientSecretOption` / `appSecret: appSecret()` 等变量/调用表达式 | 放行（不误报） | PASS |
| 干净模板 release 全树 | 通过 | PASS |

### 4.3 候选 release 实扫结果（最终）

- 扫描对象：`/opt/hse-fix07-release-src`（真实用于 WSL2 部署的候选 release 源，含 `server/`、Vben `web/` dist 429 文件、4 个部署模板/示例）
- 文件数：**1754**
- 敏感扫描：`findingCount=0`、`passed=true`
- 符号链接扫描：`symlinkCount=0`、`passed=true`
- JSON：`logs/wsl-rehearsal/security-report/`、`logs/wsl-rehearsal/scan-result/`；终端汇总：`logs/wsl-rehearsal/security-and-validator.log`
- 注：首次候选实扫出现 7 findings（`dotenv/README*.md`、`pg-connection-string/README.md`、`pg-pool/README.md` 中示例），属于第三方文档误报；同时提到更早扫描对 `feishuBitableClient.js`、`wpsClient.js` 变量/函数引用误报。处理方式为校准运行时代码引用识别 + 部署后裁剪第三方 markdown，并保留全部失败日志（`security-test-attempt2-fail-candidate-fp.log`、`deploy-apply-attempt2.log`、`deploy-security-report/postinstall-secrets-scan-attempt1.json`）。

---

## 5. 权限矩阵（修复前后对比）

### 5.1 修复前（FIX05 风险）

| 路径/对象 | FIX05 旧状态 | 风险 |
|---|---|---|
| `/opt/hse-production/releases/<release>` 应用代码 | `chown -R ubuntu:ubuntu`，运行账号可写 | `ubuntu` 可修改自身应用代码、植入后门、篡改发布内容；运行账号=发布账号 |
| 发布控制脚本 | 与 release 同属部署目录，在 ubuntu 可写范围 | 运行账号可获得发布/回滚控制权限 |
| `current` 软链接 | 由脚本在 ubuntu 可写目录切换 | 运行账号可替换链接指向任意代码 |
| `/etc/hse-production.env` | 可能 ubuntu 可读/位于部署目录附近 | 凭据暴露风险 |
| 日志/上传/运行数据 | 与应用代码未严格分离 | 运行写权限可能扩散到代码目录 |

### 5.2 修复后（FIX06 基线 + FIX07 加固，WSL2 实际验证）

| 路径/对象 | 属主:属组 | 权限 | 运行账号 `ubuntu` 能力 | 说明 |
|---|---|---|---|---|
| `/opt/hse-production` | root:root | 0755 | 只读/进入 | 发布根仅 root 管理 |
| `/opt/hse-production/releases/<id>`（目录） | root:root | 0755 | 只读/进入 | 应用代码目录 root 持有 |
| release 内普通文件 | root:root | 0644 | 只读 | 不可写/删除/替换 |
| release 内 shell 工具（如有） | root:root | 0755 | 读取+执行，不可写 | 运行账号无写权限 |
| `/opt/hse-production/current` | root:root | 软链接（指向 root 持有 release） | 只读跟随 | 仅 root 发布/回滚脚本原子切换；切换前安全门禁 |
| `/opt/hse-production/previous_release` | root:root | 软链接 | 只读 | 仅 root 回滚脚本读取 |
| `/opt/hse-fix07-deploy-tools`（部署控制工具） | root:root | 0755/文件 0755 | 只读/不可写 | 与 release 物理分离，`ubuntu` 无法修改部署/回滚脚本 |
| `/etc/hse-production.env` | root:root | 0600 | 不可读（systemd 以 root 加载 EnvironmentFile 后降权） | 真实凭据只来自外部受控文件/Secret Manager，不进 release/ZIP/前端 |
| `/etc/hse-production.env.example`（如有） | root:root | 0644 | 只读占位符 | 无真实秘密 |
| `/var/lib/hse-production` | root:root | 0755 | 进入/只读 | 运行数据根 |
| `/var/lib/hse-production/uploads` | ubuntu:ubuntu | 0750 | 读写 | 附件本地上传必要写权限 |
| `/var/lib/hse-production/attachments` | ubuntu:ubuntu | 0750 | 读写 | 附件数据必要写权限 |
| `/var/lib/hse-production/logs` | ubuntu:ubuntu | 0750 | 读写 | 日志目录；文件 `ubuntu:ubuntu 0640` |
| `/opt/hse-node22` | root:root | 0755（二进制 0755） | 读取/执行 | 运行时只读，不可被运行账号篡改 |
| PostgreSQL 数据目录 | postgres:postgres | 0700（PG 默认） | 不可访问 | PG Server 独立系统账号 |
| systemd 单元 `/etc/systemd/system/hse-production.service` | root:root | 0644 | 只读 | 仅 root 管理；`User=ubuntu`、`NoNewPrivileges=true`、`ProtectSystem=strict`、`ProtectHome=true`、`ReadWritePaths=/var/lib/hse-production` |
| 发布 staging `/opt/hse-fix07-release-src`（预发） | root:root | 0755/0644 | 只读 | root 从受控源同步，运行账号不可改 |

### 5.3 运行账号只读实测证据

在 WSL2 预发（`logs/wsl-rehearsal/rehearsal-run.log`）：

| 动作（以 `ubuntu` 身份） | 结果 |
|---|---|
| 读取 `current/server/app.js` | READ_OK（exit 0） |
| 向 `current/server/app.js` 追加内容 | DENIED_OK（Permission denied） |
| 在 `current/server/` 新建文件 | DENIED_OK |
| 删除 `current/web/index.html` | DENIED_OK |
| systemd 服务用户 | `User=ubuntu` |
| `test-release-permissions.sh`（root 安装 + ubuntu 读写攻击） | **PERMISSION_TEST_PASS，exit 0**（`logs/wsl-rehearsal/permission-test.log`） |

发布/回滚过程中 `current` 切换均由 root 执行 `deploy-production.sh` / `rollback-production.sh`；运行账号没有 sudo 或发布权限，发布失败/回滚前验证器失败会拒绝切换（`rollback-production.sh` 已接入门禁并通过模板静态检查）。

---

## 6. A3 前端公开变量风险说明

### 6.1 事实定位

| 项 | 内容 |
|---|---|
| 变量 | `VITE_APP_STORE_SECURE_KEY=hse-web-naive-local-state-key` |
| 定义位置 | `安全看板vben/apps/web-naive/.env:5` |
| 使用位置 | `安全看板vben/packages/stores/src/setup.ts:46-51` → `new SecureLS({ encodingType: 'aes', encryptionSecret: import.meta.env.VITE_APP_STORE_SECURE_KEY, ... })` |
| 持久化内容 | `安全看板vben/packages/stores/src/modules/access.ts:102-105` persist 含 `accessToken` 等 |

### 6.2 风险结论

- `VITE_` 前缀变量在 Vite 构建时被静态注入前端 bundle，**任何浏览器访问者都能读取**；该值 `hse-web-naive-local-state-key` 不是秘密，也不能作为保护真实敏感数据的安全边界。
- 当前用途是浏览器本地持久化 `SecureLS` 的 AES 混淆密钥，作用是避免本地存储明文直读，**不是服务端授权机制**；本机或 XSS 场景可提取密钥并读取本地存储。
- 真正的安全边界必须来自服务端：JWT 签名与过期、角色/数据范围校验、`/api` 统一鉴权、敏感接口不依赖客户端状态。现有系统业务权限由 Express 服务端校验，因此该变量**当前不承担真实敏感数据的唯一保护**；但不应在未来把任何服务端秘密、回调密钥、第三方 AppSecret 放入 `VITE_` 变量或 `env.production` 前端注入点。
- 本轮未做无关登录/JWT 重写，未修改该变量行为；未新增前端依赖。

### 6.3 安全边界与后续修复方案（如需真正保护敏感数据）

1. 客户端本地存储仅保存最小非敏感 UI 状态；`accessToken` 若必须本地持久化，使用浏览器安全存储策略并配合短过期、刷新轮换、服务端可撤销会话（当前 JWT 体系由 FIX06 已有服务端校验覆盖，不破坏既有流程）。
2. 任何需要保密的密钥（JWT_SECRET、DB 密码、飞书 AppSecret、COS Secret、微信 AppSecret、WPS 密钥）**只允许存在于服务端受控 EnvironmentFile/Secret Manager**，不得以 `VITE_` 或构建时变量进入前端产物；`env.production.example` 保持占位符/默认关闭。
3. 若未来确有“客户端加密保护敏感数据”需求，改为服务端授权 + 服务端密钥管理/短期令牌，而非前端内置固定密钥；在服务端完成权限校验后才返回必要数据。
4. 建议纳入后续发布前检查：构建产物扫描敏感键（`JWT_SECRET`、`DB_PASSWORD`、`APP_SECRET` 等）与 `VITE_` 白名单审核；本轮 `env.production.example` 中不含这些秘密，Vben 构建审计（FIX06）未发现硬编码前端密钥/密码。

---

## 7. 最终命令、退出码与证据索引

| 项 | 命令（在 WSL2 `hse-fix07`） | 退出码 | 结果摘要 | 日志 |
|---|---|---|---|---|
| 安全攻击测试最终 | `bash /opt/hse-fix07-deploy-tools/deploy/fix07/test-release-security.sh` | 0 | pass=40 fail=0，`FIX07_SECURITY_TEST_PASS` | `logs/wsl-rehearsal/security-and-validator.log`、`security-report/` |
| 模板静态校验 | `node /opt/hse-fix07-deploy-tools/deploy/fix07/validate-deploy-templates.cjs` | 0 | passed=true total=44 failed=0 | `logs/wsl-rehearsal/validate-templates.json`、`validate-templates-windows.json` |
| 候选 release 全树扫描 | `node .../release-tree-security.cjs all --root /opt/hse-fix07-release-src --json-dir /tmp/fix07-scan` | 0 | filesScanned=1754 findingCount=0 symlinkCount=0 passed=true | `logs/wsl-rehearsal/scan-result/`、`security-report/` |
| 权限矩阵测试 | `bash .../test-release-permissions.sh` | 0 | `PERMISSION_TEST_PASS` | `logs/wsl-rehearsal/permission-test.log` |
| 首轮失败（JS const） | 同上（修复前） | non-zero | 39 pass / 1 fail | `logs/wsl-rehearsal/security-test-attempt1-fail.log` |
| 次轮候选误报 | 同上（校准中） | 0/部分失败 | 40 pass 但候选扫描 7 findings | `logs/wsl-rehearsal/security-test-attempt2-fail-candidate-fp.log`、`logs/wsl-rehearsal/deploy-security-report/postinstall-secrets-scan-attempt1.json` |
| 回滚前验证 | `rollback-production.sh`（真实 WSL2） | 0 | 回滚前安全门禁通过，回滚成功 | `logs/wsl-rehearsal/rollback-to-first.log`、`rehearsal-run.log` |

**未执行/范围说明**：
- Windows 本机未安装 POSIX root，因此 POSIX 权限/符号链接攻击测试在 WSL2 真实 Linux root + 非 root `ubuntu` 执行，而非 Windows 模拟；
- 生产 Nginx/TLS/systemd 未触碰，其只读审计属外部授权项（见阻断总表）；
- 本轮未引入第三方依赖；验证器仅使用 Node 22 标准库。

**结论：发布树安全闭环通过，可进入 ChatGPT 独立验收。**
