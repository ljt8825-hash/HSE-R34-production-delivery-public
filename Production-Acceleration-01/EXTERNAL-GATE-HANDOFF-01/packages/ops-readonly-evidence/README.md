# OPS-READONLY-EVIDENCE · 生产环境只读证据采集包（HSE-EXTERNAL-GATE-HANDOFF-01 任务 C）

> 包性质：**仅交付只读采集脚本、命令清单、模板与说明**。本包作者在编制过程中**未 SSH 登录任何生产服务器、未访问腾讯云/Cloudflare 控制台、未连接生产数据库、未重启/部署/切流、未修改 Nginx/证书/环境变量/Worker/定时任务**。
>
> **生产状态：`PRODUCTION_NOT_READY`**。本包内所有生产实时信息当前均为 `NOT_CONFIRMED` / `NOT_RUN`；本包是“待授权只读窗口执行”的工具与模板，**不是已采集证据**。本机隔离环境（本机 PG、本机 Mock、静态扫描、Windows 等价进程）结果不得作为生产验证通过的依据。

## 1. 适用范围与关联阻断项

本包面向腾讯云运维（或经授权的只读执行人），在**明确授权的只读窗口**内，对生产/预发主机、网关、服务运行态做只读盘点，产出可追溯、可脱敏、可签字交接的证据材料。

| 采集领域 | 对应阻断/门禁编号（参考只读材料） |
| --- | --- |
| 主机 OS / 内核 / 运行时 / 资源基线 | B-10；P1-3、P1-4、P1-7；TASK-E E-10~E-13 |
| Nginx 脱敏配置 / 反代 / upstream / 转发头 / WebSocket | B-04、B-10；P1-4；TASK-E E-14、E-15、E-17 |
| TLS 证书链 / 有效期 / 主体 / 签发者 / 协议 / 服务端身份验证 | B-04；P1-4；TASK-E E-16 |
| 新旧服务 / Feishu Worker / 定时任务 / systemd units / 进程清单 | B-06、B-10；P1-4；TASK-E E-12、E-17、E-19 |
| systemd 状态 / 启动命令 / 环境变量键名 / 日志轮转 / 健康检查端点 / 端口监听 / 防火墙 | B-10、B-11；P1-3、P1-4、P2-2、P2-6；TASK-E E-12、E-13、E-17 |
| 生产部署/回滚/值班/决策责任与交接 | B-10、B-12；PA01 OPS 组 |
| 旧 H5 入口与旧 Feishu Worker 写入路径只读盘点 | B-06；P0-3、P1-6；TASK-D §2；TASK-E E-18、E-19、E-20 |

参考只读材料（均未在本轮被修改）：

- `deliveries/business-integration-frontend-02/analysis/F-PRODUCTION-GO-LIVE-BLOCKER-REGISTER.md`（B-04 / B-06 / B-10 / B-11 等）
- `worktrees/external-gate-handoff-01/docs/release-gate-02/TASK-A-NATIVE-NODE-SYSTEMD-DEPLOYMENT.md`
- `worktrees/external-gate-handoff-01/docs/release-gate-02/TASK-E-PRODUCTION-READ-ONLY-CAPABILITY.md`
- `worktrees/external-gate-handoff-01/docs/release-gate-02/TASK-G-PRODUCTION-BLOCKER-MATRIX.md`
- `worktrees/external-gate-handoff-01/docs/release-gate-02/TASK-D-FIRST-RELEASE-DOUBLE-WRITE-BOUNDARY.md`
- `worktrees/external-gate-handoff-01/server` 与 `deploy/native/` 下部署/健康检查脚本（只读参考，未执行）

## 2. 授权只读窗口（执行前必须满足）

1. **书面授权**：由发布总指挥/运维负责人明确授权本次只读采集的目标主机、目标域名、账号范围、时间窗口；未授权的主机、域名、控制台一律不访问。
2. **账号最小权限**：使用只读账号；不读取、不导出、不上传任何生产密钥明文。
3. **变更禁止**：本窗口内只允许执行第 5 节列出的只读命令；窗口结束后不留任何配置/进程/计划任务变更。
4. **证据归属**：采集结果写入执行人本地受控证据目录；未脱敏材料不得进入公开仓库或公开附件。

