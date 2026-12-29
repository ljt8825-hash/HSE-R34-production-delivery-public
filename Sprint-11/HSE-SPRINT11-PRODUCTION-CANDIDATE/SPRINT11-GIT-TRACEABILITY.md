# Sprint-11 Git 可追溯性核验报告（SPRINT11-GIT-TRACEABILITY）

- 核验日期：2026-12-29（Asia/Shanghai）
- 状态：`PASS`（Sprint-10 历史对象已可追溯；Sprint-11 候选分支坐标见文末）
- 生产环境：未连接、未变更

## 一、Sprint-10 基线坐标重核（不假定有效，逐项以本地 Git 对象库实测）

| 项目 | 任务书声明值 | 实测值 | 结论 |
|---|---|---|---|
| 分支 | `integration/hse-sprint10-production-candidate` | 本地/远端均存在 | 一致 |
| HEAD（基线提交） | `1353ed5d26668764ac5c6f1ac0a938bb7f4fd849` | `1353ed5d26668764ac5c6f1ac0a938bb7f4fd849` | 一致 |
| Tree | `0f82645c7e3a9712715c0591630b03bdaa986ea0` | `0f82645c7e3a9712715c0591630b03bdaa986ea0` | 一致 |
| Parent | `52b0b51c78251c0b06f448355f9d40e2106c90e3` | `52b0b51c78251c0b06f448355f9d40e2106c90e3` | 一致 |
| 提交统计 | 18 文件 / 249 insertions / 49 deletions | 18 files changed, 249 insertions(+), 49 deletions(-) | 一致 |
| 提交标题 | — | `fix(sprint10): close test DB port gaps and subject schema/rbac defects` | — |
| 提交作者/时间 | — | `Wave2 Local Agent <wave2-local@local.invalid>` / 2026-12-29 13:45:32 +0800 | — |

### 1.1 补丁与提交对应关系（ZIP 内 patches → 原始 Tree）

- 补丁文件：`F:\hse-sprint10\release\HSE-SPRINT10-PRODUCTION-CANDIDATE\patches\sprint10-code.patch`（18 个 `diff --git` 段落，文件列表与 1353ed5d 变更集逐项一致）
- 实测：在临时 worktree（detached at `52b0b51c78251c0b06f448355f9d40e2106c90e3`）执行 `git apply sprint10-code.patch`，`git write-tree` 得到
  `0f82645c7e3a9712715c0591630b03bdaa986ea0`，与声明 Tree **完全一致**。
- 结论：ZIP 内补丁与 Sprint-10 提交 `1353ed5d` 的内容严格对应，**不是**“补丁重建候选”；原始提交对象存在且可验证。

### 1.2 连续性核验（Sprint-08 → Sprint-09 → Sprint-10）

| 层级 | 提交 | Tree | Parent |
|---|---|---|---|
| Sprint-08 基线 | `ffc18173aedfd73a5518cda8969eae74e06c4185` | `2700d163310d00408e10dc0f117333106d7b5e35` | `69d1bfc10a0234c0df5f4021c9e970f543839fd4` |
| Sprint-09 基线 | `52b0b51c78251c0b06f448355f9d40e2106c90e3` | `6008d82e1be0724841004f7081e6c0ffbde5db66` | `ffc18173aedfd73a5518cda8969eae74e06c4185` |
| Sprint-10 声明 HEAD | `1353ed5d26668764ac5c6f1ac0a938bb7f4fd849` | `0f82645c7e3a9712715c0591630b03bdaa986ea0` | `52b0b51c78251c0b06f448355f9d40e2106c90e3` |

Tree 与 Parent 逐级衔接，无断裂。

### 1.3 Sprint-10 提交仅存在本地的问题与修复（ChatGPT 独立核验发现）

