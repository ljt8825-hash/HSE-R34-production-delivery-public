# HSE Sprint-13-FIX03 Release Candidate（首批发布最后风险收口与运行态验证 · 独立验收交付包）

- 分支：`integration/hse-sprint13-fix03-final-hardening`
- HEAD：`21e6c36dd0e4ae95cd6f481eb8673a8413c49fff`（Tree `e049e1118642e70418f972e5a907feebe99fd6a3`，first-parent `2529361425f693401980b16dcc5a5d92df346349`）
- 固定基线：`integration/hse-sprint13-fix02-release-gate` @ `8aab5c50a8f069e009d5e57b15498cadc3b6a2e5`（Tree `b3445bec2c44224c72044de6784b2a2fcbf0bb28`）
- 相对固定基线差异：45 files changed, 1615 insertions(+), 300 deletions(-)（6 提交）
- 全量 Jest：171 suites / 2836 tests PASS（exit 0，128.354 s，logs/jest-full-run2.log）
- 执行终态：**COMPLETED — WAITING FOR CHATGPT INDEPENDENT ACCEPTANCE**
- 技术判定：**PASS_WITH_GAPS**；生产准入：**NOT_READY** — 见 `SPRINT13FIX03-RELEASE-READINESS.md` / `SPRINT13FIX03-PRODUCTION-APPROVAL-CHECKLIST.md`

## 目录

| 路径 | 内容 |
|---|---|
| `SPRINT13FIX03-*.md`（7 份） | 总装（执行摘要、Git 可追溯性、发布就绪判定、生产审批唯一清单）+ WP-A 自动考核残留收口 / WP-B 跨组织权限收口 / WP-C Compose Worker 验证 |
| `patches/sprint13fix03-code.patch` | `git diff 8aab5c5..21e6c36d`（对基线 8aab5c5 应用后可复现本候选树） |
| `patches/sprint13fix03-commit-log.txt` / `sprint13fix03-diffstat.txt` / `sprint13fix03-numstat.txt` | 本轮全部提交说明与差异统计 |
| `scripts/` | 本轮复现/验证脚本（`gates/`：各 WP 新增门禁脚本；`tools/`：打包/上传/回读脚本） |
| `logs/` | 全量 Jest、自动考核开关隔离验证、权限 HTTP+DB 验证、构建、秘密扫描等日志（保留失败原始记录） |
| `evidence/` | 各工作线隔离实测证据（见 `REDACTION-NOTES.md`：合成 JWT 与合成口令字面量已脱敏；隔离库二进制 dump、pid、token、原始秘密扫描命中清单未纳入） |
| `SHA256SUMS` | 本目录全部文件的 SHA256（sha256sum 格式；排除自身与 FILE-SIZES.tsv） |
| `FILE-SIZES.tsv` | 本目录全部文件的大小清单（size_bytes / path，供上传后逐文件回读比对） |

## 公开仓库上传路径与唯一命名说明

- 目标：`ljt8825-hash/HSE-R34-production-delivery-public` 下 `Sprint-13-FIX03/` 目录；**本包目录 `Sprint-13-FIX03/HSE-SPRINT13-FIX03-CANDIDATE/` 为本任务唯一目录**（不与并发工作线的 `Sprint-13-FIX03/` 根文件/目录同名）。
- 为避免再次发生 FIX02 的同名 `SHA256SUMS` 覆盖并发工作线文件，本任务在 `Sprint-13-FIX03/` 根下使用唯一顶层清单名：`SHA256SUMS-FIX03`、`FILE-SIZES-FIX03.tsv`、`README-FIX03.md`；ZIP 为 `HSE-SPRINT13-FIX03-CANDIDATE.zip` 与 `.zip.sha256`。上传前校验目标路径在远端基线树中均不存在，发现同名即中止（不覆盖）。
- 上传与回读结果见本地 `POST-UPLOAD-VERIFICATION.md`（打包后生成，不在包内）。

## 校验方式

```bash
# 在解压后的 HSE-SPRINT13-FIX03-CANDIDATE 目录内
sha256sum -c SHA256SUMS
```

## 边界

- 仅在隔离 PostgreSQL（127.0.0.1:55435）与隔离 Express（15861/15865）验证；未连接 5432 / 腾讯云 / 生产，未部署、未切流、未改生产密钥。
- 未修改 `main`、未修改/合并 PR #7、未覆盖 Sprint-08..Sprint-13-FIX02 历史证据；未改 D 盘小程序；未重建双底座。
- `NOT_RUN`、`EXTERNAL_BLOCKED`、`EXTERNAL_APPROVAL_REQUIRED` 不计 PASS；上传成功 ≠ ChatGPT 独立验收通过 ≠ 生产 READY。
- 本轮技术候选不等于生产授权；完成后不自动启动 FIX04。
