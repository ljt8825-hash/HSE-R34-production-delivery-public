# HSE-PREPRODUCTION-FIX07 证据包索引

**最终状态：`COMPLETED — WAITING FOR CHATGPT INDEPENDENT ACCEPTANCE`**  
**生产变更授权：无；本轮未连接生产、未部署生产、未修改生产配置、未切流、未合并 main。**

本目录是 FIX07 多任务合并攻坚（发布安全、Linux 隔离预发真实演练、生产上线阻断收敛、首批上线范围与最短路径）的解压后完整证据目录；原始交付 ZIP 与其同级。

---

## 1. 必交文档

| 文件 | 内容 |
|---|---|
| `FIX07-EXECUTIVE-SUMMARY.md` | FIX07 独立交付报告：任务 A/B/C/D 完成情况、最终状态表、测试结果、代码/文档/证据交付、阻断摘要、风险与停止条件 |
| `RELEASE-TREE-SECURITY-VERIFICATION.md` | 发布树安全验证报告：A1 符号链接逃逸逐跳解析与 40 项攻击测试、A2 敏感文件文件名+权限+内容三重拦截与误报处理、A3 前端 `VITE_` 变量风险与边界、权限矩阵修复前后对比、失败日志保留 |
| `LINUX-PREPROD-REAL-REHEARSAL.md` | Linux 隔离预发真实演练报告：Windows/WSL 只读盘点、Ubuntu Base 22.04.5 WSL2 导入、真实 systemd PID1、PG 14.25 Server、Node v22.23.2、Express 候选 release 部署、权限、stop/start/restart、kill -9 恢复、真实登录与 PG 写入、二次发布、回滚、整发行版重启持久化、失败修复记录、Nginx/TLS NOT_RUN 边界 |
| `PRODUCTION-GO-LIVE-BLOCKER-REGISTER.md` | 生产上线阻断总表：C1 PostgreSQL、C2 旧 H5/Cloudflare Worker、C3 微信小程序、C4 飞书、C5 COS、C6 域名/TLS/备份/运维、C7 分类，逐项事实/已有证据/缺失证据/影响/办法/责任/是否阻断首批/最短路径；含双底座架构核验 |
| `FIRST-RELEASE-SCOPE-AND-SHORTEST-PATH.md` | 首批上线范围和最短发布路径：逐模块三类判定、依赖链与并行项、四类工作区分、最乐观/正常/保守路径与最大不确定因素（不编造日期） |
| `REMAINING-EXTERNAL-AUTHORIZATION-LIST.md` | 剩余外部授权清单：找谁、提供什么最小权限/资源、为什么、授权后能完成什么、是否阻断首批；给管理员的一句话说明 |
| `ROLLBACK-AND-INCIDENT-RESPONSE-PLAN.md` | 回滚和故障处置方案：回滚前提、触发条件、release/DB/Nginx/旧 H5/Worker/安全事件处置、回滚后验证、复盘；预发已验证与生产未验证边界 |

## 2. 代码与提交材料

| 文件 | 内容 |
|---|---|
| `FIX07-COMMIT-METADATA.txt` | 固定基线 FIX06 commit/tree/parent、本地重建同树基线、本地 worktree commit、远端代码候选分支 Commit/Tree/Parent、文档分支说明 |
| `FIX07-CHANGED-FILES.txt` | 修改文件清单（仅新增 `deploy/fix07/*` 12 文件）及修改原因/风险/回退 |
| `FIX07-SOURCE-CHANGES-STAT.txt` | Diff 统计 |
| `FIX07-SOURCE-CHANGES.patch` | 完整源码变更补丁 |

远端代码候选：
- 分支：`integration/hse-preproduction-fix07-release-tree-security`
- Commit：`bdc974286d7094c6077af02dc6d0d12b7ffb590a`
- Tree：`0a1b67b3562bde70b63887b54c431bd8157ff362`
- Parent：`98bf0d918af2926e4e4d24ffb885eb864eed3e16`

## 3. 原始日志与机器可读结果