> 若授权仅覆盖部分领域（例如仅主机只读、不含控制台），未覆盖领域在记录表中保持 `NOT_RUN`，不得以推测或旧文档填充。

## 3. 脱敏要求（落盘前必须逐项核对）

以下信息**不得以原文形式**落盘到证据材料（记录表、清单、脚本输出归档）：

- 公网/内网 IP 地址、主机名、域名、CDN / Cloudflare / 存储桶标识；
- 账号名、用户名、手机号、Cookie、Session、Token、AccessKey/SecretKey、私钥、证书私钥路径与内容；
- 数据库连接串（含 `postgres://user:password@host:port/db` 形式）、API 密钥、飞书 appSecret / appToken 明文；
- 业务明细数据（人员姓名、证件号、台账记录等）——只读盘点阶段不导出业务明细。

处理规则：

- 脚本内置基础脱敏流（密钥/连接串/私钥指令行替换为 `[REDACTED]`）；**最终归档前由执行人人工复核**，对 IP、域名、账号等做占位化（如 `<PUBLIC_IP_01>`、`<INTERNAL_HOST_01>`、`<ACCOUNT_01>`）。
- 环境变量只采集**键名清单**，不采集值；证书只采集证书元数据（主体/签发者/有效期/序列号/指纹），**绝不读取或导出私钥**。
- 脱敏确认结果逐项记入 `OPS-READONLY-EVIDENCE-RECORD-TEMPLATE.md` 的“脱敏确认”列。

## 4. 目录结构与文件命名

```
ops-readonly-evidence/
├── README.md                                  # 本指南
├── collect-ops-readonly.sh                    # 只读采集脚本（bash，仅向指定 OUTDIR 写证据）
├── checklists/                                # 分领域命令清单（与脚本章节一一对应）
│   ├── 01-os-runtime.md                        # a) OS/内核/时区/Node 运行时
│   ├── 02-storage-system.md                   # b) 磁盘/内存/CPU/挂载/inode/目录权限/安全模块
│   ├── 03-nginx.md                            # c) Nginx 脱敏配置/upstream/location/转发头/WS
│   ├── 04-tls.md                              # d) TLS 证书链/有效期/协议/服务端身份验证
│   ├── 05-services-processes.md                # e) 新旧服务/Worker/定时任务/unit/进程清单
│   ├── 06-systemd-health-firewall.md           # f) systemd/环境变量键名/日志轮转/健康检查/端口/防火墙
│   ├── 07-responsibility.md                   # g) 部署/回滚/值班/联系人模板（指向责任模板）
│   └── 08-legacy-h5-worker.md                 # h) 旧 H5 入口与旧 Feishu Worker 写入路径盘点
├── OPS-READONLY-EVIDENCE-RECORD-TEMPLATE.md   # 逐项证据记录表（编号/命令/SHA256/脱敏/签字）
├── OPS-RESPONSIBILITY-TEMPLATE.md             # 部署/回滚/值班/决策人交接模板（留空待填）
├── scripts/
│   └── static-readonly-check.ps1              # 本机静态只读/禁用命令扫描（不连接任何环境）
└── logs/
    └── static-readonly-check.log              # 静态扫描记录（本机执行，未访问生产）
```

证据文件命名（采集时由脚本自动生成，执行人不得改名覆盖）：

- 命名格式：`<章节编号>-<采集项>.txt`，例如 `01-os-release.txt`、`06-ss-listen.txt`；
- 证书元数据：`04-tls-<domain-placeholder>.txt`；
- 每条记录在记录表中登记：输出文件路径、SHA256、采集时间（UTC）、执行人、脱敏确认。

## 5. 只读命令边界（硬约束）

### 5.1 允许的命令类别

