# 公开上传脱敏与排除说明（Sprint-13 REDACTION-NOTES）

- 原始证据位于本地 `F:\hse-sprint13\evidence\`，未改动；本目录 `evidence/` 为面向公开仓库的副本。
- 扫描范围：`F:\hse-sprint13\evidence\` 全部文本文件，模式：JWT（`eyJ*.*.*`）、`$env:*` / `process.env.*` 凭据赋值、`password:` / `Password=` / `passphrase` 字面量赋值。
- 所有 token、口令均来自隔离库合成账号的本地测试响应（如 `admin/admin123` 等），非生产凭据；为遵守“公开仓库不上传任何 Token/密钥”要求，仍做脱敏处理。

## 1. 已脱敏文件（公开副本中已替换为 `[REDACTED_SYNTHETIC_JWT]` / `[REDACTED_SYNTHETIC_TEST_VALUE]`）

| 文件（evidence/ 相对路径） | 替换处 | 原文件 SHA256 |
|---|---|---|
| `wp-c-assessment/probe-api-smoke.js` | credential×1 | `6b149492ca4a5be861ebe9268788899e50055c5dee179e603a67f97e347804bf` |
| `wp-c-assessment/probe-cap-clamp.js` | credential×1 | `18690e9b304f4622530da04132488a900d36d5adec75226ef095d121b01e1b5b` |
| `wp-c-assessment/probe-compensation.js` | credential×1 | `790cf90df9f99c01aa563feab4f4d77999b56ce849930c0552f74affa5eee7ac` |
| `wp-c-assessment/probe-concurrency.js` | credential×1 | `6b22780b08f8de3be8db5677a530993afaa79d325df4ab9c2165acc7703d0e5c` |
| `wp-c-assessment/probe-consistency.js` | credential×1 | `286a724e41466938b924b822422206f018775c5de014a0cb180632e4939f7435` |
| `wp-c-assessment/probe-recovery.js` | credential×1 | `b389ed1cafc1baba099701550ae52804ac3e4b7a3c43b7463101ed16ca7c185f` |
| `wp-d-pc/net/login-admin-resp.json` | jwt×3 | `c7ed1650d9e4abec73ab38e67053e8aa94f6a7f4c95957b0386902b2a48c246a` |
| `wp-e-isolation/e2e-helpers.ps1` | credential×1 | `00cf8b426d40f65cc61e5bea28a9e40ca42a9e964ea149b739978a195a9690cd` |
| `wp-e-isolation/launch-express.ps1` | credential×5 | `2c554250f37214f1ebff0015f29af249256d2f45f225e4a5881f5dd704c984b1` |
| `wp-e-isolation/tokens.json` | jwt×40 | `d92f116bfb6600c6fa1408bc1e67c8ee700416e9c96c6de4dfe0ca2f909d7b40` |
| `wp-g-scope/contract-audit-sprint13.json` | credential×3 | `5bd1acab9c98f3fca15fb1ada15d054c741511a4f7afcf2a9d09464f3a6f2ade` |

## 2. 未纳入公开包的文件（本地保留）

| 文件（evidence/ 相对路径） | 大小(字节) | SHA256 | 原因 |
|---|---|---|---|
| `wp-b-migration/test_hse_sprint13_mig_after.dump` | 1070048 | `cea287598fce824e1cbb785db54bc6051db61e17d4442ba2f85ff24c908700d5` | binary pg_dump of isolated synthetic DB（含测试库用户口令哈希），不公开；本地证据目录保留 |
| `wp-e-isolation/express.pid` | 15 | `f78e8e9daa2b123f4e5c9aec20760cc899cd950dc50564ef20573404d7252d50` | runtime pid file（无证据价值） |
| `wp-f-gates/app/debug.pid` | 7 | `0e6cb91c4976ddcb8232eed80c74b5187aa94495b5f11e6fe43ce6eee1087f9e` | runtime pid file（无证据价值） |
| `wp-f-gates/app/release-a-restart.pid` | 7 | `bdeeaffcdd2a3da18814785e8d62370801ff43d643bd2f4bdd5035ddaec3ae79` | runtime pid file（无证据价值） |
| `wp-f-gates/app/release-a-rollback.pid` | 7 | `7d5396f7e1ed3308c44634bed9e465936de8de1acefaa96571db8efe5f285f67` | runtime pid file（无证据价值） |
| `wp-f-gates/app/release-a.pid` | 7 | `95b5b350f65457fe155e0aedfad15387938f574f7641b5ba4993b3848e7f0433` | runtime pid file（无证据价值） |
| `wp-f-gates/app/release-b.pid` | 6 | `37cf659162ea83be8b63d28b4e5c002d447dd2b01d225fbdcf54e132429e6759` | runtime pid file（无证据价值） |
| `wp-f-gates/app/release-badport.pid` | 7 | `d399f0798a20ac778791e0e4852eea2875959a30e163e100ee54dcc5b559675f` | runtime pid file（无证据价值） |
| `wp-f-gates/db/test_hse_sprint13_gate.dump` | 1053812 | `efb66aa863a47440960ad56b42b540c4892adb125aa04ae0f8a71cedb00220e8` | binary pg_dump of isolated synthetic DB（含测试库用户口令哈希），不公开；本地证据目录保留 |
| `wp-f-gates/fp/fp-baseline.dump` | 65829 | `4ede3d71d4f5bb3ac3599d19c40d1661f97ee718ae236b52c15bfd6d623c80c0` | binary pg_dump of isolated synthetic DB（含测试库用户口令哈希），不公开；本地证据目录保留 |
| `logs/secret-scan.log` | — | — | 仓库秘密扫描原始命中清单（含待复核字面量与示例口令），不公开；结论摘要见 `SPRINT13-PRODUCTION-CONFIG-AUDIT.md` |

## 3. 其余扫描结果

- 除上表文件外，未发现其他 JWT、凭据赋值或私钥模式命中。
- `logs/`、`deliverables/` 中出现的 `admin/admin123` 等为隔离库合成测试账号，非生产账号。
- 本包不含任何生产数据库导出、生产 `.env`、生产密钥、生产业务数据；全部证据来自隔离 PG `127.0.0.1:55432` 与隔离 Express 端口 15831–15835、Vite 5191、Chrome CDP 9341。