- `logs/wsl-rehearsal/rehearsal-run.log` — WSL2 预发全链路演练原始输出（健康/就绪、真实登录、stop/start/restart、kill -9、ubuntu 只读、PG 持久化、二次发布、回滚）
- `logs/wsl-rehearsal/post-reboot-verification.log` — 整发行版重启后新 WSL 会话持久化核验
- `logs/wsl-rehearsal/01-deployment-state.txt` — 部署初始状态（PID1/systemd/failed unit/服务用户/current 链接/权限/环境文件模式）
- `logs/wsl-rehearsal/security-and-validator.log` — 最终真实 root + 非 root 安全测试 40/40 PASS、模板校验 44/44 PASS、候选扫描 exit 0
- `logs/wsl-rehearsal/security-report/*.json` — 每个攻击/回归用例独立机器可读报告（含伪造私钥、云密钥、DB 口令、symlink 攻击、权限等）
- `logs/wsl-rehearsal/scan-result/*.json` — 最终候选 release（1754 文件）敏感扫描 0 findings、软链扫描 0 违例
- `logs/wsl-rehearsal/deploy-apply-attempt1.log`、`attempt2.log`、`attempt3.log` — 保留部署失败→修复→成功全过程
- `logs/wsl-rehearsal/security-test-attempt1-fail.log`、`security-test-attempt2-fail-candidate-fp.log` — 保留安全测试失败与误报校准日志
- `logs/wsl-rehearsal/deploy-security-report/postinstall-secrets-scan-attempt1.json` — 保留 postinstall 依赖 README 误报拦截原始报告
- `logs/wsl-rehearsal/release-src-scan*.json/log` — 早期候选误报扫描记录（2/6 findings 阶段）与最终通过对比
- `logs/wsl-rehearsal/deploy-second-release.log`、`rollback-to-first.log`、`permission-test.log`、`validate-templates.json`、`journal-tail-before-rollback.txt`、`health-initial.json`
- `logs/wsl-environment/*.log` — WSL2 rootfs 下载/导入、apt、systemd 检查、Node 安装校验、PG 检查/初始化、迁移、管理员引导、release 源同步
- `logs/vm-preliminary-security/` — 早期云 VM 预发安全测试过程日志与最终 38/40 阶段报告（仅过程参考；最终以 WSL2 40/40 为准）；不含最终生产结论
- `logs/upload-code-branch-fix07.log` — 代码分支 Git Data API 上传与回读日志
- `logs/fix07-feishu-audit.stderr` — 飞书静态审计 stderr（0 字节）
- `evidence/code-branch-remote-fix07.json` — 代码分支远端 commit/tree/parent 与 12 文件回读结果
- `evidence/fix07-feishu-direct-write-audit.json` — FIX07 重跑飞书直写静态审计（34 findings，production_ready=false，含 cutover_blockers）

## 4. 清单与核验文件

- `SHA256SUMS` — 本目录初始文件（除自身、`FILE_SIZES`、`REMOTE_VERIFY.json` 与 ZIP 外）的 SHA256 清单
- `FILE_SIZES` — 本目录初始文件大小清单
- `REMOTE_VERIFY.json` — 公开证据仓库上传后逐文件回读核验结果（含 `verified/mismatch/missing` 统计、远端 commit/tree、ZIP 大小与 SHA256、自我回读复核）；该文件自引用，验证完成后单独上传，不包含在初始交付 ZIP 中

> 公开证据仓库：`ljt8825-hash/HSE-R34-production-delivery-public`，目录 `HSE-PREPRODUCTION-FIX07/`。上传后最终 main commit 与逐文件核验信息以 `REMOTE_VERIFY.json` 及根目录 `REMOTE_VERIFY.md` 为准。

## 5. 关键结论速览

| 项目 | 状态 |
|---|---|
| 基线核验 | PASS |
| 发布树安全闭环（A） | PASS（40/40 安全测试；44/44 模板校验；1754 文件 0 findings） |
| 运行账号代码只读 | PASS（真实 ubuntu 写/删/新建 DENIED；读 OK） |
| Linux 隔离预发真实演练（B） | PASS（WSL2 真实 systemd + PG 14.25 + Node22 + Express 全链路、回滚、重启持久化） |
| 生产上线阻断收敛（C） | PASS（产出阻断总表；外部项未包装为 PASS） |
| 首批范围与最短路径（D） | PASS |
| 双底座架构核验 | PASS_WITH_GAPS |
| 生产变更 | 无（NOT_TOUCHED） |
| 生产就绪 | NOT_READY；GO_LIVE_DECISION=NO_GO（待独立验收与外部授权） |

## 6. 复验提示（本机隔离预发）

- WSL2 发行版：`hse-fix07`；vhdx `F:\hse-preproduction-fix07\wsl\hse-fix07\ext4.vhdx`；测试库 `test_hse_fix07_preprod`（127.0.0.1:55440）。
- 预发服务 `hse-production.service` 以 `ubuntu` 运行，发布 release `/opt/hse-production/releases/fix07-candidate-wsl-20270102`，`current` root:root 链接；数据 `/var/lib/hse-production/{uploads,attachments,logs}` 为 `ubuntu:ubuntu 0750`。
- 预发凭据/令牌仅存隔离 WSL root-only 文件，未进入本证据包；复验勿将真实生产密钥写入 WSL 或仓库。
- 生产未触碰，任何生产部署/迁移/切流需另立审批变更单。
