# 源码基线核验报告（SOURCE-BASELINE-VERIFICATION）

- 任务：HSE-GO-LIVE-ACCELERATION-01 工作线 A —— 完整源码恢复与基线坐标核验
- 执行日期：2027-01-01（Asia/Shanghai）
- 模式：**只读审查**。未修改候选源码、未 git commit、未 git push、未访问生产数据库/生产服务器，未把本机或静态结果写成生产 PASS。
- 配套证据：`evidence/source-review.json`、`PATCHES/`、`TEST-LOGS/source-02-git-coords.txt`。

## 1. 核验对象与固定坐标

| 项 | 任务给定值 | 本地实测值 | 是否一致 |
|---|---|---|---|
| 本地工作树 | `F:\hse-production-acceleration-01\worktrees\go-live-acceleration-01` | 路径存在，为有效 git worktree | 是 |
| 分支 | `integration/hse-go-live-acceleration-01` | `integration/hse-go-live-acceleration-01` | 是 |
| HEAD | `edfbbcf847a766278a59b90e95be9c3955522c43` | `edfbbcf847a766278a59b90e95be9c3955522c43` | 是 |
| Tree | `0ab7979f0b197a3a62d0dd86da96a52eb6d4f5b9` | `0ab7979f0b197a3a62d0dd86da96a52eb6d4f5b9` | 是 |
| Parent | `6b16b47fd60f37a439ec71f79b38190dfc1b981e` | `6b16b47fd60f37a439ec71f79b38190dfc1b981e` | 是 |
| 固定代码基线 | `8370f5c59f39ab80667ddda64691bdde61f75862` | 本地对象存在 | 是 |
| 固定文档基线 | `917cd34771dc063c3ff6d00f5cd906252d3fd2ba` | 本地对象存在 | 是 |
| BIF-02 最终 | `6b16b47fd60f37a439ec71f79b38190dfc1b981e` | 本地对象存在 | 是 |
| HANDOFF-01 候选 | `edfbbcf847a766278a59b90e95be9c3955522c43` | 本地对象存在 | 是 |

- `git status --porcelain`：0 条，工作区干净（退出码 0）。
- 跟踪文件数（`git ls-tree -r --name-only edfbbcf8`）：**9,183**。

### 提交链（8370f5c5..edfbbcf8）

```
edfbbcf8 fix(e2e): isolate BIF-02 cleanup with run-scoped accounts
6b16b47f test(audit): refresh T3 SQL audit snapshot for BIF-02 e2e cleanup SQL
af6d8fed feat(hazard): add browser closure E2E, UI hardening, and test data cleanup
98e2afbe test(personnel-insurance): 冻结任务10写路径用例系统时钟到业务日 2026-08-05
917cd347 docs(hse): add business integration frontend test report
```

- 6b16b47f..edfbbcf8 仅含 **1** 个提交（edfbbcf8）。

## 2. 远端可达性与候选是否已推送（未确认）

- 远端：`github` → `https://github.com/ljt8825-hash/HSE.git`。
- `git ls-remote github integration/hse-go-live-acceleration-01 external-gate-handoff-01` 在 **20 秒**观察窗口内无响应（超时停止）；更早一次前台等待约 120 秒亦未返回。
- **结论：远端是否包含候选分支/提交为 NOT_CONFIRMED。** 依据任务约束，不假设上轮候选已推送，也未做任何 push。

## 3. 完整源码快照

| 项 | 值 |
|---|---|
| 快照路径 | `F:\hse-production-acceleration-01\source-snapshots\HSE-edfbbcf8.tar.gz` |
| 生成命令 | `git archive --format=tar.gz -o <tar.gz> edfbbcf8…`（退出码 0） |
| 字节数 | **130,344,750**（约 124 MiB） |
| SHA256 | `A57A7F9AA55A5E2D526CDA30412A1A73381CA9E98DE61EBD4C097873EF49DFB6` |
| 条目数 | **10,513**（含目录条目） |
| 清单文件 | `F:\hse-production-acceleration-01\source-snapshots\HSE-edfbbcf8.manifest.txt` |

快照来自 `git archive` 对提交 `edfbbcf8` 的导出，非旧版本或报告替代；归档对象仅含跟踪文件（不含 `node_modules` 等未跟踪产物）。

## 4. 补丁导出清单（`F:\HSE-GO-LIVE-ACCELERATION-01\PATCHES\`，UTF-8 无 BOM）

| 文件 | 范围 | 规模（实测） |
|---|---|---|
| `diff-8370f5c55..edfbbcf8_hazard-loop.patch` | 代码基线 8370f5c5 → 候选 edfbbcf8 | 9 文件，+1346 / -39 |
| `diff-6b16b47f..edfbbcf8_handoff01.patch` | BIF-02 6b16b47f → 候选 edfbbcf8 | 3 文件，+179 / -181 |
| `0001-edfbbcf8-handoff01-review.patch` | 单提交 edfbbcf8（含完整 message + 全文 diff） | 32,843 字节 |
| `diff-stat-8370f5c5..edfbbcf8.txt` | 上述范围 diff --stat | — |
| `diff-stat-6b16b47f..edfbbcf8.txt` | 上述范围 diff --stat | — |
| `changed-files-8370f5c5..edfbbcf8.txt` | diff --name-status | — |
| `commit-log-8370f5c5..edfbbcf8.txt` | 提交链 oneline | — |

- BOM 校验：补丁文件首字节为 `d`/`c`，无 `EF BB BF`。

### 变更文件清单（8370f5c5..edfbbcf8）

```
A  docs/business-integration-frontend-01/TEST_REPORT.md
M  server/__tests__/e2e/hazardBusinessLoop.e2e.test.js
M  server/__tests__/personnel-insurance.unit.test.js
M  server/db/audit/t3-schema-compat-audit.json
A  安全看板vben/apps/web-naive/e2e/hazard-business-loop.spec.ts
M  安全看板vben/apps/web-naive/src/views/hazards/__tests__/ac-integration-contract.spec.ts
M  安全看板vben/apps/web-naive/src/views/hazards/__tests__/business-loop-contract.spec.ts
M  安全看板vben/apps/web-naive/src/views/hazards/index.vue
A  安全看板vben/playwright.hazards.config.ts
```

## 5. 核验结论与局限

- 本地 HEAD / Tree / Parent / 分支 / 固定基线对象均与任务给定坐标一致，工作区干净，源码快照已用 `git archive` 导出并留存字节数、SHA256、条目数与清单。
- **未覆盖 / 未执行**：
  - 未运行 Jest、Vitest、Playwright 或任何 PG 集成测试；测试通过/失败状态为 NOT_RUN。
  - 未连接本地隔离库或生产库做只读指纹核对；未做 typecheck / 打包构建验证。
  - 未通读全部 9,183 个跟踪文件，通读范围限于隐患闭环相关链路（见 `CODE-INDEPENDENT-REVIEW.md` 第 1 节）。
  - 远端对象未逐文件回读；候选是否已推送 NOT_CONFIRMED。
- 本报告仅证明“本地基线坐标与源码快照一致”，**不等于代码通过、集成测试通过、生产准入通过或可发布**。生产就绪判定以独立验收、真实环境验证和授权发布为准。
