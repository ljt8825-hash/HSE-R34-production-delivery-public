# HSE-EXTERNAL-GATE-HANDOFF-01 · 外部生产门禁交接证据包

> **生产状态：`PRODUCTION_NOT_READY` · 技术状态：`PASS_WITH_GAPS` · 是否可进入正式生产发布审批：否**
>
> 本证据包用于让 DBA、运维、业务负责人直接接手解除生产上线阻断项。包内所有 SQL、脚本、清单、模板、手册、决策包及本机测试/合成库验证**均为准备材料，不是生产证据**；全部生产阻断与门禁保持开放。本包不授权任何生产连接、部署、迁移、切流、回滚、重启或外部服务变更。

## 1. 坐标与基线

- 仓库：`ljt8825-hash/HSE`；公开证据仓库：`ljt8825-hash/HSE-R34-production-delivery-public`；公开目标前缀：`Production-Acceleration-01/EXTERNAL-GATE-HANDOFF-01/`。
- 固定代码基线：`8370f5c59f39ab80667ddda64691bdde61f75862`（Tree `393864a39e0ecd09949855c193548c34c0e317dd`）。
- 固定文档基线：`917cd34771dc063c3ff6d00f5cd906252d3fd2ba`（Tree `404bcefe6136c10232e2903aace7cdc4fea45fd5`）。
- BIF-02 最终候选（修正版台账引用）：HEAD `6b16b47fd60f37a439ec71f79b38190dfc1b981e` / Tree `eb101dd687c8b6a92746671901183d98316b359e` / Parent `af6d8fed7ed95cfaa060b8a1b9938565b3fd70bf`。
- 本交接分支：`integration/hse-external-gate-handoff-01`；工作树：`F:\hse-production-acceleration-01\worktrees\external-gate-handoff-01`。
- **本交接最终候选 HEAD：`edfbbcf847a766278a59b90e95be9c3955522c43`**（Tree `0ab7979f0b197a3a62d0dd86da96a52eb6d4f5b9`，Parent `6b16b47f...`）；工作树干净；HSE 业务代码未推送远端。
- 本轮交接增量（`6b16b47f..edfbbcf8`）：3 files changed, +179/-181（2 个 E2E 测试文件 + T3 审计快照）；相对固定代码基线累计（`8370f5c5..edfbbcf8`）：9 files changed, +1346/-39（含固定文档基线 `917cd347` 的文档与 BIF-02 改动）。

## 2. 固定状态与回执

- 最终状态：**COMPLETED — WAITING FOR CHATGPT INDEPENDENT ACCEPTANCE**（本机/交接工作已完成，等待外部责任方回执与独立验收）。
- 技术状态：**PASS_WITH_GAPS**。主要缺口：最终候选完整浏览器 E2E 重跑 `NOT_RUN`（仅 spec 编译 4 tests）；typecheck 229 处既有基线债务；25 项旧测试债务与旧隔离库残留仅记录/未治理；全部生产项未验证。
- 生产状态：**`PRODUCTION_NOT_READY`**；进入正式生产发布审批：否；生产环境零变更。
- 门禁：13 项阻断（B-01~B-13）全部开放（12 硬阻断 B-01~B-12 + B-13 如实披露、不单独阻断最小首发）；G-1~G-7 全部开放；`EVIDENCE_RECEIVED=0`、`INDEPENDENTLY_VERIFIED=0`、`CLOSED=0`。
- 最小 PC 首发（PG-only）不可规避硬门禁 **8 个**：B-01、B-02、B-03、B-04、B-09、B-10、B-11、B-12；条件性 B-05/B-06/B-07/B-08 当前均无签字排除/接受件，按未解除处理。
- 完整系统上线/切流硬门禁 **12 个**：B-01~B-12 全部开放，无条件下豁免。

## 3. 目录导航

