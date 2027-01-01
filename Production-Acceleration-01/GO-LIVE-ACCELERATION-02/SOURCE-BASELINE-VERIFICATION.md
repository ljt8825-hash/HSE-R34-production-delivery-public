# SOURCE-BASELINE-VERIFICATION.md · HSE-GO-LIVE-ACCELERATION-02

- 核验时间：2027-01-01
- 本轮新工作树：`F:\hse-production-acceleration-02\worktrees\go-live-acceleration-02`
- 本轮新分支：`integration/hse-go-live-acceleration-02`
- 原始日志：`TEST-LOGS\source-01-git-coords.txt`

## 1. 固定坐标核验（只读 git 实测）

| 项目 | 要求值 | 实测值 | 结果 |
| --- | --- | --- | --- |
| 分支 | `integration/hse-go-live-acceleration-02` | 同名新分支，从 `b4422d8f` 创建 | PASS |
| 本轮起点 HEAD | `b4422d8fef0c00e9e7fdf834f29614f6736ce2f3`（GO-LIVE-ACCELERATION-01 最终候选） | `b4422d8fef0c00e9e7fdf834f29614f6736ce2f3` | PASS |
| HEAD Tree | `1c1753404fca90b31c47bc1a53114f228c0a356e` | `1c1753404fca90b31c47bc1a53114f228c0a356e` | PASS |
| HEAD Parent | `edfbbcf847a766278a59b90e95be9c3955522c43`（HANDOFF-01） | `edfbbcf847a766278a59b90e95be9c3955522c43` | PASS |
| 工作树初始状态 | 干净 | `git status --short` 0 条 | PASS |
| 跟踪文件数 | — | 9,183 | 记录 |

## 2. 固定对象本地存在性

以下提交对象全部在本地 Git 对象库真实存在（`git cat-file -t` = commit）：

| 标识 | Commit | Tree | Parent |
| --- | --- | --- | --- |
| 固定代码基线 | `8370f5c59f39ab80667ddda64691bdde61f75862` | `393864a39e0ecd09949855c193548c34c0e317dd` | `093b92a183bd9fcb93539f1bd8487f8f407f5db7` |
| BIF-02 最终 | `6b16b47fd60f37a439ec71f79b38190dfc1b981e` | `eb101dd687c8b6a92746671901183d98316b359e` | `af6d8fed7ed95cfaa060b8a1b9938565b3fd70bf` |
| HANDOFF-01 候选 | `edfbbcf847a766278a59b90e95be9c3955522c43` | `0ab7979f0b197a3a62d0dd86da96a52eb6d4f5b9` | `6b16b47fd60f37a439ec71f79b38190dfc1b981e` |
| GO-LIVE-ACCELERATION-01 最终候选（本轮起点） | `b4422d8fef0c00e9e7fdf834f29614f6736ce2f3` | `1c1753404fca90b31c47bc1a53114f228c0a356e` | `edfbbcf847a766278a59b90e95be9c3955522c43` |

- 上轮公开证据提交 `d1de382b40a3c43b0ec5e9e133abff4e3d6f0a2e` 仅作证据链引用，不作为代码基线。
- 未用旧版本或报告代替本轮候选；本轮所有修改只发生在 `integration/hse-go-live-acceleration-02` 与对应新工作树。
- 未修改 HSE `main`、未合并 PR #7、未推送 HSE 业务仓库；上轮交付目录 `F:\HSE-GO-LIVE-ACCELERATION-01` 保持只读不覆盖。

## 3. 依赖与环境复用

- `server\node_modules`、`安全看板vben\node_modules`、`安全看板vben\apps\web-naive\node_modules` 通过 NTFS Junction 指向上一轮既有工作树依赖，未安装新依赖、未安装 Docker/WSL。
- 本机隔离 PostgreSQL 17.10（127.0.0.1:55437，trust）沿用既有 `F:\hse-local-test\pgdata`；本轮各测试只用独立合成库/独立 RUN_ID，不清理其他任务数据。
- 本轮起点的产品/运行时代码、数据库脚本、部署材料与上轮最终候选 `b4422d8f` 完全一致；本轮改动与测试绑定最终新 HEAD，详见 `FINAL-REPORT.md`、`PATCHES\` 与 `TEST-LOGS\`。

## 4. 结论

**PASS**：本轮基线真实存在、坐标与任务书完全匹配、工作树初始干净；可在此基础上开展 A~F 工作线并形成新的统一候选。
