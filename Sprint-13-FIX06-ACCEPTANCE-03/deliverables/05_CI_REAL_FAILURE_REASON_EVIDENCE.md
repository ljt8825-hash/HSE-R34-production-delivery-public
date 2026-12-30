# ACCEPTANCE-03 GitHub Actions CI 真实失败原因证据

核查对象（任务指定 SHA）：`e8d3a7ba559744014c5bbf177b50835720be1ed4`
原始证据目录：`evidence/ci/`；结构化汇总：`evidence/ci-summary.json`；边界状态：`evidence/ref-*.json`、`evidence/pr-7.json`、`pr-8.json`、`pr-9.json`。

## Run 汇总

| Run ID | Workflow | 状态/结论 | 未跳过 Job | 关键证据 |
|---|---|---|---|---|
| 52785945366 | CI Quality Gate (`ci-quality-gate.yml`) | completed / failure | 4 个失败，其余 skipped | `run-52785945366.json`、`jobs-52785945366.json` |
| 52785945336 | HSE CI/CD Pipeline (`ci-cd.yml`) | completed / failure | 3 个失败，其余 skipped（含部署 skipped） | `run-52785945336.json`、`jobs-52785945336.json` |
| 52785945353 | HSE CI Pipeline (`ci.yml`) | completed / failure | 1 个失败，其余 skipped | `run-52785945353.json`、`jobs-52785945353.json` |

## 失败 Job 明细（全部未分配 Runner、零步骤）

| Job ID | 名称 | conclusion | runner_id | steps |
|---|---|---|---|---|
| 163386570509 | Lint & Type Check | failure | 0 | [] |
| 163386570758 | 安全审计 (Audit + Trivy + Secret) | failure | 0 | [] |
| 163386570826 | 前端 Lint & Type Check | failure | 0 | [] |
| 163386571159 | 后端 Lint (ESLint) | failure | 0 | [] |
| 163386571269 | 后端测试 (Jest + Supertest) | failure | 0 | [] |
| 163386571315 | 前端 Lint & Type Check | failure | 0 | [] |
| 163386641122 | 流水线总结 | failure | 0 | [] |
| 163386647226 | 质量门禁汇总 | failure | 0 | [] |

每个 Job 的 `evidence/ci/annotations-job-<id>.json` 原文均包含：

> The job was not started because recent account payments have failed or your spending limit needs to be increased. Please check the 'Billing & plans' section in your settings

每个 Job 日志端点调用记录在 `evidence/ci/log-error-job-<id>.txt`：`gh: HTTP 404`（Job 未启动，无日志可读）。

## 结论

- 没有任何可运行步骤执行过 Lint、类型检查、Jest、安全扫描或构建；不得声称 CI 代码测试通过。
- 失败原因归属：**GitHub 账户付款失败/支出限额的平台计费阻断**，不是代码/依赖/Lint/测试错误。
- `GITHUB_ACTIONS_CI=BLOCKED`。
- 新候选 SHA `c0f23a1810c6e1326b097c6a7ffd2e263e110936` 查询 `evidence/ci-runs-new-sha.json`：`total_count=0`（未触发新 Run）。
- 未为触发 CI 改动 main、PR #7/#8/#9。