| 路径 | 内容 |
| --- | --- |
| `FINAL-INTEGRATION-REPORT.md` | 统一交接与验收报告（含固定格式最终回执、关键问题回答） |
| `analysis/F-UNIQUE-PRODUCTION-GATE-LEDGER.md/.json` | **唯一生产门禁台账**：B-01~B-13、G-1~G-7 状态、责任方、前置、最小解除步骤、验收标准 |
| `analysis/TS-BASELINE-COMPARISON-REPORT.md/.json` | TypeScript 基线 `8370f5c5` vs 最终候选 `edfbbcf8` 对照（229 历史 / 0 新增） |
| `analysis/A-F-CONSISTENCY-VERIFICATION-REPORT.md` | A~F 交付一致性统一核验报告 |
| `evidence/ACCEPTANCE-RECEIPT.json` | 固定字段回执（机器可读） |
| `evidence/ENVIRONMENT-AND-SCOPE.json` | 本机环境、坐标、测试、忽略项与边界 |
| `evidence/CONSISTENCY-CHECK.json` / `logs/consistency-scan.log` | 自动化一致性检查结果 |
| `evidence/SECURITY_SCAN.json` | 公开上传前敏感信息/外部域名扫描与分类 |
| `MANIFEST.json`、`SHA256SUMS` | 文件清单与 SHA256 校验（UTF-8 无 BOM，保留中文路径） |
| `packages/bif02-corrected/` | BIF-02 修正版阻断登记册（md+json）、最短关键路径、文档一致性审查（4 文件） |
| `packages/dba-readonly-evidence/` | DBA 生产 PG 只读采集包：README、7 个 SQL（01~07）、清单、候选结构对照模板、语法验证日志、outputs 占位（12 文件） |
| `packages/ops-readonly-evidence/` | 运维只读采集包：README、采集脚本、8 份检查清单、采集记录/责任模板、静态只读校验脚本与日志（14 文件） |
| `packages/backup-pitr-recovery-drill/` | 备份/PITR/恢复演练手册、前置脚本、5 个模板、静态检查日志（8 文件） |
| `packages/business-owner-decisions/` | 业务负责人决策包与 `DECISION-REGISTER.json`（12 项全部 UNDECIDED，签字栏为空） |
| `logs/` | 本机最终候选测试日志、DBA/运维/备份/业务包日志、并发清理证明、TS 基线日志、一致性扫描日志 |
| `git/`、`patches/` | Git 坐标/日志/Diff/变更清单与本轮交接补丁、相对固定代码基线累计补丁 |
| `scripts/` | 并发清理证明脚本、台账生成脚本、一致性校验脚本、打包与上传校验脚本 |
| `HSE-EXTERNAL-GATE-HANDOFF-01.zip` | 原始 ZIP 打包文件（含本包全部文件与 `MANIFEST.json`、`SECURITY_SCAN.json`；`SHA256SUMS` 校验 ZIP 哈希） |

## 4. 各角色执行指引（均须先获用户单独授权）

### 4.1 DBA（只读窗口）

1. 阅读 `packages/dba-readonly-evidence/README.md` 与 `DBA-READONLY-COLLECTION-CHECKLIST.md`。
2. 使用只读账号（禁用写账号/超级用户）在只读会话中按顺序执行 `sql/01`~`sql/07`（`psql -X -v ON_ERROR_STOP=1 -f`），输出归档到 `outputs/`（该目录在授权前为空）。
3. 对输出脱敏并记录 SHA256、执行人、UTC 时间与 DBA 签字；按 `CANDIDATE-SCHEMA-COMPARISON-TEMPLATE.md` 出具生产 Schema 与候选结构对照结论。
4. 回执到唯一台账对应 B-01/B-02/B-05/B-09 条目；未收到回执前状态不变。

### 4.2 运维（只读窗口）

