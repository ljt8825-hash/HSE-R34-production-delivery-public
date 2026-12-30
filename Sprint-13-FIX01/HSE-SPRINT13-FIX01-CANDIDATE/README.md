# HSE Sprint-13-FIX01 Release Candidate（首批上线阻断集中清零与发布候选收口 · 独立验收交付包）

- 分支：`integration/hse-sprint13-fix01-release-candidate`（已推送 GitHub `ljt8825-hash/HSE`，远端回读一致）
- HEAD：`a585862f3b0b275b8f7bcd4ae52072dafd94230c`（Tree `5c5812029ec2bd9b5cfd6be4313460eb714039c4`，first-parent `8cfd53aaae317137937c6b639b27dc9e9f538800`）
- 固定基线：`integration/hse-sprint13-production-candidate` @ `53933c1ccf3c1b41d53412fdce5140ee7f6cd225`（Tree `8a7bc7cb3fdc5734c57ec1ebe9ca0f3eeccb857c`）
- 相对固定基线差异：15 files changed, 966 insertions(+), 259 deletions(-)（含 4 个新增文件；相对 `53933c1ccf3c1b41d53412fdce5140ee7f6cd225`）
- 全量 Jest：166 suites / 2778 tests PASS，exit 0，75.08s（`logs/jest-full-sprint13fix01-final.log`）；基线 Sprint-13 为 166 suites / 2776 tests
- 执行终态：**COMPLETED — WAITING FOR CHATGPT INDEPENDENT ACCEPTANCE**
- 技术判定：**PASS_WITH_GAPS**；生产准入：**NOT_READY** — 见 `SPRINT13FIX01-RELEASE-READINESS.md` / `SPRINT13FIX01-PRODUCTION-BLOCKERS.md`

## 目录

| 路径 | 内容 |
|---|---|
| `SPRINT13FIX01-*.md`（25 份） | 4 份总装（执行摘要、Git 可追溯性、发布就绪判定、生产阻断清单）+ 首批发布范围冻结与后置隔离方案 + 各 WP 报告 |
| `patches/sprint13fix01-code.patch` | `git diff 53933c1..a585862`（对基线 53933c1 应用后可复现本候选树） |
| `patches/sprint13fix01-commit-log.txt` / `sprint13fix01-diffstat.txt` | 本轮全部提交说明与差异统计 |
| `scripts/` | 本轮复现/验证脚本（`gates/`：各 WP 新增门禁脚本；`tools/`：打包/上传/回读脚本） |
| `logs/` | 全量 Jest、新增专项 PostgreSQL 测试、三违并发/补偿、迁移 up/down、权限 HTTP+DB、PC 真实闭环、备份恢复与回滚、秘密扫描等 |
| `evidence/` | 各工作线隔离实测证据（见 `REDACTION-NOTES.md`：合成 JWT 与合成口令字面量已脱敏；隔离库二进制 dump、pid、token、原始秘密扫描命中清单未纳入） |
| `SHA256SUMS` | 本目录全部文件的 SHA256（sha256sum 格式） |

## 校验方式

```bash
# 在解压后的 HSE-SPRINT13-FIX01-CANDIDATE 目录内
sha256sum -c SHA256SUMS
```

## 边界

- 仅在隔离 PostgreSQL（127.0.0.1:55432）与隔离 Express（15841–15849）验证；未连接 5432 / 腾讯云 / 生产，未部署、未切流、未改生产密钥。
- 未修改 `main`、未修改/合并 PR #7、未覆盖 Sprint-08..13 历史证据；未改 D 盘小程序；未重建双底座。
- `NOT_RUN`、`EXTERNAL_BLOCKED`、`EXTERNAL_APPROVAL_REQUIRED` 不计 PASS；上传成功 ≠ ChatGPT 独立验收通过 ≠ 生产 READY。
- 本轮技术候选不等于生产授权。