- 核验发现：Sprint-10 期间 Git 对象仅存在于本地裸仓库 `F:\hse-sprint07\repo.git`；GitHub 仓库 `ljt8825-hash/HSE` 中 `1353ed5d...` 与分支 `integration/hse-sprint10-production-candidate` 均不可读（`gh api` 返回 422/404）。
- 修复动作（不改写历史、不重建提交）：使用**原始 Git 对象**从本地裸仓库推送独立候选分支：
  `git push github refs/heads/integration/hse-sprint10-production-candidate:refs/heads/integration/hse-sprint10-production-candidate`（非 force，远端原无此分支，仅新增）。
- 推送后远端核验：
  - 分支 `refs/heads/integration/hse-sprint10-production-candidate` = `32f581b8ad9e33f25ba941eea20cefd477b3868c`
  - `gh api repos/ljt8825-hash/HSE/git/commits/1353ed5d...` → 可读，Tree=`0f82645c...`，Parent=`52b0b51c...`
  - `gh api repos/ljt8825-hash/HSE/git/commits/797b607...` → 可读，Tree=`94c16ed2a7a6e8fa1929688823c921160fbf3ce8`，Parent=`fbbf639c...`
  - `refs/heads/main` 仍为 `dfb6b9c0cab8f48ec5af7d29552f503fd0a15e80`（未变）
  - PR #7 仍为 `OPEN`（base=`main`，head=`feat/pr7-five-core-lines-acceptance-2026-12-08`，mergeCommit=null），未修改/未合并。

### 1.4 Sprint-10 分支在 Sprint-11 启动窗口内的推进（必须如实记录）

Sprint-10 声明基线 `1353ed5d` 是 Sprint-10 报告生成时刻的 HEAD；在 Sprint-11 启动时，该分支已被 Sprint-10 后续修复继续推进（同一 Sprint-10 线，非 Sprint-11 变更）：

| 顺序 | 提交 | Tree | Parent | 说明 |
|---|---|---|---|---|
| 1 | `1353ed5` | `0f82645c...` | `52b0b51c...` | 声明基线 |
| 2 | `2664b62` | `6bbef64e...` | `1353ed5` | fix(sprint10): close real hazard and accident schema gaps found by isolated PG E2E |
| 3 | `fbbf639` | `1355cd31...` | `2664b62` + `33374a5` | merge(fixup02): managed void / migration state protection |
| 4 | `797b607` | `94c16ed2...` | `fbbf639` | chore(sprint10): regenerate t3 schema compatibility audit |
| 5 | `bfa9046` | `63ab30c8...` | `797b607` + `f2d731e` | merge(fixup03): CLI target safety closure |
| 6 | `32f581b` | `e9743593...` | `bfa9046` | chore(sprint10): refresh t3 audit after fixup03 CLI test merge |

- Sprint-11 初始工作树建立在 `797b607`（Sprint-10 分支当时的 tip）。
- 随后检测到分支又推进至 `32f581b`，已用 `--no-ff` 合并同步到 Sprint-11 候选分支（merge commit `b34725f`，Tree 与 `32f581b` 相同=`e9743593f1178a16850dad955fc2a4c8156e54d7`），**不丢失 Sprint-10 后续修复，不改写历史**。
- 结论：Sprint-10 分支所有对象（含 `1353ed5d`）已在 `ljt8825-hash/HSE` 可追溯；Sprint-11 候选分支以 `32f581b` 内容为最终基线。

## 二、边界声明

- 未修改 `main`；未修改/合并 PR #7；未覆盖 Sprint-09/10 历史证据与公开证据；
- 公开仓库 `ljt8825-hash/HSE-R34-production-delivery-public` 的 Sprint-10 公开证据提交 `3812e13c1bc97e8474aa8c0334ace69f29de391e` 经 `gh api` 核验仍可读（消息 `Add HSE Sprint-10 production candidate evidence ...`），未改动。

## 三、Sprint-11 候选分支坐标（已回填，2026-12-29 17:00 +08:00 核验）

