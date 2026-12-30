# 06. 远端分支、提交身份与 GitHub Actions 真实 CI 状态

## 1. 推送结果与远端回读

- 远端：`github` → `https://github.com/ljt8825-hash/HSE.git`（公开证据仓库另为 `HSE-R34-production-delivery-public`）。
- 推送命令：`git push github HEAD:refs/heads/integration/hse-sprint13-fix06-release-candidate`
- 推送输出：`fd516a5..7cc9e53`，退出码 `0`（`logs/git-push-candidate.log`、`logs/remote-fetch-readback.log`）。
- 推送后已 `git fetch` 并回读远端分支引用与 GitHub API：
  - 远端分支 HEAD：`7cc9e5371ee77f7c025e1ca76e8fa9951fbbee10`，与本地一致；
  - 远端 Tree：`e0e491aeade9ffb0131471eb7271313cae0a235e`，与本地一致；
  - 远端 Parent：`fd516a5022561a4b0ae44e742bb1ec54ffa06d5b`，与本地一致；
  - `git diff` 本地与远端候选为 0 文件、0 行差异。
- 证据：`evidence/local-remote-consistency.json`（`headsEqual=true`、`treesEqual=true`、`parentsEqual=true`、`diffFiles=[]`）、`logs/remote-refs.txt`、`logs/remote-commit-api.json`。

## 2. 边界回读

| 对象 | 回读状态 |
|---|---|
| `main` | `dfb6b9c0cab8f48ec5af7d29552f503fd0a15e80`（前序 FIX06 即为此值，未变化） |
| PR #7 | OPEN，`mergedAt=null`，head `a14382ea1bcaf1860001cbd8fee54a3d4522711a`，未更新、未合并 |
| PR #8 | OPEN / draft，`mergedAt=null`，head 自动推进为 `7cc9e5371ee77f7c025e1ca76e8fa9951fbbee10`，`updatedAt=2026-12-30T14:25:33Z`；未合并 |
| 正式生产部署 | 未触发（流水线部署 job 状态 skipped） |

PR #8 URL：`https://github.com/ljt8825-hash/HSE/pull/8`（草稿，仅用于在独立候选分支上触发 CI）。

## 3. GitHub Actions 真实触发结果

推送后在该候选 PR 触发了 3 个 Run（`evidence/gh-actions-runs-initial.json` 及各 `actions-run-*.json`、`actions-run-*-jobs.json`）：

| Run ID | 工作流 | 事件 | 结论 | 阻塞原因 |
|---|---|---|---|---|
| `52769626015` | HSE CI/CD Pipeline | pull_request | failure（未执行） | 所有非 skipped job `runner_id=0`、`steps=[]`；annotation：账户付款失败/额度不足 |
| `52769625876` | HSE CI Pipeline | pull_request | failure（未执行） | 同上 |
| `52769625870` | CI Quality Gate | pull_request | failure（未执行） | 同上 |

### 3.1 各 Job / Step 实际结果

所有失败 job 均满足：`status=completed`、`conclusion=failure`、`runner_id=0`、`steps=[]`（没有任何 step 被启动）；annotation 级别 `failure`，消息原文：

> `The job was not started because recent account payments have failed or your spending limit needs to be increased. Please check the 'Billing & plans' section in your settings`

- Run `52769626015`（HSE CI/CD Pipeline）
  - `163330778963` 后端测试 (Jest + Supertest)：failure，runner 0，steps 0（annotation 计费阻断）
  - `163330779552` 前端 Lint & Type Check：failure，runner 0，steps 0（同上）
  - `163330861205` 流水线总结：failure，runner 0，steps 0（同上）
  - `163330846146` 前端测试、`163330863528` 前端构建、`163330864432` Docker 镜像构建、`163330866183` 部署到服务器：skipped
- Run `52769625876`（HSE CI Pipeline）
  - `163330777900` Lint & Type Check：failure，runner 0，steps 0（计费阻断）
  - `163330847658` Security Scan、`163330847783` Backend Tests、`163330847945` Frontend Build Check：skipped
- Run `52769625870`（CI Quality Gate）
  - `163330778041` 前端 Lint & Type Check：failure，runner 0，steps 0（计费阻断）
  - `163330778346` 安全审计 (Audit + Trivy + Secret)：failure，runner 0，steps 0（同上）
  - `163330778508` 后端 Lint (ESLint)：failure，runner 0，steps 0（同上）
  - `163330853343` 质量门禁汇总：failure，runner 0，steps 0（同上）
  - `163330853940` 后端测试、`163330855082` 前端单元测试、`163330855718` Lighthouse：skipped

### 3.2 原始日志获取

对失败 job 调用 `GET /repos/ljt8825-hash/HSE/actions/jobs/<job_id>/logs`，全部返回 HTTP 404 `BlobNotFound`（日志 blob 不存在，因 job 从未分配 runner）；`fetch_exit=1`。已保存为 `evidence/job-<job_id>-logs.txt`。因此**没有 step 级退出码/测试日志**，无法确认依赖安装、测试、构建、安全检查的任何实际执行结果。

原始 annotation 证据：
- `evidence/actions-failed-job-annotations-summary.json`
- `evidence/checkrun-<job_id>-annotations.json`（8 个失败 job）

## 4. 结论

`GITHUB_ACTIONS_CI=BLOCKED`：阻断来自 GitHub 账户计费/额度状态（外部平台），不是代码、工作流语法或测试失败。本任务未通过跳过测试、降低门槛、伪造日志或绕过平台限制来制造绿色结果。需账户所有者处理 GitHub Billing 后重新触发同一候选分支的 CI，方可取得真实 CI 结论。

补充：本轮新候选涉及新增迁移/脚本/单元测试与快照重生成，已在本地隔离环境完成定向验证（见 04 报告）；但本地验证不等同于 GitHub Actions 真实 CI，最终仍以 Actions 真实结果为准。