1. 阅读 `packages/ops-readonly-evidence/README.md`；在受控 Linux 环境先复核 `collect-ops-readonly.sh` 语法（本机 `bash -n` 为 `NOT_RUN`）。
2. 按 `checklists/01`~`08` 逐项执行只读采集：OS/运行时、存储、Nginx、TLS、服务/进程、systemd/健康/防火墙、责任交接、旧 H5/Worker 与写入目标。
3. 采集脚本只向执行人指定 `$OUTDIR` 写证据；环境变量只采键名不采值；证书只采元数据不读私钥；不落盘真实凭据/明文 appToken:tableId。
4. 回执脱敏输出、SHA256 与签字件到台账 B-04/B-06/B-10/B-11 及 G-1。

### 4.3 备份/PITR 与恢复演练（DBA + Ops，另行授权）

1. 阅读 `packages/backup-pitr-recovery-drill/BACKUP-PITR-RECOVERY-DRILL-MANUAL.md`。
2. 只读确认云自动备份策略、PITR/保留期/加密（CB-1~CB-10、PITR-1~7）。
3. 在隔离恢复实例用最近生产备份恢复，完成 R-1~R-9 门禁与 V-1~V-8 核对；签署 RPO/RTO 与 DBA 演练会签模板。
4. 回执到 G-2/B-03；未执行前全部保持 `NOT_CONFIRMED/NOT_RUN`。

### 4.4 业务负责人（签字）

1. 阅读 `packages/business-owner-decisions/BUSINESS-OWNER-DECISION-PACK.md`。
2. 逐项裁定并在 `DECISION-REGISTER.json`（或签字版）填写 D-01~D-12 的决定、签字人、日期与见证人。
3. 重点关注：新旧隐患权威口径与迁移审批（B-05）、旧 H5 停写切换（B-06）、小程序是否纳入首发（B-07）、PG-only 期间 Feishu 副本暂不更新接受件（B-08）、统计与数据范围权限（B-09）、首发范围与验收/批准人（B-12）。
4. 回执到 G-4 / G-7；未签字前全部维持“暂不进入首发/未解除”。

### 4.5 独立验收人与用户（发布总指挥）

1. 在 B-01~B-11 外部证据齐备后，按 `F-UNIQUE-PRODUCTION-GATE-LEDGER.md` 与 `F-SHORTEST-CRITICAL-PATH.md` 复核证据链、权限/密钥边界、生产与隔离证据区分、B-13 债务如实披露。
2. 用户签署正式生产发布批准，明确上线窗口、通知范围、回滚决策人与观察期；批准前不得进行任何生产变更。

## 5. 只读/安全边界声明

- 本机验证与生产证据严格区分：DBA 7/7 SQL exit=0 来自本机隔离合成库 `127.0.0.1:55437/test_bif_02_browser_e2e`（PG17.10）；运维/备份静态检查来自本机 Windows；API E2E/全量 Jest/T3 回归来自本机隔离 PG；均不构成生产验证通过。
- 未 SSH/访问生产服务器、腾讯云/Cloudflare 控制台、生产数据库；未重启/部署/切流/回滚/触发备份恢复/修改 Nginx/证书/环境变量/Worker/定时任务。
- 未修改 main、PR #7、`G:\hse-dashboard`、`D:\WeChatProjects\miniprogram-1`；未安装 Docker/WSL/新依赖；未推送 HSE 业务代码。
- 公开上传前安全扫描结果见 `evidence/SECURITY_SCAN.json`；合成测试凭据与占位测试身份单独分类，无真实密钥、真实个人信息或生产数据。
- 证据上传成功、报告完成、本机 PASS 均不等于 ChatGPT 独立验收通过、生产准入或正式发布批准；生产状态保持 **`PRODUCTION_NOT_READY`**。

## 6. 上传后回读

公开上传后逐文件大小/SHA256 回读结果与公开 commit/tree 记录在本地交付目录 `REMOTE-READBACK-VERIFICATION.md` / `REMOTE-READBACK-VERIFICATION.json`（该两份文件在原始 ZIP 生成后形成，不包含在 ZIP 内）。本包 `SHA256SUMS` 对 ZIP 内所有文件（含 ZIP 本身）进行校验，UTF-8 无 BOM，保留中文路径。
