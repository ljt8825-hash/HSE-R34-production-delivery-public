# WP-F 当前候选 SHA 的 CI 状态与恢复方案

## 1. 远端实际状态（本轮重新查询，非引用历史回执）

查询时间：2026-12-31（UTC+8）。仓库：`ljt8825-hash/HSE`。

| 对象 | 实际状态 |
|---|---|
| `main` | `dfb6b9c0cab8f48ec5af7d29552f503fd0a15e80` |
| 候选分支 `integration/hse-sprint13-fix06-acceptance03-candidate` | `c0f23a1810c6e1326b097c6a7ffd2e263e110936`（与固定输入一致） |
| PR #7 | OPEN，未合并；head `feat/pr7-five-core-lines-acceptance-2026-12-08` @ `a14382ea1bcaf1860001cbd8fee54a3d4522711a`，updatedAt `2026-12-09T01:32:19Z` |
| PR #8 | OPEN draft，未合并；head `integration/hse-sprint13-fix06-release-candidate` @ `7cc9e5371ee77f7c025e1ca76e8fa9951fbbee10`，updatedAt `2026-12-30T14:25:33Z` |
| PR #9 | OPEN draft，未合并；head `integration/hse-sprint13-fix06-acceptance02-candidate` @ `e8d3a7ba559744014c5bbf177b50835720be1ed4`，updatedAt `2026-12-30T15:56:19Z` |
| 当前候选 SHA 的 Actions Run | **0 个**（`actions/runs?head_sha=c0f23a...` 返回空） |
| 当前仓库启用 workflows | `ci-cd.yml`、`ci-quality-gate.yml`、`ci.yml`、`deploy.yml`、`docker-build.yml`、`security-scan.yml` |

## 2. 为什么当前候选 SHA 没有触发 CI

按触发条件逐项区分：

1. **workflow 未触发（主因）**：
   - `ci-cd.yml` 的 `push` 仅匹配 `main/master/develop/release/**`；候选分支 `integration/hse-sprint13-fix06-acceptance03-candidate` 不匹配。
   - `ci-quality-gate.yml`、`ci.yml` 的 `push` 仅 `main/develop`；`deploy.yml` 仅 `main/master`。
   - 候选分支没有关联 PR，因此 `pull_request` 触发也不成立。
   - 结论：**不是路径过滤导致**（`ci-cd.yml` 的 paths 覆盖 `server/**` 等），而是**分支过滤 + 无 PR + 未手动 dispatch**。
2. workflow 配置/路径过滤：候选分支本身不在触发分支内，故未进入 paths 判定；若手动 dispatch，`ci-cd.yml` 支持 `workflow_dispatch`。
3. GitHub 账户计费/额度：**存在账户级阻断证据，但属于历史 PR #9 run**。PR #9 的 run `52785945353` 的 job `163386570509` 注解为：`The job was not started because recent account payments have failed or your spending limit needs to be increased. Please check the 'Billing & plans' section in your settings`。该注解对应 `e8d3a7ba...`，**不能直接套用到 `c0f23a18...`**（后者根本没有 run），但说明账号当前很可能仍无法启动 runner。
4. runner/平台故障：未验证；若账户账单阻断未解除，即使 dispatch 也会在 job 启动阶段失败。
5. 真实代码测试失败：当前 SHA 无 run，无法判定；不得写成代码测试通过或失败。

## 3. `workflow_dispatch` 是否安全（不部署生产）

`ci-cd.yml` 检查结论：

- 输入 `deploy_enabled`：`type: boolean`，**默认 `false`**；`environment` 默认 `staging`。
- `docker-build` job 条件：`github.event_name == 'push' || (github.event_name == 'workflow_dispatch' && inputs.deploy_enabled)` → 手动 dispatch 且 `deploy_enabled=false` 时 **skip**。
- `deploy` job 条件：`(push && main/master) || (workflow_dispatch && inputs.deploy_enabled)` → `deploy_enabled=false` 时 **skip**；只有 `deploy_enabled=true` 才可能触发 SSH 部署。
- 因此，`workflow_dispatch` + `deploy_enabled=false` 不会执行 `appleboy/ssh-action` 生产部署；但会运行 frontend/backend/test/build 前置 job，可能消耗 Actions 分钟数。
- 本轮**没有执行**任何 `workflow_dispatch`，避免在账户计费阻断未明时产生付费/失败任务；未修改 workflow、未创建 PR。

## 4. 最短恢复方案

### 方案 A（推荐，先解决外部条件）

1. 由项目所有者在 GitHub `Settings → Billing & plans` 解除账户支付失败/提高 spending limit（这是唯一能解除 runner 启动失败的外部动作，DeepSeek 无权代操作、不执行付费）。
2. 若 GitHub 免费额度可用且所有者确认可安全消耗 minutes：手动触发仅验证、不部署：

```bash
gh workflow run ci-cd.yml \
  --repo ljt8825-hash/HSE \
  --ref integration/hse-sprint13-fix06-acceptance03-candidate \
  -f environment=staging \
  -f deploy_enabled=false
```

3. 触发后核对：run 的 `event=workflow_dispatch`、`head_sha=c0f23a...`、`docker-build=skipped`、`deploy=skipped`；记录真实 run URL、job 结论与失败日志。
4. 若账户账单未恢复：保留 `CI_NOT_TRIGGERED` / `EXTERNAL_APPROVAL_REQUIRED`，不反复触发、不创建 PR。

### 方案 B（不推荐，仅供审批）

若所有者明确批准并确认由新候选分支开 PR，可创建指向 main 的 DRAFT PR 触发 pull_request CI；会新增 PR 并消耗 Actions 资源，本轮未做。

## 5. 需要的权限、成本与风险

| 项 | 说明 |
|---|---|
| 需要权限 | GitHub 仓库 Actions 写权限（触发 workflow） + 所有者账单/额度处理权限 |
| 成本 | GitHub Actions minutes（公开仓库通常免费；私有仓库按账户套餐/额度计费，以 GitHub 账单为准）；本轮未产生新 Actions 费用 |
| 风险 | 账单未解除时 run 立即失败；后端测试可能因基线既有测试/环境失败；不得设置 `deploy_enabled=true` |

## 6. 本地 CI 与 GitHub Actions CI 记录分离

- 本地：API 36/36、ACC03 14/14、ACC02 26/26、迁移演练 9/9、小程序静态 10/10；Jest 167/169 suites（详见 WP-C）。这些是本地证据，不等同 GitHub Actions CI 通过。
- GitHub Actions：当前候选 SHA `CI_NOT_TRIGGERED`，账户存在 billing 阻断证据，未触发。
