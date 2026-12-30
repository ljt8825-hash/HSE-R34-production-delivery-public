# Sprint-13-FIX03 交付包说明（唯一顶层入口：README-FIX03.md）

- 任务：HSE-Sprint-13-FIX03「首批发布最后风险收口与运行态验证」
- 候选分支：`integration/hse-sprint13-fix03-final-hardening`
- 候选 HEAD：`21e6c36dd0e4ae95cd6f481eb8673a8413c49fff`（Tree `e049e1118642e70418f972e5a907feebe99fd6a3`，first-parent `2529361425f693401980b16dcc5a5d92df346349`）
- 固定基线：`integration/hse-sprint13-fix02-release-gate` @ `8aab5c50a8f069e009d5e57b15498cadc3b6a2e5`（Tree `b3445bec2c44224c72044de6784b2a2fcbf0bb28`）
- 差异：6 提交 / 45 文件 / +1615 / −300
- 全量 Jest：171 suites / 2836 tests PASS（exit 0，128.354 s）
- 执行终态：**COMPLETED — WAITING FOR CHATGPT INDEPENDENT ACCEPTANCE**
- 技术判定：**PASS_WITH_GAPS**
- 生产状态：**NOT_READY**
- 远端推送：候选分支推送 `ljt8825-hash/HSE` 为 **EXTERNAL_BLOCKED**（当前 GitHub OAuth token 缺 `workflow` scope，WP-C 修改了 `.github/workflows/*`；本地提交 SHA 完整保留，补授权后可直接推送；公开交付包上传不受影响）
- 日期：2026-12-30（Asia/Shanghai）

## 目录内容（相对于公开仓库 `Sprint-13-FIX03/`）

| 路径 | 内容 |
|---|---|
| `HSE-SPRINT13-FIX03-CANDIDATE.zip` / `.zip.sha256` | 完整交付包压缩档及其 SHA256 |
| `HSE-SPRINT13-FIX03-CANDIDATE/` | 包目录：`SPRINT13FIX03-*.md`（7 份报告）、`patches/`（代码补丁/提交日志/diffstat/numstat）、`scripts/`（门禁与工具脚本）、`logs/`（Jest/构建/扫描/探针日志）、`evidence/`（脱敏证据）、`README.md`、`REDACTION-NOTES.md`、`SHA256SUMS`、`FILE-SIZES.tsv` |
| `SHA256SUMS-FIX03` | 本任务唯一顶层 SHA256 清单（覆盖包目录全部文件 + ZIP + ZIP sha256 + 本说明；相对 `Sprint-13-FIX03/` 路径） |
| `FILE-SIZES-FIX03.tsv` | 本任务唯一顶层大小清单（供上传后逐文件回读比对） |
| `README-FIX03.md` | 本说明 |

> 唯一命名说明：`Sprint-13-FIX03/` 根下已存在另一并发工作线的文件（`SHA256SUMS`、`FILE_SIZES`、`HSE-SPRINT13-FIX03.zip`、`deliverables/`、`evidence/`、`logs/`、`tools/`）。本任务全部使用上表唯一名称与唯一包目录 `HSE-SPRINT13-FIX03-CANDIDATE/`，上传脚本在每次尝试前读取远端 base tree 做全路径碰撞检测，若任一目标路径已存在则立即中止，绝不覆盖并发工作线文件。

## 文档索引（包目录根）

- `SPRINT13FIX03-EXECUTIVE-SUMMARY.md` — 执行摘要、六问回答、边界声明
- `SPRINT13FIX03-GIT-TRACEABILITY.md` — 基线/提交链/文件清单/补丁复现/远端阻塞
- `SPRINT13FIX03-RELEASE-READINESS.md` — 阶段判定、验证台账、缺口与就绪结论
- `SPRINT13FIX03-PRODUCTION-APPROVAL-CHECKLIST.md` — 唯一生产审批清单（4 组 29 项，已提供 0）
- `SPRINT13FIX03-AUTO-ASSESSMENT-HARDENING.md` — WP-A 自动考核残留收口 + 组织者 HTTP 冒烟补充
- `SPRINT13FIX03-PERMISSIONS-CROSS-ORG-HARDENING.md` — WP-B 监督角色与跨组织权限收口（两轮）
- `SPRINT13FIX03-COMPOSE-WORKER-VERIFICATION.md` — WP-C Compose / Outbox Worker 静态审查与 EXTERNAL_BLOCKED 运行态说明

## 校验方式

```bash
# 在 Sprint-13-FIX03/ 目录内
sha256sum -c SHA256SUMS-FIX03
# 或解压包目录后
cd HSE-SPRINT13-FIX03-CANDIDATE && sha256sum -c SHA256SUMS
```

## 边界与重要声明

- 仅在隔离 PostgreSQL（127.0.0.1:55435）与隔离 Express（15861/15865）用合成夹具验证；未连接/修改生产数据库，未部署、未切流、未重启/停止/回滚正式服务。
- 未修改 `main`、未更新或合并 PR #7、未覆盖 Sprint-08..FIX02 历史证据、未改 D 盘微信小程序、未重建双底座、未开启自动考核、未放开未批准权限。
- 正式 Compose / Outbox Worker 运行态、生产只读盘点为 **EXTERNAL_BLOCKED**；生产审批清单 29 项全部为外部待交付/待裁定；D-1~D-6 跨组织权限口径为 `EXTERNAL_APPROVAL_REQUIRED`；上述均未计为 PASS。
- 公开包含脱敏副本：合成 JWT/口令字面量已替换，二进制 dump、pid、token、原始秘密扫描命中 JSON 未纳入（见 `REDACTION-NOTES.md`）。
- 上传成功 ≠ ChatGPT 独立验收通过 ≠ 生产 READY；完成后不自动启动 FIX04。