# WP-D：原 FIX05 Git 基线只读盘点与恢复失败报告

## 1. 要求基线

| 对象 | 要求值 |
| --- | --- |
| FIX05 commit | `7b4c55aaa037c165ccad6d70b7e9db420514bd72` |
| FIX05 Tree | `ea91807738f1cbbc0a9cfdfa5075b49213cb97d2` |
| FIX05 Parent | `6950cdfa8baf3c6f050c1964c3ec14ca4bd77e97` |

## 2. 只读盘点结果

1. 原私有裸库 `D:\hse-r10-r14-parallel-closure-01\repo.git`：不存在；`F:\hse-r10-r14-parallel-closure-01\repo.git` 也不存在。
2. FIX05 工作树 `F:\hse-r35-fix05\worktrees\fix05-mainline\.git` 是 77 字节指针文件，内容为 `gitdir: D:/hse-r10-r14-parallel-closure-01/repo.git/worktrees/fix05-mainline`；目标缺失，工作树无可用对象库。
3. 对以下候选对象库逐一执行只读 `git --git-dir=<repo> cat-file -t <id>`，原 commit/tree/parent 均返回 ABSENT：
   - `F:\hse-sprint07\repo.git`（69 refs）
   - `F:\hse-production-readiness-fix07\code-delivery\HSE-CANDIDATE-FIX07.git`（1 ref）
   - `G:\c04-repos\hse-archive-business.git`（1 ref）
   - `G:\c04-repos\hse-archive-company.git`（1 ref）
   - `G:\c04-repos\hse-docs.git`（1 ref）
   - `G:\c04-repos\HSE.git`（25 refs）
4. `F:\hse-r35-fix05` 仅含 `evidence/`、`release/`、`tmp/`、`worktrees/`，无 `repo.git`；`tmp` 与 `worktrees` 深度≤3 未发现 `.git` 对象库或 `*.git` 目录。
5. 本轮未删除、覆盖、清理或改写任何其他 Git 对象库。

详细记录：`evidence/fix07-git-baseline-recovery-inventory.txt`。

## 3. 恢复结论

- 原 commit/tree/parent **未恢复**；原 FIX05 分支链**未恢复**；无法从原 commit 检出并重放 FIX06/FIX07 补丁。
- 严格保持原 Git 连续性状态：`BLOCKED`。未伪造原 commit 或 Tree，未擅自宣布重建快照等同原 FIX05。
- 当前候选链基于重建快照基线：
  - `bfdfa6c3c525742c522a5d0abee3c291fef24da8`（快照基线，Tree `6775f36fe9feab3e5272709d76b002b505b1c14a`）
  - → `94b27c955e0b5be346988ad1694d0b115ca188bc`（FIX06，Tree `592bbab15847289c2b46955ea7ce5f0ae6037364`）
  - → `68bf66a080ca5021e5188143dceaad9cef2c7d28`（FIX07，Tree `e4cc614967d22f868a7b657e858521c8250bd327`）

## 4. 需项目负责人独立决策

- 若独立验收要求严格原始对象链：需由持有备份/归档的资产保管人提供可验证的 FIX05 对象库，再从其原 commit 重放 FIX06、FIX07 最小补丁并核对文件 SHA256。
- 或由项目负责人/独立验收方明确书面接受重建快照基线及上述提交链；在书面接受前，该事项保持 `BLOCKED`。