# 公开上传脱敏与排除说明（Sprint-13-FIX02 REDACTION-NOTES）

- 原始证据位于本地 `F:\hse-sprint13-fix02-gate\evidence\`，未改动；本目录 `evidence/` 为面向公开仓库的副本。
- 扫描范围：`F:\hse-sprint13-fix02-gate\evidence\` 全部文本文件（≤8MB），模式：JWT（`eyJ*.*.*`）、`$env:*` / `process.env.*` 凭据赋值、`password:` / `Password=` / `passphrase` 字面量赋值。
- 所有 token、口令均来自隔离库合成账号的本地测试响应（如 `admin/admin123` 等），非生产凭据；为遵守“公开仓库不上传任何 Token/密钥”要求，仍做脱敏处理。

## 1. 已脱敏文件（公开副本中已替换为 `[REDACTED_SYNTHETIC_JWT]` / `[REDACTED_SYNTHETIC_TEST_VALUE]`）

| 文件（evidence/ 相对路径） | 替换处 | 原文件 SHA256 |
|---|---|---|
| `wp-a/probe-auto-gate.js` | credential×1 | `7a824083278d4201c56d50ccb804a1e7f9f59bcea5b274a78043402be2869de1` |

## 2. 未纳入公开包的文件（本地保留）

| 文件（evidence/ 相对路径） | 大小(字节) | SHA256 | 原因 |
|---|---|---|---|
| `secret-scan-result.json` | 171420 | `7e5560d2a5b7b3a2462574dfe660d0375139e2475258da9459a25dbb6dfbc46b` | 仓库秘密扫描原始命中 JSON（含命中行的代码预览/示例口令字面量），不公开；结论摘要见 RELEASE-READINESS 与生产审批清单 |
| `logs/secret-scan.log` | — | — | 仓库秘密扫描原始命中清单（含待复核字面量与示例口令），不公开；结论摘要见 `SPRINT13FIX02-RELEASE-READINESS.md` / 配置审计报告 |
| `scripts/tools/wp-*/sample-token.txt` 等 | — | — | 用隔离库合成账号签发的 JWT 样本，按“不上传任何 Token”要求不纳入公开包 |

## 3. 其余扫描结果

- 除上表文件外，未发现其他 JWT、凭据赋值或私钥模式命中。
- `logs/`、`deliverables/`、`scripts/` 中出现的 `admin/admin123`、`sprint10_manager/admin123` 等为隔离库 `test_hse_fix02_*` 合成测试账号（种子自既有合成 dump），非生产账号、非生产凭据；真实 COS/生产密钥不存在于本包。
- 本包不含任何生产数据库导出、生产 `.env`、生产密钥、生产业务数据；全部证据来自隔离 PG `127.0.0.1:55434` 与隔离 Express 端口 15851–15856。
