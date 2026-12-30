# 公开上传脱敏与排除说明（Sprint-13-FIX03 REDACTION-NOTES）

- 原始证据位于本地 `F:\hse-sprint13-fix03-gate\evidence\`，未改动；本目录 `evidence/` 为面向公开仓库的副本。
- 扫描范围：`F:\hse-sprint13-fix03-gate\evidence\` 全部文本文件（≤8MB），模式：JWT（`eyJ*.*.*`）、`$env:*` / `process.env.*` 凭据赋值、`password:` / `Password=` / `passphrase` 字面量赋值。
- 所有 token、口令均来自隔离库合成账号的本地测试响应，非生产凭据；为遵守“公开仓库不上传任何 Token/密钥”要求，仍做脱敏处理。

## 1. 已脱敏文件（公开副本中已替换为 `[REDACTED_SYNTHETIC_JWT]` / `[REDACTED_SYNTHETIC_TEST_VALUE]`）

| 文件（evidence/ 相对路径） | 替换处 | 原文件 SHA256 |
|---|---|---|
| `organizer/launch-express-fix03-smoke.ps1` | credential×4 | `ac45f3b26b2e3956e1bf74f51b75d351342bf9f749c058c02ed1b3c59bcc5083` |
| `organizer/probe-http-smoke.js` | fixture-password×1 | `1aa35d3032429deb7eb31910ad406900d3ccf0d63c74297af92cbdc62b7e2164` |
| `wp-a/gen-fingerprint.js` | credential×1 | `10ac057b8b10cd8114146eca89c468f5e60a1b3555611fd3d139c626c33f3769` |
| `wp-a/probe-fix03-wpa.js` | credential×1 | `763c68bd944d0ad9643ee43f53d498f68e45a809cc6e5e05da66acb876078743` |
| `wp-a/setup-db.ps1` | credential×1 | `e90b4943e5a42e7732b0d0b01cace20c987f4bdb969032f908d9e79db0922e5b` |
| `wp-b/launch-express.ps1` | credential×4 | `94d75628873390b40e34b80acc29e5bda552e1b3ed2afc2201e1a7dddc118ae1` |
| `wp-b/probe-permissions.js` | fixture-password×1 | `65ea466173218f00863e0be7c3c340fb88e0564abf611d0dad09ed4663cf2ea7` |
| `wp-b/seed-wpb03-permissions.sql` | fixture-password×1 | `9fa501de3a93b4a9b14051d87a374a9853732f46370b8be1cbffc0d1eb1cbf91` |

## 2. 未纳入公开包的文件（本地保留）

| 文件（evidence/ 相对路径） | 大小(字节) | SHA256 | 原因 |
|---|---|---|---|
| `secret-scan-result.json` | 171420 | `f9f087ce8e90500b56cbd1e7cd9a3ce1bd4902efd05432c33dcf2286de817dbf` | 仓库秘密扫描原始命中 JSON（含命中行的代码预览/示例口令字面量），不公开；结论摘要见 RELEASE-READINESS 与生产审批清单 |
| `logs/secret-scan.log` | — | — | 仓库秘密扫描原始命中清单（含待复核字面量与示例口令），不公开；结论摘要见 `SPRINT13FIX03-RELEASE-READINESS.md` / 配置审计报告 |
| `scripts/tools/**/sample-token.txt` 等 | — | — | 用隔离库合成账号签发的 JWT 样本，按“不上传任何 Token”要求不纳入公开包 |

## 3. 其余扫描结果

- 除上表文件外，未发现其他 JWT、凭据赋值或私钥模式命中。
- `logs/`、`deliverables/`、`scripts/` 中出现的隔离库合成账号（种子自既有合成 dump）非生产账号、非生产凭据；真实 COS/生产密钥不存在于本包。
- 本包不含任何生产数据库导出、生产 `.env`、生产密钥、生产业务数据；全部证据来自隔离 PG `127.0.0.1:55435` 与隔离 Express 端口 15861/15865。
- 顶层清单采用本任务唯一命名 `SHA256SUMS-FIX03` / `FILE-SIZES-FIX03.tsv` / `README-FIX03.md`，上传至公开仓库 `Sprint-13-FIX03/` 时与并发工作线文件（`SHA256SUMS`、`FILE_SIZES`、`HSE-SPRINT13-FIX03.zip`、`deliverables/` 等）不重名、不覆盖。
