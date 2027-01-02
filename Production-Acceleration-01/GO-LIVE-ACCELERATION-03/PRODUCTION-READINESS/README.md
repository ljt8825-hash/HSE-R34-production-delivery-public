# PRODUCTION-READINESS · 生产发布准备只读核查材料

> 任务：HSE-GO-LIVE-ACCELERATION-03 · 第三轮交付包 · 生产发布准备只读核查 SQL / 清单 / Linux 只读核查脚本
> 生成位置：`F:\HSE-GO-LIVE-ACCELERATION-03\PRODUCTION-READINESS\`
> 生成时间基线：2027-01-02（Asia/Shanghai）
> 总体状态：**NOT_RUN / NOT_VERIFIED** —— 本目录全部材料均为发布前准备件，未连接生产网络、未连接生产数据库、未执行任何生产巡检。

## 1. 目录说明

本目录用于在不修改源码、不接触生产的前提下，固化生产发布前的只读核查口径：数据库结构/运行态核查 SQL、TLS/备份/PITR/恢复演练/Nginx/版本账本健康等核查清单，以及一个可在 Linux 宿主上执行的只读运行态核查脚本。

| 文件 | 用途 | 执行形态 | 生产状态 |
|---|---|---|---|
| `01-tencent-pg-readonly-audit.sql` | 腾讯云 PostgreSQL 只读结构/运行核查（版本、扩展、schema、对象计数与清单、迁移账本、SSL/TLS、角色、复制/归档参数、关键表存在性与行数聚合） | 只读 SQL（SELECT/SHOW/只读系统视图） | NOT_RUN / NOT_VERIFIED |
| `02-TLS-CONFIG-CHECKLIST.md` | PG 连接 TLS 模式（require/verify-ca/verify-full）、CA/主机名/证书链、明文拒绝、轮换与错误码核查清单 | 人工/授权只读核查 | NOT_RUN / NOT_VERIFIED |
| `03-BACKUP-PITR-CHECKLIST.md` | 自动备份、WAL/PITR、保留期、异地副本、加密、恢复权限核查清单 | 腾讯云控制台/授权只读 API | NOT_RUN / NOT_VERIFIED |
| `04-RESTORE-DRILL-CHECKLIST.md` | 隔离恢复演练步骤、结构/账本/行数哈希校验、RPO/RTO、清理与授权边界 | 隔离环境演练 | NOT_RUN |
| `05-linux-runtime-audit.sh` | Linux 宿主只读运行态核查（OS/内核、systemd、Node、进程、端口、环境文件权限、日志、磁盘、Nginx 语法测试、本地健康探测） | bash 只读脚本 | NOT_RUN（本机仅做语法检查） |
| `06-nginx-tls-process-checklist.md` | Nginx/HTTPS/TLS/安全头/反代/localhost 绑定/进程运行态核查清单 | 人工/授权只读核查 | NOT_RUN / NOT_VERIFIED |
| `07-version-ledger-health-checklist.md` | 版本基线、迁移账本 011~014 兼容、`/api/health`、`/api/health/ready`、fail-closed 503 与启动门禁核查清单 | 只读查询 + 隔离演练 | NOT_RUN / NOT_VERIFIED |
| `evidence/production-readiness-manifest.json` | 本目录文件 SHA256、字节数与只读声明清单（不含凭据） | 清单产物 | — |

## 2. 只读安全声明（READ-ONLY CONTRACT）

1. **未改代码、未动工作树**：本任务不修改任何仓库源码、不改动工作树、不安装依赖或工具、不向公开仓库上传。
2. **不接触生产**：未连接生产数据库、未访问生产域名/内网、未读取生产环境变量取值、未读取生产日志正文、未下载生产备份。
3. **SQL 严格只读**：`01-*.sql` 仅含 SELECT / SHOW / 只读系统视图；不含 INSERT/UPDATE/DELETE/DDL/GRANT/REVOKE 等写命令；不 SELECT 业务行内容，不输出密码、Token、个人信息或角色密码哈希。
4. **脚本只读**：`05-*.sh` 仅使用只读命令，不 sudo、不提权、不写系统、不改配置、不重启服务；环境文件只查存在性/权限/属主，环境变量只报 SET/UNSET。
5. **清单不越权**：所有需控制台、授权只读 API、隔离演练才能核验的项目，均标注 `NOT_VERIFIED / NOT_RUN / BLOCKED`；不在准备件中声称已验证合格。
6. **占位与脱敏**：示例域名、路径、地址均为占位（`example.example`、`127.0.0.1`）；材料内不含任何真实凭据、私钥或生产拓扑明细。

## 3. 执行边界（后续如何使用这些材料）

### 3.1 谁可以执行

- SQL 与脚本：由具备**只读权限**的授权人员，在只读账号/只读实例上执行。
- 控制台/API 核查：由具备云账号只读权限的运维/安环角色完成。
- 恢复演练与故障注入：必须在隔离环境、经变更审批后执行。

### 3.2 允许的动作（发布前）

- 只读查询数据库结构、账本、行数聚合、SSL/参数概览。
- 只读查看 Nginx 配置语法、进程态、监听端口、环境文件权限。
- 回环探测健康接口（不携带凭据头）。

### 3.3 禁止的动作（本轮及未授权前）

- 连接生产库执行写操作、迁移、改配置、切流、重启服务、轮换证书。
- 把生产备份恢复回生产库；在演练环境接入真实飞书/外部回调。
- 在交付物中留存业务明细、密码、Token、CA/证书私钥。

### 3.4 状态取值约定

| 取值 | 含义 |
|---|---|
| `PASS` | 实测通过（本轮无） |
| `FAIL` | 实测不通过（本轮无） |
| `NOT_RUN` | 尚未执行 |
| `NOT_VERIFIED` | 条件受限/无法核验，不能断言合格 |
| `BLOCKED` | 外部授权阻断 |

## 4. 本机准备环境与语法核查结果

| 项 | 结果 | 说明 |
|---|---|---|
| 脚本语法检查（`bash -n`） | **PASS** | 使用 Git Bash `C:\Program Files\Git\bin\bash.exe`，GNU bash 5.3.9(1)-release (x86_64-pc-cygwin)；`bash -n 05-linux-runtime-audit.sh` 退出码 0，输出 `SYNTAX_OK` |
| WSL | **不可用** | `C:\WINDOWS\system32\bash.exe` 为 WSL 桩，本机未安装任何 Linux 发行版；故未使用 WSL bash 执行脚本，脚本目标运行环境为 Linux 宿主 |
| 本机 Node/PG/Nginx | 未在本目录范围内探测 | 生产运行态以 Linux 宿主只读脚本核查结果为准 |
| SQL 静态自审 | **PASS** | 仅注释行出现写命令关键词；实际语句均为只读查询 |

> 说明：`bash -n` 仅校验语法，不等于脚本已在 Linux 运行态执行通过；生产宿主实测状态仍为 `NOT_RUN`。

## 5. 未验证缺口汇总（本轮全部遗留）

- **数据库**：版本/扩展/schema/对象清单/账本/SSL/角色/复制归档参数/关键表行数：**NOT_VERIFIED**（未连接生产库）。
- **TLS（PG 与 Nginx）**：`sslmode`、CA 路径、证书链、主机名校验、协议版本、密码套件、证书有效期：**NOT_VERIFIED**。
- **备份与 PITR**：自动备份开关/频率/保留期/加密/异地副本、WAL 归档区间、RPO/RTO：**NOT_VERIFIED / NOT_RUN**。
- **恢复演练**：隔离实例、备份恢复、结构/账本/行数哈希比对、RPO/RTO 实测：**NOT_RUN**（授权 `BLOCKED`）。
- **Nginx/进程**：反代 localhost 绑定、安全头、HSTS、Cookie 属性、单一实例、自启与自动拉起、运行账号：**NOT_VERIFIED**。
- **版本账本/健康门禁**：发布基线一致性、011~014 账本完整与回滚、健康端点实测、fail-closed 启动拒绝、越权拒绝、旁路写入与考核开关：**NOT_VERIFIED / NOT_RUN**。
- **环境边界**：生产 strict fail-closed 503、错误配置启动失败、空库可装配：需隔离演练，**NOT_RUN**。

## 6. 后续回填要求（进入验收报告前）

1. 每项核查回填实测命令、时间、结果与证据位置；未执行项明确标注 `NOT_RUN`，不得引用旧测试结果冒充本轮验证。
2. 数据库相关结论须区分只读实测证据、重放证据与说明性材料；生产 READY 判定以主执行线独立验收为准，本目录材料不构成上线许可。
3. 最终报告由主执行线统一编号；本目录不改动交付包其他文件。
