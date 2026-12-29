# EVIDENCE-INDEX：FIX06 证据索引

> 所有证据均来自本轮实际执行；历史复用证据已在文档中标明，未将模板/历史测试当作生产通过。

## 1. 代码与 Git 证据

| 文件 | 用途 |
| --- | --- |
| `patches/fix06-minimal-code.diff` | FIX06 最小代码差异（`git diff HEAD^ HEAD`，3 文件） |
| `evidence/fix06-head.txt` | 候选 HEAD `94b27c955e0b5be346988ad1694d0b115ca188bc` |
| `evidence/fix06-parent.txt` | 候选 Parent `bfdfa6c3c525742c522a5d0abee3c291fef24da8`（重建快照基线） |
| `evidence/fix06-tree.txt` | 候选 Tree `592bbab15847289c2b46955ea7ce5f0ae6037364` |
| `evidence/fix06-commit-object.txt` | 候选提交 `git log -1 --pretty=fuller` 输出 |
| `evidence/fix06-diff-numstat.txt` | 修改文件及增删行数 |
| `evidence/fix06-diff-name-status.txt` | 修改文件状态清单 |
| `evidence/fix06-diff-raw.txt` | Git raw diff（blob/路径/状态） |
| `evidence/fix06-changed-files-sha256.txt` | 3 个修改/新增文件工作树 SHA256 |
| `evidence/fix06-git-status.txt` | 提交后工作树状态（空=clean） |
| `evidence/fix06-baseline-verification.json` | 原 FIX05 基线要求与重建快照差异记录 |
| `evidence/fix06-env-probe.json` | 环境探针：Windows Git Bash、无 Docker、POSIX 权限不持久 |

## 2. 测试与验证证据

| 文件 | 用途 |
| --- | --- |
| `evidence/fix06-dedicated-test.log` | 专项测试完整日志：45 tests / 43 passed / 0 failed / 2 skipped / exit 0 |
| `evidence/r35-fix06-rollback-secret-safety-tests.log` | 统一验证入口步骤 0f 的相同专项日志 |
| `evidence/validation-summary.json` | R35 统一验证入口结果：整体 FAIL exit 1（步骤 6 因历史文档 finding FAIL，前序含步骤 0f PASS） |
| `evidence/steps.tsv` | 统一验证各步骤状态/退出码 |
| `evidence/fix06-unified-validation.log` | 统一验证入口控制台完整输出 |
| `evidence/precheck-static-summary.json` | 静态 precheck 各项结果（secret_scan FAIL 唯一历史 finding；docker_runtime NOT_RUN；其余 static PASS/NOT_RUN） |
| `evidence/precheck-static-secret-scan.txt` | precheck secret-scan 输出（唯一历史 finding，已脱敏预览） |

## 3. 敏感信息扫描证据

| 文件 | 用途 |
| --- | --- |
| `evidence/fix06-worktree-scan.txt` | 候选工作树全量扫描输出：1 finding（`docs/191副/_index.md:29`，已知历史 OPEN） |
| `evidence/fix06-worktree-scan.json` | 工作树扫描 JSON 报告：scope 7,065 files/72,680,828 bytes，唯一 finding 为历史文档 |
| `evidence/fix06-worktree-scan.log` | 工作树扫描 stderr/stdout 日志 |
| `evidence/fix06-public-package-scan.txt` | 公开交付包扫描：exit 0，No findings |
| `evidence/fix06-public-package-scan.json` | 公开交付包扫描 JSON 报告 |
| `evidence/fix06-public-package-scan.log` | 公开交付包扫描日志 |

## 4. 说明与边界

- `GIT-BASELINE-DISCREPANCY.md` 单独披露原私有 Git 对象库缺失导致无法复现原 FIX05 Tree/commit。
- `ISOLATION-VERIFICATION.md` 中真实 Docker 隔离运行态统一为 `NOT_RUN`；仅 fake stub 逻辑测试通过。
- `FINAL-GATE-BLOCKER-MATRIX.md` 保持生产准入 `BLOCKED`；未关闭事项与责任人见 `EXTERNAL-APPROVAL-REQUESTS.md`。
- `SHA256SUMS.txt` 为公开目录全部文件（不含自身）的 SHA256 清单；ZIP 与解压目录核对结果见本地最终回执/公开上传回读报告。