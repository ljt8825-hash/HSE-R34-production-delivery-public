# HSE Sprint-12 Production Candidate（独立验收交付包）

- 分支：`integration/hse-sprint12-production-candidate`（已推送 GitHub `ljt8825-hash/HSE`，远端回读一致）
- HEAD：`eca87301414c00f6e30d76e86b2df281ac950972`（Tree `81c47403078dc2438a7f88f2940c3a055962fa8a`，第一父提交 `2b3a17d89f8d4895c20f6b417246e9d5780bb48e`）
- 基线：Sprint-11 tip `14f7a4c6fc54cc1d67bf9cc3b1259b250f5fb919`（Tree `aff69807edd39e8b39105a4085055752ff08d93f`）
- 差异：10 files changed, 1352 insertions(+), 27 deletions(-)（2 个候选迁移 + 2 个配对 rollback + 4 个门禁/核验脚本 + t3 审计 JSON + 1 个 PC 视图修复）
- 全量 Jest：165 suites / 2766 tests PASS（70.488s，exit 0，最终 HEAD 上运行；`logs/jest-full-sprint12-final.log`）
- 执行终态：**COMPLETED — WAITING FOR CHATGPT INDEPENDENT ACCEPTANCE**
- 生产准入：**NOT_READY** — 见 `SPRINT12-RELEASE-READINESS.md` / `SPRINT12-PRODUCTION-BLOCKERS.md`

## 目录

| 路径 | 内容 |
|---|---|
| `SPRINT12-*.md`（11 份） | 执行摘要、Git 可追溯性、双底座权威兼容、迁移链收口、三违自动考核 E2E、PC 最终 E2E、跨组织数据隔离、备份恢复与发布门禁、小程序就绪、生产阻断清单、发布就绪判定 |
| `patches/sprint12-code.patch` | `git diff 14f7a4c..eca8730`（已实测：对 14f7a4c 应用后 `git write-tree` = `81c47403…`） |
| `patches/sprint12-commit-log.txt` / `sprint12-diffstat.txt` | 12 个提交的完整提交说明与差异统计 |
| `scripts/` | 本轮使用的复现/验证脚本（`gates/`：db-fingerprint、fp-self-test、config-guard-cos-probe、wp-b-migration-roundtrip；`wp-d-pc/`：浏览器 CDP E2E 脚本） |
| `logs/` | 全量 Jest 三轮（首轮/次轮失败原样保留 + 最终 PASS）、两套件重跑、PC typecheck/build、pnpm、指纹/配置探针、推送、进程清理 |
| `evidence/` | 各工作线隔离实测证据（见 `REDACTION-NOTES.md`：合成 JWT 与合成口令字面量已脱敏；隔离库二进制 dump、pid、raw token、miniprogram 源码副本未纳入） |
| `SHA256SUMS` | 本目录全部文件的 SHA256（sha256sum 格式） |

## 校验方式

```bash
# 在解压后的 HSE-SPRINT12-PRODUCTION-CANDIDATE 目录内
sha256sum -c SHA256SUMS
# 或 PowerShell
Get-Content SHA256SUMS | ForEach-Object { $h,$p = $_ -split '  ',2; if ((Get-FileHash -Algorithm SHA256 -LiteralPath $p).Hash.ToLower() -ne $h) { "MISMATCH $p" } }
```

## 边界

- 仅在隔离 PostgreSQL（127.0.0.1:55432）与隔离 Express（15821–15826）验证；未连接 5432 / 腾讯云 / 生产，未部署、未切流、未改生产密钥。
- 未修改 `main`、未修改/合并 PR #7、未覆盖 Sprint-08/09/10/11 历史证据；未改 D 盘小程序；未重建双底座。
- `NOT_RUN`、`EXTERNAL_BLOCKED`、`EXTERNAL_APPROVAL_REQUIRED` 不计 PASS；上传成功 ≠ ChatGPT 独立验收通过 ≠ 生产 READY。