- 系统信息：`uname`、`cat /etc/os-release`、`uptime`、`timedatectl`、`df`、`free`、`top -bn1`、`mount`、`inode` 统计、`ls -ld`、`stat`、`getfacl`、`apparmor_status`/`sestatus`（只读）；
- 运行时：`node -v`、`npm -v`、`pnpm -v`、`command -v`；
- 网关配置：`nginx -T`（输出经过脱敏流）、`nginx -v`、只读查看 include 文件；
- 证书：`openssl s_client`（只读握手，只取证书元数据）、`openssl x509 -noout`；
- 进程/服务：`ps -ef`、`systemctl status/show/cat/list-units/list-timers`（只读）、`crontab -l`、`ls /etc/cron.*`；
- 健康检查：`curl -fsS -m <timeout>` 仅 **GET** 只读端点（`/api/health`、`/api/health/ready`），不提交任何写表单；
- 网络：`ss -ltnp`、`ufw status`（只读）；云安全组/控制台仅只读页面查看或只读 API。

### 5.2 严禁出现的操作（脚本与人工执行均禁止）

| 禁止类别 | 具体命令/动作（不得执行） |
| --- | --- |
| 服务启停/重载 | `systemctl start/stop/restart/reload`、`systemctl daemon-reload`、`service ... restart`、Worker 手动启停、`kill`/`killall`/`pkill` |
| 网关/证书变更 | `nginx -s reload`、`nginx -t` 之外的任何写配置动作、改证书、改监听端口、改 upstream |
| 文件系统写操作 | `sed -i`、`rm`、`mv`、`chmod`、`chown`、`touch`、`tee` 写系统目录、`> /etc/...`、写文件到系统目录 |
| 环境变更 | `export`/修改任何环境变量、修改 EnvironmentFile、安装/卸载软件、切换 Node 版本 |
| 数据变更 | 任何 DDL/DML、迁移执行、回滚脚本执行、飞书数据读写、附件上传/删除 |
| 通道变更 | SSH 登录后的配置改动、防火墙规则增删、安全组规则增删、DNS 变更 |

> 采集输出只允许写入执行人指定的本地证据目录（`OUTDIR`）；脚本启动时会拒绝系统目录作为输出目录。

### 5.3 健康检查口径

- `/api/health` 仅证明进程存活（liveness），**不能**作为数据库就绪证据；
- `/api/health/ready` 内部执行 `SELECT 1`（2s 超时），200 `connected` / 503 `disconnected` 才是 DB 就绪口径；
- 采集时两个端点都记录 HTTP 状态码与响应时间，不记录主机/库名/错误细节。

## 6. 执行流程（交运维照此操作）

1. **准备**：复制本包到受控工作机；确认 `bash` 可用；准备授权目标清单（主机占位名、域名占位清单），不填写真实地址到脚本内。
2. **静态自查**：在本机运行 `scripts/static-readonly-check.ps1`，确认脚本无禁用命令、无硬编码敏感信息；结果见 `logs/static-readonly-check.log`。
3. **授权窗口内执行**：
   - 只读主机场景：设置 `OUTDIR` 指向本地证据目录，按需填写 `DOMAIN_LIST`（域名清单文件，一行一个）与 `HSE_API_BASE_URL`（如 `http://127.0.0.1:3000`，由执行人按目标主机实际只读地址填写），运行 `bash collect-ops-readonly.sh`；
   - 控制台只读场景（备份/PITR/安全组/旧 H5 托管）：按 `checklists/` 对应小节手工只读查看并把结果脱敏后填入记录表；本包不提供任何控制台登录/CLI 写操作脚本。
4. **脱敏复核**：逐条检查输出文件，对 IP/域名/账号做占位化；确认无私钥/Token/连接串明文。
5. **登记与签字**：按 `OPS-READONLY-EVIDENCE-RECORD-TEMPLATE.md` 逐项登记，计算并填写每个证据文件的 SHA256；运维执行人、复核人签字。
6. **交接**：脱敏后的证据包与记录表一并交接给独立验收/发布总指挥；未脱敏材料单独受控留存，不进入公开材料。

## 7. 状态口径与免责边界

- 本包交付时：**生产证据 `NOT_CONFIRMED` / `NOT_RUN`**；生产状态 **`PRODUCTION_NOT_READY`**；是否具备正式生产发布审批条件：**否**。
- 代码通过、静态扫描通过、本机隔离实测通过、模板齐备，均不等于生产准入通过；生产 READY 必须由对应责任方在真实/预发环境取得证据并签字后另行判定。
- 本包不授权任何生产变更；如采集过程中发现需要修复/变更的问题，记入记录表“异常/待办”，转对应阻断项处理，不在只读窗口内顺手修复。
