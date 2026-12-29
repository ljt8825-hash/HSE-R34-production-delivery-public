# HSE Sprint-11 Production Candidate（独立验收交付包）

- 分支：`integration/hse-sprint11-production-candidate`
- HEAD：`14f7a4c6fc54cc1d67bf9cc3b1259b250f5fb919`（Tree `aff69807edd39e8b39105a4085055752ff08d93f`，Parent `5153ff69ce08e08ec636fe6f524b28551b67924b`）
- 基线：Sprint-10 tip `32f581b8ad9e33f25ba941eea20cefd477b3868c`（`--no-ff` 合并提交 `b34725fa1b3232ee0b76e157d38d3b4259a6450f`）
- 差异：8 files changed, 595 insertions(+), 2 deletions(−)（2 个候选 SQL + 5 个门禁脚本 + t3 审计 JSON）
- 执行终态：**COMPLETED — WAITING FOR CHATGPT INDEPENDENT ACCEPTANCE**
- 生产准入：**NOT READY（No-Go）** — 见 `SPRINT11-RELEASE-READINESS.md` / `SPRINT11-PRODUCTION-BLOCKERS.md`

## 目录

| 路径 | 内容 |
|---|---|
| `SPRINT11-*.md`（11 份） | 执行摘要、Git 可追溯性、事故 E2E、三违 E2E、双底座权威兼容、PC 联调、跨组织隔离、小程序就绪、备份恢复回滚、生产阻断清单、发布就绪判定 |
| `patches/sprint11-code.patch` | `git diff 32f581b..14f7a4c`（应用回 32f581b 后 `git write-tree` = `aff69807edd39e8b39105a4085055752ff08d93f`，已实测） |
| `patches/sprint11-commit-log.txt` / `sprint11-diffstat.txt` | 6 个提交的完整提交说明与差异统计 |
| `scripts/` | 本轮使用的复现/验证脚本（发布门禁在仓库 `deploy/tests/sprint11/`；PC CDP 联调与 Git Data API 推送脚本在此） |
| `logs/` | 全量 Jest（165 suites / 2766 tests PASS）、pnpm 安装、build:naive、Vite dev、推送、进程清理日志 |
| `evidence/` | 各工作线隔离实测证据（见 `REDACTION-NOTES.md`：13 个含合成 JWT 的响应文件与 1 个启动脚本已脱敏；隔离库二进制 dump 与 pid 文件未纳入） |
| `SHA256SUMS` | 本目录全部文件的 SHA256（sha256sum 格式） |

## 校验方式

```bash
# 在解压后的 HSE-SPRINT11-PRODUCTION-CANDIDATE 目录内
sha256sum -c SHA256SUMS
# 或 PowerShell
Get-Content SHA256SUMS | ForEach-Object { $h,$p = $_ -split '  ',2; if ((Get-FileHash -Algorithm SHA256 -LiteralPath $p).Hash.ToLower() -ne $h) { "MISMATCH $p" } }
```

## 边界

- 仅在隔离 PostgreSQL（127.0.0.1:55432）与隔离 Express（15811–15814）验证；未连接 5432 / 腾讯云 / 生产，未部署、未切流。
- 未修改 `main`、未修改/合并 PR #7、未覆盖 Sprint-08/09/10 历史证据。
- `NOT_RUN` 与 `EXTERNAL_BLOCKED` 不计 PASS；上传成功 ≠ ChatGPT 独立验收通过 ≠ 生产 READY。
