# WP-A：GitHub 候选版本与 CI 门禁审计

- 任务：`HSE-UNIFIED-PRODUCTION-READINESS-01`
- 核查时间：2026-12-31（UTC+8）
- 核查方式：重新调用 GitHub REST API（`gh api`），未修改 GitHub 上任何分支、PR、工作流或账户设置。
- 原始证据：`evidence/WP-A-github-api-raw.log`、`evidence/WP-A-old-sha-e8d-annotations.log`。

## 1. 已核实的远端事实（VERIFIED）

| 对象 | 远端实际值 |
|---|---|
| `main` HEAD | `dfb6b9c0cab8f48ec5af7d29552f503fd0a15e80` |
| `main` Tree | `057f4a001cf6209aed81671f2a63c669b79b2068` |
| `main` 提交时间/标题 | 2026-12-26T11:27:17Z；`docs(hse): add R16-R18 parallel closure and final readiness reports` |
| 候选分支 | `integration/hse-sprint13-fix06-acceptance03-candidate` |
| 候选 HEAD | `c0f23a1810c6e1326b097c6a7ffd2e263e110936` |
| 候选 Tree | `98041dd049d26f68fed89d508515a4e2f65b984c` |
| 候选 Parent | `e8d3a7ba559744014c5bbf177b50835720be1ed4` |
| 候选提交时间 | 2026-12-30T22:23:23Z |
| PR #7 | open / draft / unmerged；base `main`；head `feat/pr7-five-core-lines-acceptance-2026-12-08` @ `a14382ea1bcaf1860001cbd8fee54a3d4522711a` |
| PR #8 | open / draft / unmerged；base `main`；head `integration/hse-sprint13-fix06-release-candidate` @ `7cc9e5371ee77f7c025e1ca76e8fa9951fbbee10` |
| PR #9 | open / draft / unmerged；base `main`；head `integration/hse-sprint13-fix06-acceptance02-candidate` @ `e8d3a7ba559744014c5bbf177b50835720be1ed4` |

说明：PR #9 的 head 仍是旧 `e8d3a7ba`，不是当前候选 `c0f23a18`。没有修改 PR #7/#8/#9，也没有创建新 PR。

候选相对固定基线的 GitHub Compare：

- https://github.com/ljt8825-hash/HSE/compare/dfb6b9c0cab8f48ec5af7d29552f503fd0a15e80...c0f23a1810c6e1326b097c6a7ffd2e263e110936
- 本地同源统计：`172` 个提交、`546` 个文件变化、`186848` 行新增、`3997` 行删除。
- 解读：候选不是相对 `main` 的单一小补丁，而是跨越 172 个提交的大范围发布候选。合并/上线风险不能只按 FIX06 单点评估；需要完整发布验收和数据库兼容性核查。

## 2. 当前候选 SHA 的 Actions 状态（VERIFIED）

对 `head_sha=c0f23a1810c6e1326b097c6a7ffd2e263e110936` 查询：

```json
{"runs":[],"total_count":0}
```

结论：**当前候选 SHA 没有任何 Actions Run，CI 状态为 `NOT_TRIGGERED`，不能写成 PASS，也不能写成 skipped 通过。**

近期可见 Run 仍属于旧 SHA：

| Run | SHA | 工作流 | 结论 |
|---|---|---|---|
| 52785945366 | `e8d3a7ba` | CI Quality Gate | failure |
| 52785945336 | `e8d3a7ba` | HSE CI Pipeline | failure |
| 52785945353 | `e8d3a7ba` | HSE CI/CD Pipeline | failure |
| 52769626015 / 52769625876 / 52769625870 | `7cc9e537` | 三条工作流 | failure |
| 52741735738 / 52741735684 / 52741735667 | `fd516a50` | 三条工作流 | failure |

## 3. 当前候选未触发 CI 的真实原因（基于固定基线工作树 workflow 文件）

以下为基线 `dfb6b9c0` 工作树 `.github/workflows/` 的真实触发配置：

