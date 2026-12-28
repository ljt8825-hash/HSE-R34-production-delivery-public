# FIX05-SOURCE-VERIFICATION：FIX05 私有提交对象与 82 字节证据核验

## 1. 核验范围与结论

- 本轮通过本地私有裸仓库 `D:\hse-r10-r14-parallel-closure-01\repo.git` 只读核验 FIX05 提交对象；**私有 commit 对象可读取，不是仅凭公开补丁推断**。
- FIX05 代码基线：

| 字段 | 值 |
| --- | --- |
| Commit | `7b4c55aaa037c165ccad6d70b7e9db420514bd72` |
| Parent | `6950cdfa8baf3c6f050c1964c3ec14ca4bd77e97` |
| Tree | `ea91807738f1cbbc0a9cfdfa5075b49213cb97d2` |
| Branch | `integration/hse-r35-fix05-acceptance` |
| Branch tip | `7b4c55aaa037c165ccad6d70b7e9db420514bd72`（与 commit 一致） |
| Object type | `commit` |
| Author | `HSE Delivery <hse-delivery@local>` |
| Author date | `2026-12-28T21:30:41+08:00` |
| Commit date | `2026-12-28T21:57:44+08:00` |
| Subject | `fix(r35-fix05): close TypeScript declaration boundary and reconcile scan evidence` |

- 本轮 `git fsck --full` 仅报既有 dangling 对象，不影响目标提交；完整对象/差异原始输出见 `evidence/fix05-commit-object.txt`、`fix05-tree.txt`、`fix05-parent.txt`、`fix05-branch-tip.txt`、`fix05-diff-raw.txt`。
- 机器可读证据：`evidence/fix05-private-object-verification.json`。

## 2. FIX04 → FIX05 实际差异文件与 SHA256

| 状态 | 文件 | 行变更 | 字节 | SHA256 | Git blob |
| --- | --- | --- | ---: | --- | --- |
| M | `scripts/ci/secret-scan.mjs` | +41/-7 | 33,284 | `a2518f69994e491572ed3ea575ab8cfc4fc6ccf4f63298ad6b0fb537528f93bf` | `7ae10b25e5a692b6c76eb0d14a1a93a875aa97c5` |
| M | `scripts/r35/run-r35-validation.sh` | +2/-0 | 9,673 | `3f352adeb06a4ff41cba34457e2685e0741c849e17d21ad673f53779115a9dba` | `f96378b28cf883341040265020e1f97bc6616501` |
| A | `scripts/r35/test-r35-fix05-scanner.sh` | +194/-0 | 12,640 | `94b1044fa7197a0a010b9e2d6920e6659c0148854953164b6f6e881e9cfc3c5c` | `881cb8c9647d6b41ba32fcfeefccf3ce8d1c6787` |

### 公开补丁一致性

- 公开交付补丁路径（FIX05 公开目录内）：`patches/fix05-full-code-diff.patch`
- 原补丁 SHA256：`de393dcfc98e3d314c74319a13dccac39280b94a761352ff7a6b215c0069d233`
- 本轮在 FIX05 工作树重新执行 `git diff 6950cdf... 7b4c55a...` 生成 `evidence/fix05-recomputed-diff.patch`，SHA256 同为 `de393dcfc98e3d314c74319a13dccac39280b94a761352ff7a6b215c0069d233`。
- 结论：`PATCH_MATCH=true`；公开补丁与私有提交真实 diff 字节一致，但公开仓库中的是脱敏/公开补丁副本，不应被解释为公开仓库持有私有 commit 对象。

## 3. 82 字节历史差异证据链

| 项 | 记录 |
| --- | --- |
| FIX04 原始候选扫描 JSON | 72,650,384 bytes（`F:\hse-r35-fix04\evidence\fix04-candidate-scan.json`） |
| FIX04 旧报告/回执计数 | 72,650,302 bytes |
| 差值 | 82 bytes |
| 已有解释 | FIX04 测试脚本两条反向用例从字面 `run_case` 行改为动态 `T_ALIAS/T_PARAM` 块，173 → 255 bytes（+82） |
| 可见时间线 | FIX04 最终测试脚本 8,130 bytes，mtime `2026-12-28T20:53:12.8728517+08:00`；FIX04 最终扫描 `12:55:17Z`（本地 20:55:17），时间线一致 |
| 限制 | 旧版脚本未进入 Git 或独立归档，无法直接做字节级重算 173→255；不修改历史扫描 JSON、不修改旧报告数字、不伪造复现 |

**82 字节结论：** 来源解释高度可信且与时间线/脚本最终长度一致，但独立字节级复现受限于旧版脚本未归档，标记为 `EVIDENCE_LIMITED_REPRODUCTION`。FIX05 扫描器与测试证据按 FIX05 最终 SHA256 为准；不得用重写历史数字的方式宣称已完全独立复现。

## 4. 本轮是否重跑测试

- 代码基线自 FIX05 验收后未改变（工作树干净，HEAD `7b4c55a...`）。
- 本轮未重复运行 FIX05 全套回归与扫描器专项；复用 FIX05 既有最终证据（详情见 `EVIDENCE-INDEX.md`），并注明“历史证据，对应提交 `7b4c55a...`”。
- 本轮仅执行静态语法检查（见 `EVIDENCE-INDEX.md` 与 `evidence/final-closure-static-checks.log`），14 个 shell `bash -n` 与 7 个 Node `.cjs` `node --check` 全部 exit 0。
- 未发现新的、可复现且影响安全性的实质代码缺陷；未修改已验收代码。