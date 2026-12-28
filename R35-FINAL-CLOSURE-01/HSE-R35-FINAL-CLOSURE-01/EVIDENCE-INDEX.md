# EVIDENCE-INDEX：HSE-R35-FINAL-CLOSURE-01 证据索引

> 所有本地路径为生成环境绝对路径，仅供核验；公开包内仅保留脱敏文本/JSON/静态证据副本，不包含私有业务源码、生产数据、凭据或疑似凭据明文。上传完成不等于 ChatGPT 验收通过。

## 1. 历史证据（已有，非本轮生产执行）

| 证据 | 路径 | 说明/关键值 | 分类 |
| --- | --- | --- | --- |
| FIX05 公开补丁 | `F:\hse-r35-fix05\evidence\fix05-full-code-diff.patch` | SHA256 `de393dcfc98e3d314c74319a13dccac39280b94a761352ff7a6b215c0069d233` | 历史，已复核 |
| FIX05 候选扫描摘要 | `F:\hse-r35-fix05\evidence\fix05-candidate-scan-summary.json` | FIX05 最终扫描 findings=1（`docs/191副/_index.md:29`），统一入口 FAIL exit 1；详细结果复用既有 FIX05 验收证据 | 历史，已复核引用 |
| FIX05 扫描器 SHA256 | `F:\hse-r35-fix05\evidence\fix05-scanner-sha256.json` | 最终扫描器 SHA256 `a2518f...` 与提交 `7b4c55a...` 一致 | 历史，已复核引用 |
| FIX05 基线一致性/统一验证摘要 | `F:\hse-r35-fix05\evidence\fix05-baseline-consistency.json`、`fix05-unified-validation-summary.json` | FIX05 提交 `7b4c55a...` 上统一入口/FIX05 专项统计一致；本轮未重复运行 | 历史，已复核引用 |
| FIX04 原始候选扫描 JSON | `F:\hse-r35-fix04\evidence\fix04-candidate-scan.json` | 72,650,384 bytes；与旧报告 72,650,302 bytes 差 82 bytes；旧版脚本未归档保留限制 | 历史，已核对文件大小/记录 |
| R35 final3 统一验证 | `F:\hse-r35\evidence\r35\unified-validation-r35-final3` | 历史（FIX05 前）result=PASS exit=0；含本地 PG 17.10 隔离迁移、备份/恢复、preflight、rollback-gate | 历史，非生产/非 FIX05 后复跑 |
| R35 隔离恢复演练 | `...\restore-drill\restore-drill-summary.json` | PASS；`productionContacted=false`；`127.0.0.1`；7,599 bytes；SHA256 `27f87d...`；校验和一致 | 历史，仅本地隔离 |
| FIX05 回归/扫描历史结果 | 见 FIX05 交付报告/证据 | FIX01 73/73、FIX02 105/105、FIX03 173/173、FIX04 734/734、FIX05 974/974、安全扫描 205/205、R35 硬化 111/111、备份 env 56/56、公开包自扫描 0 findings/27 files/131,214 bytes、候选扫描 7,068 considered/7,064 scanned/72,663,230 bytes/findings=1/exit 1、统一入口 FAIL exit 1（仅 `compose-and-precheck-static` 因历史 finding）。**本轮未重复执行全套回归，对应提交 `7b4c55a...` 最终扫描器 SHA `a2518f...`。** | 历史，复用证据 |

## 2. 本轮实际执行证据（HSE-R35-FINAL-CLOSURE-01）

| 证据 | 本地路径 | 说明/关键值 | 公开包附件 |
| --- | --- | --- | --- |
| FIX05 私有 commit 对象核验 JSON | `F:\hse-r35-final-closure-01\evidence\fix05-private-object-verification.json` | objectType=commit；Parent/Tree/Branch 匹配；3 文件 SHA256/blob；公开补丁 SHA 与重算 diff 字节一致 `PATCH_MATCH=true` | `evidence/fix05-private-object-verification.json` |
| 重算 FIX05 diff | `F:\hse-r35-final-closure-01\evidence\fix05-recomputed-diff.patch` | 与公开补丁 SHA 完全一致；仅含 3 个已公开脚本的 diff，不含私有业务源码或 creds | `evidence/fix05-recomputed-diff.patch`（若公开安全；仅脚本 diff） |
| Git 原始对象/差异记录 | `F:\hse-r35-final-closure-01\evidence\fix05-commit-object.txt`、`fix05-tree.txt`、`fix05-parent.txt`、`fix05-branch-tip.txt`、`fix05-diff-name-status.txt`、`fix05-diff-raw.txt` | 只读 git cat-file/rev-parse/diff 输出 | `evidence/` |
| 历史风险元数据 JSON | `F:\hse-r35-final-closure-01\evidence\historical-risk-metadata.json` | 文件大小/SHA、行 29 元数据、blame/引入提交、分类与 OPEN；不含正文/疑似明文 | `evidence/historical-risk-metadata.json` |
| 测试账号引用清单 JSON | `F:\hse-r35-final-closure-01\evidence\test-account-inventory.json` | 72 文件仅路径/命中次数/行号，无凭据/口令值 | `evidence/test-account-inventory.json` |
| 本轮静态检查日志 | `F:\hse-r35-final-closure-01\evidence\final-closure-static-checks.log` | 14 shell `bash -n` + 7 `.cjs` `node --check` 全部 rc=0；FIX05 HEAD `7b4c55a...`；工作树 clean（status=0） | `evidence/final-closure-static-checks.log` |
| 历史风险扫描复核 | 复用 FIX05 `fix05-candidate-scan-summary.json` | 唯一 finding 仍为 `docs/191副/_index.md:29`，本轮未改文件/白名单/灵敏度 | 同一历史证据 |

## 3. 外部提供或待独立核实材料

| 材料 | 来源 | 本轮处理 | 限制 |
| --- | --- | --- | --- |
| ChatGPT FIX05 验收结论 `PASS_WITH_GAPS` | 用户任务书/历史交互 | 作为任务基线引用；不冒充本轮独立验收 | 需 ChatGPT 对最终收口包再次独立验收 |
| 生产 PG/BASE/备份/Docker/业务验收信息 | DBA、运维、业务负责人尚未提供 | 全部记录 `NOT_CONFIRMED` / `NOT_RUN` / `EXTERNAL_APPROVAL_REQUIRED` | 未连接生产、未读取生产配置 |
| 82 字节旧版脚本来源解释 | 历史 FIX04 证据/任务说明 | 核验算术、时间线、最终脚本长度；不修改历史数字 | 旧版脚本未归档，`EVIDENCE_LIMITED_REPRODUCTION` |

## 4. 尚未执行事项与用户授权事项

- **尚未执行：** 生产只读预检（PG/Docker）、生产备份验证、迁移前检查、生产数据库迁移、生产应用部署、生产健康检查/业务验证/观察期、回滚演练（生产）、测试账号实际轮换、历史文档脱敏、ChatGPT 最终独立验收。
- **需用户/外部授权：** 见 `EXTERNAL-APPROVAL-REQUESTS.md` 及 `FINAL-ACCEPTANCE-MATRIX.md` 中 6 项 `EXTERNAL_APPROVAL_REQUIRED`；未授权前不得推进生产。

## 5. 本轮未执行的生产操作确认

- 是否修改生产环境：否。
- 是否连接生产数据库：否。
- 是否执行生产迁移：否。
- 是否部署或切流：否。
- 是否修改 main 或 PR #7：否。
- 是否进入 R36：否。