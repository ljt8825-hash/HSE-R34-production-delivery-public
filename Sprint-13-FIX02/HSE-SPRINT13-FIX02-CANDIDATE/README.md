# HSE Sprint-13-FIX02 Release Candidate（首批发布门禁收口与生产审批材料准备 · 独立验收交付包）

- 分支：`integration/hse-sprint13-fix02-release-gate`（已推送 GitHub `ljt8825-hash/HSE`，远端回读一致）
- HEAD：`8aab5c50a8f069e009d5e57b15498cadc3b6a2e5`（Tree `b3445bec2c44224c72044de6784b2a2fcbf0bb28`，first-parent `a585862f3b0b275b8f7bcd4ae52072dafd94230c`）
- 固定基线：`integration/hse-sprint13-fix01-release-candidate` @ `a585862f3b0b275b8f7bcd4ae52072dafd94230c`（Tree `5c5812029ec2bd9b5cfd6be4313460eb714039c4`）
- 相对固定基线差异：22 files changed, 545 insertions(+), 57 deletions(-)（含 4 个新增文件；相对 `a585862f3b0b275b8f7bcd4ae52072dafd94230c`）
- 全量 Jest：168 suites / 2795 tests PASS，exit 0，252.089s（`logs/jest-full.log`）
- 执行终态：**COMPLETED — WAITING FOR CHATGPT INDEPENDENT ACCEPTANCE**
- 技术判定：**PASS_WITH_GAPS**；生产准入：**NOT_READY** — 见 `SPRINT13FIX02-RELEASE-READINESS.md` / `SPRINT13FIX02-PRODUCTION-BLOCKERS.md`

## 目录

| 路径 | 内容 |
|---|---|
| `SPRINT13FIX02-*.md`（9 份） | 总装（执行摘要、Git 可追溯性、发布就绪判定、生产阻断清单）+ WP-A 自动考核隔离 / WP-B Compose 运行态 / WP-C 权限决策 / WP-D 生产审批清单 |
| `patches/sprint13fix02-code.patch` | `git diff a585862..8aab5c5`（对基线 a585862 应用后可复现本候选树） |
| `patches/sprint13fix02-commit-log.txt` / `sprint13fix02-diffstat.txt` | 本轮全部提交说明与差异统计 |
| `scripts/` | 本轮复现/验证脚本（`gates/`：各 WP 新增门禁脚本；`tools/`：打包/上传/回读/Compose 外部验证脚本） |
| `logs/` | 全量 Jest、自动考核开关隔离验证、权限 HTTP+DB 验证、构建、秘密扫描等日志 |
| `evidence/` | 各工作线隔离实测证据（见 `REDACTION-NOTES.md`：合成 JWT 与合成口令字面量已脱敏；隔离库二进制 dump、pid、token、原始秘密扫描命中清单未纳入） |
| `SHA256SUMS` | 本目录全部文件的 SHA256（sha256sum 格式） |
| `FILE-SIZES.tsv` | 本目录全部文件的大小清单（size_bytes / path，供上传后逐文件回读比对） |

## 校验方式

```bash
# 在解压后的 HSE-SPRINT13-FIX02-CANDIDATE 目录内
sha256sum -c SHA256SUMS
```

## 边界

- 仅在隔离 PostgreSQL（127.0.0.1:55434）与隔离 Express（15851–15856）验证；未连接 5432 / 腾讯云 / 生产，未部署、未切流、未改生产密钥。
- 未修改 `main`、未修改/合并 PR #7、未覆盖 Sprint-08..13-FIX01 历史证据；未改 D 盘小程序；未重建双底座。
- `NOT_RUN`、`EXTERNAL_BLOCKED`、`EXTERNAL_APPROVAL_REQUIRED` 不计 PASS；上传成功 ≠ ChatGPT 独立验收通过 ≠ 生产 READY。
- 本轮技术候选不等于生产授权。
