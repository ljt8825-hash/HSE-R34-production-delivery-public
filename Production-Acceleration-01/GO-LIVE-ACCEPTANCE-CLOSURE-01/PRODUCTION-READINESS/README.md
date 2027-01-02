# PRODUCTION-READINESS · 生产发布准备只读核查材料（任务 F）

> 任务：HSE-GO-LIVE-ACCEPTANCE-CLOSURE-01 · 任务 F（生产发布前风险与部署准备）
> 基线：Round 03 最终候选 `a622f43a5c79b543365ce56ffa913827f7ab2fd4`
> 工作树：`F:\HSE-GO-LIVE-ACCEPTANCE-CLOSURE-01\worktrees\wt-f` · 分支 `fix/ac-01-f-readiness` · Tree `86ac4ce9fc7daa02ba92c77740d551c8db274f39` · Parent `3b8e90b1c14f04ca7e279561bba5ae20341f3e2d` · 工作树干净
> 输出目录：`F:\HSE-GO-LIVE-ACCEPTANCE-CLOSURE-01\working\tasks\f\PRODUCTION-READINESS\`
> 总体状态：**NOT_RUN / NOT_VERIFIED** —— 本目录材料均为发布前准备件；未连接生产网络/生产 PG，未执行任何生产巡检、部署、重启或切流。

## 1. 目录说明

| 文件 | 用途 | 执行形态 | 生产状态 |
|---|---|---|---|
| `01-tencent-pg-readonly-audit.sql` | 腾讯云 PG 只读结构/运行核查（版本、扩展、schema、对象计数与清单、账本、SSL/TLS、角色、复制/归档参数、关键表存在性与行数估算） | 只读 SQL | NOT_RUN / NOT_VERIFIED |
| `02-TLS-CONFIG-CHECKLIST.md` | PG 连接 TLS 模式、CA/主机名/证书链、明文拒绝、轮换与错误码核查清单 | 人工/授权只读核查 | NOT_RUN / NOT_VERIFIED |
| `03-BACKUP-PITR-CHECKLIST.md` | 自动备份、WAL/PITR、保留期、异地副本、加密、恢复权限清单 | 控制台/授权只读 API | NOT_RUN / NOT_VERIFIED |
| `04-RESTORE-DRILL-CHECKLIST.md` | 隔离恢复演练步骤、结构/账本/行数哈希校验、RPO/RTO、清理与授权边界 | 隔离环境演练 | NOT_RUN |
| `05-linux-runtime-audit.sh` | Linux 宿主只读运行态核查（OS/内核、systemd、Node、进程、端口、env 文件权限、日志、磁盘、Nginx 语法、本地健康探测） | bash 只读脚本 | NOT_RUN（本机仅语法检查） |
| `06-nginx-tls-process-checklist.md` | Nginx/HTTPS/TLS/安全头/反代/localhost 绑定/进程运行态清单 | 人工/授权只读核查 | NOT_RUN / NOT_VERIFIED |
| `07-version-ledger-health-checklist.md` | 版本基线、账本兼容、`/api/health`、`/api/health/ready`、fail-closed 与启动门禁清单 | 只读查询 + 隔离演练 | NOT_VERIFIED / NOT_RUN |
| `evidence/production-readiness-manifest.json` | 本目录文件 SHA256、字节数与只读声明清单（不含凭据） | 清单产物 | — |

## 2. 只读安全声明（READ-ONLY CONTRACT）

1. **未改代码、未动工作树**：本任务不修改任何仓库源码、不改动工作树、不安装依赖或工具、不向公开仓库上传。
2. **不接触生产**：未连接生产数据库、未访问生产域名/内网、未读取生产环境变量取值、未读取生产日志正文、未下载生产备份。
3. **SQL 严格只读**：`01-*.sql` 仅 SELECT/SHOW/只读系统视图；不含写命令；不 SELECT 业务行内容，不输出密码、Token、个人信息或角色密码哈希。
4. **脚本只读**：`05-*.sh` 仅只读命令，不 sudo、不提权、不写系统、不改配置、不重启服务；环境文件只查存在性/权限/属主，环境变量只报 SET/UNSET。
5. **清单不越权**：所有需控制台/授权只读 API/隔离演练才能核验的项目，均标 `NOT_VERIFIED / NOT_RUN / BLOCKED`；不在准备件中声称已验证合格。
6. **占位与脱敏**：示例域名、路径、地址均为占位（`example.example`、`127.0.0.1`、`127.0.0.1:3000`）；材料内不含真实凭据、私钥或生产拓扑明细。

## 3. 执行边界（后续如何使用）

- **执行者**：SQL 与脚本由具备只读权限的授权人员在只读账号/只读实例上执行；控制台/API 核查由云账号只读角色完成；恢复演练与故障注入须隔离环境并经审批。
- **允许**：只读查询数据库结构/账本/行数聚合/SSL/参数；只读查看 Nginx 语法、进程态、监听端口、env 文件权限；回环探测健康接口（不携带凭据头）。
- **禁止**：连接生产库执行写操作、迁移、改配置、切流、重启服务、轮换证书；把生产备份恢复回生产；在演练环境接入真实飞书/外部回调；在交付物留存业务明细、密码、Token、CA/证书私钥。

### 状态取值

| 取值 | 含义 |
|---|---|
| `PASS` | 实测通过（本轮生产项无） |
| `FAIL` | 实测不通过（本轮无） |
| `NOT_RUN` | 尚未执行 |
| `NOT_VERIFIED` | 条件受限/无法核验，不能断言合格 |
| `BLOCKED` | 外部授权阻断 |

## 4. 本机准备环境与语法核查结果

| 项 | 结果 | 说明 |
|---|---|---|
| 脚本语法检查（`bash -n`） | **PASS**（exit 0） | Git Bash `GNU bash 5.3.9(1)-release (x86_64-pc-cygwin)`，`C:\Program Files\Git\bin\bash.exe` |
| WSL | **不可用** | `C:\WINDOWS\system32\bash.exe` 为 WSL 桩，本机未安装 Linux 发行版；未使用 WSL bash |
| Node 运行时 | v22.23.2（本机） | 生产镜像/宿主 Node 版本以部署基线为准；本机 Node 运行态不代表生产 |
| SQL/代码静态自审 | **PASS** | 写命令关键词仅出现在注释禁令行；实际语句均为只读查询 |

> `bash -n` 仅校验语法，不等于脚本已在 Linux 运行态执行通过；生产宿主实测状态仍为 `NOT_RUN`。

## 5. 本轮本机实跑证据（隔离/静态，非生产）

| 证据文件 | 内容 | 结果 |
|---|---|---|
| `../logs/01-tls-unit.log` | TLS 策略单元测试 | 1 套件 / 27 测试通过，exit 0 |
| `../logs/02-tls-pg-integration.log` | TLS 本地隔离 PG 集成测试（55438/55440 hostssl） | 1 套件 / 9 测试通过，exit 0 |
| `../logs/03-health-ledger-migration-unit.log` | 健康/账本/迁移静态/治理单元测试 | 6 套件 / 138 测试通过，exit 0 |
| `../logs/04-syntax-checks.log` | `node --check` 10 项 + `bash -n` 11 项 | 全部 exit 0 |

## 6. 未验证缺口汇总（本轮遗留）

- **数据库**：版本/扩展/schema/对象清单/账本/SSL/角色/归档/关键表行数：**NOT_VERIFIED**。
- **TLS（PG 与 Nginx）**：`sslmode`、CA 路径、证书链、主机名、协议套件、有效期：**NOT_VERIFIED**。
- **备份/PITR**：开关、保留期、加密、异地副本、归档区间、RPO/RTO：**NOT_VERIFIED / NOT_RUN**。
- **恢复演练**：隔离实例、恢复、行数哈希比对、RTO 实测：**NOT_RUN**（授权 `BLOCKED`）。
- **Nginx/进程**：反代绑定、安全头、HSTS、Cookie、单一实例/自启/自动拉起：**NOT_VERIFIED**。
- **版本账本/健康门禁**：基线一致性、001/005~014 账本完整与回滚、健康端点实测、fail-closed 启动拒绝/越权拒绝/旁路写入/考核开关：**NOT_VERIFIED / NOT_RUN**。

## 7. 后续回填要求

1. 每项核查回填实测命令、时间、结果与证据位置；未执行项明确标 `NOT_RUN`，不得引用旧测试结果冒充本轮验证。
2. 数据库结论须区分只读实测、重放证据与说明性材料；生产 READY 判定以主执行线独立验收为准，本目录材料不构成上线许可。
3. 最终报告由主执行线统一编号；本目录不改动交付包其他文件。
