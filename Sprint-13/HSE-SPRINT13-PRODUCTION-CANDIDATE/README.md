# HSE Sprint-13 Production Candidate（独立验收交付包）

- 分支：`integration/hse-sprint13-production-candidate`（已推送 GitHub `ljt8825-hash/HSE`，远端回读一致）
- HEAD：`53933c1ccf3c1b41d53412fdce5140ee7f6cd225`（Tree `8a7bc7cb3fdc5734c57ec1ebe9ca0f3eeccb857c`，first-parent `e2d4504c2b322100acfeca164844896d2ca6d13e`）
- 基线：Sprint-12 最终 `eca87301414c00f6e30d76e86b2df281ac950972`（Tree `81c47403078dc2438a7f88f2940c3a055962fa8a`）
- 差异：15 files changed, 2028 insertions(+), 378 deletions(-)（WP-B/C/E/F 源码与门禁脚本 + 合并提交 + 重生成 t3 审计）
- 全量 Jest：166 suites / 2776 tests PASS（54.18s，exit 0，最终 HEAD 上运行；`logs/jest-full-sprint13-final.log`）
- 执行终态：**COMPLETED — WAITING FOR CHATGPT INDEPENDENT ACCEPTANCE**
- 生产准入：**NOT_READY** — 见 `SPRINT13-RELEASE-READINESS.md` / `SPRINT13-PRODUCTION-BLOCKERS.md`

## 目录

| 路径 | 内容 |
|---|---|
| `SPRINT13-*.md`（24 份） | 4 份总装（执行摘要、Git 可追溯性、发布就绪判定、生产阻断清单）+ 20 份 WP 报告（WP-A..G） |
| `patches/sprint13-code.patch` | `git diff eca8730..53933c1`（已实测：对 eca8730 应用后 `git write-tree` = `8a7bc7cb3fdc5734c57ec1ebe9ca0f3eeccb857c`） |
| `patches/sprint13-commit-log.txt` / `sprint13-diffstat.txt` | 9 个提交的完整提交说明与差异统计 |
| `scripts/` | 本轮复现/验证脚本（`gates/`：db-fingerprint、fp-self-test、config-guard-cos-probe、wp-b-structure-assert；`wp-d-pc/`：PC 浏览器/接口脚本；`tools/`：打包/上传/回读脚本） |
| `logs/` | 全量 Jest（首轮/pre-D/最终 PASS）、WP 定向测试与探针、PC typecheck/build、进程清理等 |
| `evidence/` | 各工作线隔离实测证据（见 `REDACTION-NOTES.md`：合成 JWT 与合成口令字面量已脱敏；隔离库二进制 dump、pid、token、原始秘密扫描命中清单未纳入） |
| `SHA256SUMS` | 本目录全部文件的 SHA256（sha256sum 格式） |

## 校验方式

```bash
# 在解压后的 HSE-SPRINT13-PRODUCTION-CANDIDATE 目录内
sha256sum -c SHA256SUMS
# 或 PowerShell
Get-Content SHA256SUMS | ForEach-Object { $h,$p = $_ -split '  ',2; if ((Get-FileHash -Algorithm SHA256 -LiteralPath $p).Hash.ToLower() -ne $h) { "MISMATCH $p" } }
```

## 边界

- 仅在隔离 PostgreSQL（127.0.0.1:55432）与隔离 Express（15831–15835）验证；未连接 5432 / 腾讯云 / 生产，未部署、未切流、未改生产密钥。
- 未修改 `main`、未修改/合并 PR #7、未覆盖 Sprint-08..12 历史证据；未改 D 盘小程序；未重建双底座。
- `NOT_RUN`、`EXTERNAL_BLOCKED`、`EXTERNAL_APPROVAL_REQUIRED` 不计 PASS；上传成功 ≠ ChatGPT 独立验收通过 ≠ 生产 READY。