| 项目 | 值 |
|---|---|
| 候选分支（本地裸仓库 `F:\hse-sprint07\repo.git` 与 GitHub `ljt8825-hash/HSE`） | `integration/hse-sprint11-production-candidate` |
| 最终 HEAD | `14f7a4c6fc54cc1d67bf9cc3b1259b250f5fb919` |
| 最终 Tree | `aff69807edd39e8b39105a4085055752ff08d93f` |
| 最终 Parent | `5153ff69ce08e08ec636fe6f524b28551b67924b` |
| 最终提交标题 | `chore(sprint11): regenerate t3 schema compatibility audit after sprint11 migrations and gate scripts` |
| 基线同步提交 | `b34725fa1b3232ee0b76e157d38d3b4259a6450f`（Tree=`e9743593f1178a16850dad955fc2a4c8156e54d7`，Parent=`797b607` + `32f581b`，`--no-ff` 合并 Sprint-10 tip） |
| 相对 Sprint-10 tip（`32f581b`）差异 | 8 files changed, 595 insertions(+), 2 deletions(−)：2 个候选 SQL（`server/sql/pending-approval/20261229_accident_aux_tables.sql`、`rollback/20261229_accident_aux_tables_rollback.sql`，+156）、5 个门禁脚本（`deploy/tests/sprint11/*.cjs`，+435）、`server/db/audit/t3-schema-compat-audit.json`（重生成） |
| mainline worktree | `F:\hse-sprint11\worktrees\sprint11-mainline`，`git status --short` 为空（0 行） |

提交链（第一父链）：`32f581b` →（merge `b34725f`）→（merge `2788fc0` ← WP-A `e045735`）→（merge `5153ff6` ← WP-E `295b211`）→ `14f7a4c`。

### 3.1 GitHub 远端推送方式（如实记录）

- 直接 `git push github ...` 两次尝试均失败：① `RPC failed; curl 52 Empty reply from server`；② `Failed to connect to github.com port 443 after 21076 ms`（日志 `F:\hse-sprint11\logs\push-sprint11-branch.log`）。为不阻断交付，改用 **GitHub Git Data API（gh api）** 按本地原始对象逐块重建并创建分支引用（脚本 `F:\hse-sprint11\tools\push-sprint11-via-gh-api.cjs`，日志 `F:\hse-sprint11\logs\push-sprint11-gh-api.json`）：
  - 依次创建 6 个提交的 blob→tree→commit（`b34725f`、`e045735`、`295b211`、`2788fc0`、`5153ff6`、`14f7a4c`），每个提交的返回 SHA 与本地 SHA **逐一相等**（tree、parent、author/committer、message 完全一致；共创建 10 个 blob、5 个 tree）。
  - `POST /repos/ljt8825-hash/HSE/git/refs` 创建 `refs/heads/integration/hse-sprint11-production-candidate` = `14f7a4c6fc54cc1d67bf9cc3b1259b250f5fb919`。
  - 附注：首次脚本尝试因作者名解析错误产生了一个**未被任何引用指向**的悬空对象 `ca010e3f80658a2f89543ee7045fa7ee5066a677`（消息/树/父提交与 `b34725f` 相同，仅 author 字段名带前缀），修正后重建出与本地一致的 `b34725f`；未删除/未改写任何既有历史，该对象不被分支引用、不进入交付。
- 远端核验（`gh api`，写入 `evidence/git-traceability/remote-sprint11-verify.txt`）：
  - `refs/heads/integration/hse-sprint11-production-candidate` = `14f7a4c6fc54cc1d67bf9cc3b1259b250f5fb919`
  - `git/commits/14f7a4c`：Tree=`aff69807edd39e8b39105a4085055752ff08d93f`，Parent=`5153ff69ce08e08ec636fe6f524b28551b67924b`，message 与本地一致
  - `refs/heads/main` = `dfb6b9c0cab8f48ec5af7d29552f503fd0a15e80`（未变）；PR #7 状态 `open`、`merged=false`（未修改/未合并）

## 四、证据索引

- `F:\hse-sprint11\evidence\git-traceability\git-coordinates.txt`
- `F:\hse-sprint11\evidence\git-traceability\remote-refs.txt`
- `F:\hse-sprint11\logs\push-sprint10-branch.log`
- `F:\hse-sprint11\deliverables\` 下交付包 ZIP 与 `SHA256SUMS`