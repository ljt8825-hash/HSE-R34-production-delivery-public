# GitHub Actions 真实 CI Run / Job / Step 与阻断证据

## 1. 工作流触发条件检查（候选 `e8d3a7ba...`）

| 工作流 | 触发条件 | 是否触发本次候选 | 生产部署风险 |
|---|---|---|---|
| `.github/workflows/ci.yml` | `push` branches `[main, develop]`；`pull_request` target `[main]` | 通过新建草稿 PR #9 触发 | 无部署 Job |
| `.github/workflows/deploy.yml` | `push` branches `[main, master]` + paths | **未触发** | 仅 main/master 路径触发，候选分支无法触发 |
| `.github/workflows/ci-cd.yml` | `push` main/master/develop/`release/**`；`pull_request` target main/master/develop；`workflow_dispatch` | 通过 PR #9 触发 | 部署 Job 在 PR 事件下 skipped；实测 skipped |

- 推送独立分支本身不会触发 `ci.yml`/`ci-cd.yml`（其 `push` 分支白名单不含该分支）。因此创建独立草稿 PR #9（`integration/hse-sprint13-fix06-acceptance02-candidate` → `main`，draft，未合并），仅用于让新候选 SHA 触发 `pull_request` CI。
- 未修改 main；未修改 PR #7；未修改 PR #8 的 head/base/draft，未合并 PR #7/#8。PR #8 正文仍引用旧候选 `fd516a50...`，单独记录，不作为改变 PR 状态的理由。
- PR #9：`https://github.com/ljt8825-hash/HSE/pull/9`，状态 `OPEN/draft`，`mergedAt=null`。

## 2. 真实触发结果

候选 SHA：`e8d3a7ba559744014c5bbf177b50835720be1ed4`；`head_branch=integration/hse-sprint13-fix06-acceptance02-candidate`；事件 `pull_request`；创建时间 `2026-12-30T15:56:22Z`。

| Run ID | Workflow | 状态/结论 | Job 数 | 失败 Job | skipped Job |
|---|---|---|---:|---|---|
| `52785945366` | CI Quality Gate (`ci-quality-gate.yml`) | completed / failure | 7 | 4（均 runner_id=0、steps=0） | 3 |
| `52785945336` | HSE CI/CD Pipeline (`ci-cd.yml`) | completed / failure | 7 | 3（均 runner_id=0、steps=0） | 4（含“部署到服务器”） |
| `52785945353` | HSE CI Pipeline (`ci.yml`) | completed / failure | 4 | 1（runner_id=0、steps=0） | 3 |

### 2.1 Run 52785945366（CI Quality Gate）

| Job ID | Job 名称 | 结论 | runner_id | steps 数 |
|---|---|---|---:|---:|
| 163386570758 | 安全审计 (Audit + Trivy + Secret) | failure | 0 | 0 |
| 163386571159 | 后端 Lint (ESLint) | failure | 0 | 0 |
| 163386571315 | 前端 Lint & Type Check | failure | 0 | 0 |
| 163386647226 | 质量门禁汇总 | failure | 0 | 0 |
| 163386648037 | 前端单元测试 (Vitest) | skipped | — | 0 |
| 163386648414 | Lighthouse 性能基线 | skipped | — | 0 |
| 163386649128 | 后端测试 (Jest + Supertest) | skipped | — | 0 |

### 2.2 Run 52785945336（HSE CI/CD Pipeline）

| Job ID | Job 名称 | 结论 | runner_id | steps 数 |
|---|---|---|---:|---:|
| 163386570826 | 前端 Lint & Type Check | failure | 0 | 0 |
| 163386571269 | 后端测试 (Jest + Supertest) | failure | 0 | 0 |
| 163386641122 | 流水线总结 | failure | 0 | 0 |
| 163386640643 | 前端测试 (Vitest) | skipped | — | 0 |
| 163386643326 | 前端构建 | skipped | — | 0 |
| 163386644361 | Docker 镜像构建 | skipped | — | 0 |
| 163386645340 | 部署到服务器 | skipped | — | 0 |

### 2.3 Run 52785945353（HSE CI Pipeline）

| Job ID | Job 名称 | 结论 | runner_id | steps 数 |
|---|---|---|---:|---:|
| 163386570509 | Lint & Type Check | failure | 0 | 0 |
| 163386642018 | Backend Tests | skipped | — | 0 |
| 163386642441 | Security Scan | skipped | — | 0 |
| 163386643459 | Frontend Build Check | skipped | — | 0 |

## 3. 步骤与原始日志

- 所有失败 Job 的 `steps` 数组均为空数组 `[]`（`steps=0`），没有任何 Step 实际执行。
- 所有失败 Job 的 `runner_id=0`、`runner_name=""`，未分配 Runner。
- 每个失败 Job 的 Check Run Annotation 均为：
  > `The job was not started because recent account payments have failed or your spending limit needs to be increased. Please check the 'Billing & plans' section in your settings`
- 所有失败 Job 的日志下载 API 均返回 HTTP 404 `BlobNotFound`，因为 Job 从未启动，不存在日志 Blob。原始响应保存在 `evidence/ci/log-error-job-*.txt`。
- 原始 API JSON：`evidence/ci/run-*.json`、`evidence/ci/jobs-*.json`、`evidence/ci/annotations-job-*.json`；汇总：`evidence/ci-summary.json`。

## 4. 逐项核验结论

| 检查项 | 结论 |
|---|---|
| 依赖安装 | NOT_EXECUTED（无 Runner、无 Step） |
| 测试（Jest/Supertest/Vitest） | NOT_EXECUTED（Job skipped/未分配 Runner） |
| 前端检查（Lint/Type Check） | NOT_EXECUTED（无 Runner） |
| 安全扫描（Audit/Trivy/Secret） | NOT_EXECUTED（无 Runner） |
| 构建 | NOT_EXECUTED（无 Runner） |
| 生产部署 | NOT_EXECUTED（`deploy.yml` 未触发；`ci-cd.yml` 部署 Job skipped） |

**状态：`GITHUB_ACTIONS_CI=BLOCKED`**。分类：`PLATFORM_BILLING_BLOCKED_NOT_CODE_FAILURE`。不得标记代码测试通过，也不得标记代码失败；需 GitHub 账户侧恢复计费/额度后重新运行并由 ChatGPT 复核真实 Job/Step 结果。
