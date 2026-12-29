# Git 基线对象库缺失与快照重建限制说明

## 1. 任务要求的唯一代码基线

| 项目 | 要求值 |
| --- | --- |
| FIX05 commit | `7b4c55aaa037c165ccad6d70b7e9db420514bd72` |
| FIX05 Tree | `ea91807738f1cbbc0a9cfdfa5075b49213cb97d2` |
| FIX05 Parent | `6950cdfa8baf3c6f050c1964c3ec14ca4bd77e97` |
| FIX05 分支 | `integration/hse-r35-fix05-acceptance` |

## 2. 实际发现

1. 执行 `git -C F:\hse-r35-fix05\worktrees\fix05-mainline ...` 报错：

   `fatal: not a git repository: D:/hse-r10-r14-parallel-closure-01/repo.git/worktrees/fix05-mainline`

2. `Test-Path 'D:\hse-r10-r14-parallel-closure-01\repo.git'` 为 `False`，该目录在 D 盘不存在。
3. FIX05 工作树 `F:\hse-r35-fix05\worktrees\fix05-mainline` 文件内容仍完整（复制清单统计 9,222 个文件、229,777,014 bytes；不含有效 `.git` 对象库）。
4. 历史证据 `F:\hse-r35-final-closure-01\evidence\fix05-commit-object.txt` 与 `fix05-private-object-verification.json` 保留了原 commit/tree/parent 元数据，但不能替代缺失的私有对象库完成对象回读。
5. FIX05 三个已公开修改文件的 SHA256 与 `fix05-private-object-verification.json` 中记录一致：

| 文件 | 实际 SHA256 | 与 FIX05 证据一致 |
| --- | --- | --- |
| `scripts/ci/secret-scan.mjs` | `a2518f69994e491572ed3ea575ab8cfc4fc6ccf4f63298ad6b0fb537528f93bf` | 是 |
| `scripts/r35/run-r35-validation.sh` | `3f352adeb06a4ff41cba34457e2685e0741c849e17d21ad673f53779115a9dba` | 是 |
| `scripts/r35/test-r35-fix05-scanner.sh` | `94b1044fa7197a0a010b9e2d6920e6659c0148854953164b6f6e881e9cfc3c5c` | 是 |

## 3. 本轮重建方式与结果

1. 以 FIX05 工作树为源完整复制到 `F:\hse-r35-fix06\worktrees\fix06-mainline`（不复制失效 `.git`）。
2. 初始化新的本地 Git 仓库，`core.autocrlf=false`、`core.filemode=false`，执行 `git add -A`。
3. 计算快照 Tree：`6775f36fe9feab3e5272709d76b002b505b1c14a`；与要求 Tree `ea91807738f1cbbc0a9cfdfa5075b49213cb97d2` **不一致**。
4. 差异原因未被证实地完全归因；可能包括跨平台文件模式（原 Linux 对象库可能记录可执行位，而 Windows 新索引默认无 exec 位）、`.gitignore` 排除项或平台文件元数据规范化差异。原始对象库缺失，无法逐项对照原 Tree 验证，故不伪造原始 Tree/commit。
5. 创建重建快照基线提交：`bfdfa6c3c525742c522a5d0abee3c291fef24da8`（Tree `6775...`，无原 Parent，因为原对象链不可用）。
6. 在候选分支 `integration/hse-r35-fix06-rollback-secret-safety` 上以该快照基线为 Parent 提交 FIX06 代码修改：
   - HEAD：`94b27c955e0b5be346988ad1694d0b115ca188bc`
   - Parent：`bfdfa6c3c525742c522a5d0abee3c291fef24da8`
   - Tree：`592bbab15847289c2b46955ea7ce5f0ae6037364`

## 4. 影响与处置要求

- 本轮候选代码差异、专项测试和扫描证据均可基于重建仓库独立复核：`git diff HEAD^ HEAD` 仅包含 3 个 FIX06 文件（`deploy/rollback.sh`、`scripts/r35/run-r35-validation.sh`、`scripts/r35/test-r35-fix06-rollback-safety.sh`）。
- **但 Git 提交链连续性存在证据缺口**：候选 Parent 不是原 FIX05 `7b4c55aa...`，不能声称“已在 FIX05 原始提交对象上直接提交”。
- 在独立验收前如需严格原始提交链，必须由持有原私有对象库的人员恢复 `D:\hse-r10-r14-parallel-closure-01\repo.git`（或提供可用备份/等价对象库），再基于 FIX05 原提交重放本轮最小补丁并核验。
- 该限制已作为独立事项记录于上线阻断矩阵，未用任何方式伪造原 Tree/commit 一致性。