# 02 GitHub Actions 真实 CI 验证报告（FIX06 收口）

## 1. 触发方式与触发条件检查

候选分支已推送到远端，但 `ci.yml` / `ci-quality-gate.yml` 的 push 触发仅限 `main/develop`，`ci-cd.yml` 的 push 仅限 `main/master/develop/release/**`，`deploy.yml` 仅限 `main/master` push；因此候选分支直接 push 不会触发 workflow，也不会触发任何生产部署。

按任务授权创建独立草稿 PR #8（base `main`、head `integration/hse-sprint13-fix06-release-candidate`，不修改 PR #7、不合并），由 `pull_request` 事件触发：
- `.github/workflows/ci.yml` → `HSE CI Pipeline`（Run 52741735738）
- `.github/workflows/ci-quality-gate.yml` → `CI Quality Gate`（Run 52741735684）
- `.github/workflows/ci-cd.yml` → `HSE CI/CD Pipeline`（Run 52741735667）

未触发：
- `.github/workflows/deploy.yml`：仅 push `main/master`，PR 不触发；
- `.github/workflows/docker-build.yml`：仅 push main / tags；
- `.github/workflows/security-scan.yml`：仅 schedule / workflow_dispatch。

触发隔离确认：
- `ci-cd.yml` 的 deploy job `if` 为 `github.event_name == 'push' || (workflow_dispatch && inputs.deploy_enabled)`；PR 事件为 false，实际 Run 52741735667 的“部署到服务器”Job（163236448115）状态为 `skipped`。
- 没有手动执行 `workflow_dispatch`，没有生产环境部署或生产变更。

## 2. 真实 Run 与 Job/Step 结果

`head_sha=fd516a5022561a4b0ae44e742bb1ec54ffa06d5b`，`event=pull_request`，`run_attempt=1`。原始数据：`evidence/actions/run-*.json`、`jobs-*.json`、`annotations-*.json`、`logs-*.err`、`closure-actions-summary.json`。

| Run ID | Workflow | 状态 | 结论 | Job |
|---:|---|---|---|---|
| 52741735667 | HSE CI/CD Pipeline | completed | failure | 见下 |
| 52741735684 | CI Quality Gate | completed | failure | 见下 |
| 52741735738 | HSE CI Pipeline | completed | failure | 见下 |

### Run 52741735667 — HSE CI/CD Pipeline

| Job ID | Job 名称 | 状态 | 结论 | Step 数 |
|---:|---|---|---|---:|
| 163236372823 | 前端 Lint & Type Check | completed | failure | 0 |
| 163236373229 | 后端测试 (Jest + Supertest) | completed | failure | 0 |
| 163236444774 | 流水线总结 | completed | failure | 0 |
| 163236445347 | 前端测试 (Vitest) | completed | skipped | 0 |
| 163236446901 | 前端构建 | completed | skipped | 0 |
| 163236447120 | Docker 镜像构建 | completed | skipped | 0 |
| 163236448115 | 部署到服务器 | completed | skipped | 0 |

### Run 52741735684 — CI Quality Gate

| Job ID | Job 名称 | 状态 | 结论 | Step 数 |
|---:|---|---|---|---:|
| 163236374153 | 安全审计 (Audit + Trivy + Secret) | completed | failure | 0 |
| 163236374229 | 后端 Lint (ESLint) | completed | failure | 0 |
| 163236374231 | 前端 Lint & Type Check | completed | failure | 0 |
| 163236446366 | 前端单元测试 (Vitest) | completed | skipped | 0 |
| 163236447652 | 质量门禁汇总 | completed | failure | 0 |
| 163236448134 | Lighthouse 性能基线 | completed | skipped | 0 |
| 163236448832 | 后端测试 (Jest + Supertest) | completed | skipped | 0 |

### Run 52741735738 — HSE CI Pipeline

| Job ID | Job 名称 | 状态 | 结论 | Step 数 |
|---:|---|---|---|---:|
| 163236373110 | Lint & Type Check | completed | failure | 0 |
| 163236450345 | Security Scan | completed | skipped | 0 |
| 163236451138 | Frontend Build Check | completed | skipped | 0 |
| 163236451162 | Backend Tests | completed | skipped | 0 |

### 失败根因（平台证据）

所有 failure job 的 `runner_id=0`、`runner_name=""`、`steps=[]`，未分配 runner，未执行任何 step。Check-run annotation 原文（已保存到 `evidence/actions/annotations-<jobId>.json`）：

> `The job was not started because recent account payments have failed or your spending limit needs to be increased. Please check the 'Billing & plans' section in your settings`

- 仓库 `ljt8825-hash/HSE` 为 private，当前账号 Actions 免费额度/付款状态触发平台限制；
- `GET /repos/.../actions/jobs/<jobId>/logs` 返回 HTTP 404（没有 step 运行，自然无日志）；
- 因此依赖安装、Lint、测试、构建、安全检查均**未实际执行**；不能提供 step 退出码，也不能判定为代码测试通过或失败。
- 本轮未跳过测试、未降低门槛、未改 workflow 造假；未将平台失败标为 PASS。

## 3. Workflow YAML 解析状态

- FIX05 的 startup failure 已在 FIX06 修复：本次三个 workflow 均实际加载并生成 Run（Run 名称分别为 `HSE CI/CD Pipeline`、`CI Quality Gate`、`HSE CI Pipeline`）及各自 jobs，不再是无 job/step 的解析失败。
- 使用 actionlint v1.7.7 对候选 `.github/workflows/` 全部 6 个 YAML 重新检查：**exit 0**（日志 `logs/closure-actionlint.log`、`logs/closure-actionlint.exit`）。
- 本轮未修改候选提交、未修改任何 workflow 文件。

## 4. 最终判定与解除阻断条件

- `GITHUB_ACTIONS_CI=BLOCKED`
- 分类：**GitHub 平台/账号计费外部阻断**，不是 YAML 解析失败，也不是代码/依赖/测试/构建步骤失败（这些步骤没有运行）。
- 解除阻断所需最小外部动作（不需要改代码）：
  1. 账号所有者处理 GitHub Billing & plans 中付款失败或提高 Actions spending limit；或
  2. 为私有仓库配置可用的 self-hosted runner；或
  3. 在具备 Actions 额度的账号/公开仓库上复跑同一 commit 同一 PR 事件。
- 计费恢复后，重新运行 PR #8 的 3 个 workflow 即可取得真实 step 日志；在此之前不能宣布 CI PASS。