| 工作流 | push 分支 | pull_request 分支 | 其他触发 |
|---|---|---|---|
| `ci-cd.yml`（HSE CI/CD Pipeline） | `main`、`master`、`develop`、`release/**`，并有 paths 过滤 | `main`、`master`、`develop` | `workflow_dispatch` |
| `ci-quality-gate.yml` | `[main, develop]` | `[main]` | 无 |
| `ci.yml`（HSE CI Pipeline） | `[main, develop]` | `[main]` | 无 |
| `deploy.yml` | `[main, master]`，并有 paths 过滤 | 无 | 无 |
| `docker-build.yml` | `[main]` 和 tag `v*` | 无 | 无 |
| `security-scan.yml` | 无 | 无 | 每周一 schedule、`workflow_dispatch` |

候选分支 `integration/hse-sprint13-fix06-acceptance03-candidate`：

1. 不在上述任何 `push.branches` 中；
2. 没有任何指向它的 PR，因此不会触发 `pull_request`；
3. 所以 `c0f23a18` 的 `total_count=0`。

**原因分类：workflow 未触发 / workflow 触发配置与分支不匹配，不是当前 SHA 的代码、依赖、Lint、类型检查或测试失败，也不是已证实的当前 SHA runner 故障。**

## 4. 旧 SHA 的账户计费阻断（只作历史事实，不外推到当前 SHA）

重新读取 Run `52785945366`、`52785945336`、`52785945353` 的 Job 及 check-run annotation，原因为：

> The job was not started because recent account payments have failed or your spending limit needs to be increased. Please check the 'Billing & plans' section in your settings

同时部分 Job 为 `skipped`。这只证明旧 SHA `e8d3a7ba` 在 2026-12-30 触发时被 GitHub 账户计费/额度阻断；**不能证明 `c0f23a18` 代码测试通过，也不能证明它将来触发时一定被同样阻断**。当前 SHA 的准确状态是：

```
GITHUB_ACTIONS_CI = NOT_TRIGGERED / CI_BLOCKED_BY_WORKFLOW_FILTER
```

## 5. 最短 CI 恢复方案（需项目所有者授权，本轮未执行）

| 方案 | 操作 | 需要权限 | 成本/风险 | 是否可自动部署生产 |
|---|---|---|---|---|
| A（推荐，风险最小） | 对候选分支手动执行 `ci-cd.yml` 的 `workflow_dispatch`，`deploy_enabled=false`、`environment=staging` | GitHub 仓库 Actions 写权限；若账户计费阻断未解除，还需项目所有者处理 Billing & plans | GitHub Actions 分钟数；该 workflow 含后端/前端测试与构建；`deploy` / `docker-build` 有 `deploy_enabled` 或 push 条件保护，但仍须人工确认输入 | 否（`workflow_dispatch && inputs.deploy_enabled` 为部署条件；保持 false） |
| B | 从 `c0f23a18` 新建一个**新的**草稿 PR 指向 `main`（不触碰 #7/#8/#9），让 `pull_request` 工作流触发 | 仓库写权限；需明确允许新建 PR | 会公开候选 PR；触发三条工作流；PR 本身不会部署生产 | 否 |

前置条件与外部阻断：

- 项目所有者先检查 GitHub 账户 `Billing & plans`，确认历史 “recent account payments have failed / spending limit” 是否仍然存在；
- 若仍存在，任何新触发都可能继续得到同类 annotation，必须记录为 `CI_BLOCKED`，不得伪造 PASS；
- 本轮没有修改工作流，没有修改 PR，没有触发 Actions，没有执行任何账户付费操作。

## 6. WP-A 结论

- 固定基线、候选 SHA/Tree/Parent、PR #7/#8/#9 已重新核实；
- 当前候选 `c0f23a18` 没有任何 Actions Run，未触发原因已定位为 workflow 分支/PR 触发条件，不是当前 SHA 测试结论；
- 旧 SHA 的 billing annotation 有原始证据，但只属于旧 SHA；
- 当前 CI 不能满足发布门禁，最短恢复路径是经授权后执行 `ci-cd.yml workflow_dispatch`（`deploy_enabled=false`）或新建独立草稿 PR，并先确认账户计费状态。

```
WP-A_STATUS = COMPLETED_FOR_AUDIT
GITHUB_ACTIONS_CI_FOR_CURRENT_SHA = NOT_TRIGGERED / CI_BLOCKED_BY_WORKFLOW_FILTER
GITHUB_ACTIONS_CI = CI_BLOCKED
```
