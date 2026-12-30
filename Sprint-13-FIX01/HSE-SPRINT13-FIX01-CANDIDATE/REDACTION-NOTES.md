# 公开上传脱敏与排除说明（Sprint-13-FIX01 REDACTION-NOTES）

- 原始证据位于本地 `F:\hse-sprint13-fix01\evidence\`，未改动；本目录 `evidence/` 为面向公开仓库的副本。
- 扫描范围：`F:\hse-sprint13-fix01\evidence\` 全部文本文件（≤8MB），模式：JWT（`eyJ*.*.*`）、`$env:*` / `process.env.*` 凭据赋值、`password:` / `Password=` / `passphrase` 字面量赋值。
- 所有 token、口令均来自隔离库合成账号的本地测试响应（如 `admin/admin123` 等），非生产凭据；为遵守“公开仓库不上传任何 Token/密钥”要求，仍做脱敏处理。

## 1. 已脱敏文件（公开副本中已替换为 `[REDACTED_SYNTHETIC_JWT]` / `[REDACTED_SYNTHETIC_TEST_VALUE]`）

| 文件（evidence/ 相对路径） | 替换处 | 原文件 SHA256 |
|---|---|---|
| `wp-b-assessment/probe-disconnect.js` | credential×1 | `272f9c3c150414950a6a14a9605e74c10f6a4ae2ca1b5c1853ffc205280063e2` |
| `wp-b-assessment/probe-failure-recovery.js` | credential×1 | `fc1229989d4e1bb6ae1d89aca955f9b7f8cc893e2df2c1bec76fd4b0b8260a8f` |
| `wp-b-assessment/probe-happy-idempotency.js` | credential×1 | `3a443c960f07c2cb14434126a3f3cbe584530affe86887ce62baf94d6f940ab7` |
| `wp-d-permissions/login-wpd01_admin.json` | jwt×4 | `f4aef787affa1ed9b82d27a4b53817d4e054e39be7b39542f153d415591597d2` |
| `wp-d-permissions/login-wpd01_inspector.json` | jwt×4 | `91e8fc85ee06c23ed491af2606b76a7bb7ca56fb9eaaafd560a44228be7ee429` |
| `wp-d-permissions/login-wpd01_manager.json` | jwt×4 | `48a18445a967f42cabd3e733c528226ee9a8f86259b01d0c485f82a43ada2389` |
| `wp-d-permissions/login-wpd01_nobind.json` | jwt×4 | `593108e74e33c7fd9678d32f31b6ccec349f6ca795f30acb27a9b430a928eda8` |
| `wp-d-permissions/login-wpd01_noorg.json` | jwt×4 | `85c616592a29aa45e617bccc4b8147dbf4a0da0056eeb625fe23c8b76ab6c606` |
| `wp-d-permissions/login-wpd01_orgA_admin.json` | jwt×4 | `97bca410d6dec7c45647013b867c0a9ed90a9bb31f3ddd12b1dc669caf6f69ea` |
| `wp-d-permissions/login-wpd01_orgA_emp.json` | jwt×4 | `d176564e3bfde17304ef7ef4a94a6e990fe6ba3cb193d5d27cb8d6ddcd69bbcc` |
| `wp-d-permissions/login-wpd01_orgB_admin.json` | jwt×4 | `37726f4addd22acf68581c1547c705a7d2c3659c188fbb3cb77bdb1d434b03f0` |
| `wp-d-permissions/login-wpd01_orgB_emp.json` | jwt×4 | `1ab05b1ddb7c65ec1d6acacb261b89ec4385056b6f976300e54f0e852425dbb9` |
| `wp-d-permissions/login-wpd01_resigned.json` | jwt×4 | `8b2ba0a2d39c460c7f8028b573f23c731c0b7ed1877ee2c1e9950c3a75400cd3` |
| `wp-f-runtime/app/release-a.endpoints.json` | jwt×1 | `a81089ba221349c444c531cde95c386e140ed1470017ea149676e8eb41a5e2eb` |

## 2. 未纳入公开包的文件（本地保留）

| 文件（evidence/ 相对路径） | 大小(字节) | SHA256 | 原因 |
|---|---|---|---|
| `secret-scan-result.json` | 171420 | `7b719aa16eb8306dacfe68c3fedd15c5ffc9247016bfbf48eae70cb26a2d5f09` | 仓库秘密扫描原始命中 JSON（含 629 条命中行的代码预览/示例口令字面量），不公开；结论摘要见 RELEASE-READINESS §3 与配置审计报告 |
| `wp-d-permissions/express.pid` | 7 | `d5b9e246100a459a203ed8986c2897355619b6afc1a6afea31b5e4f6ff24541b` | runtime pid file（无证据价值） |
| `wp-f-runtime/app/release-a-restart.pid` | 7 | `1ed1d5cd5293d81ab6bff03ce9b2d7ba989076aed3255c58e276e5c41a9476d4` | runtime pid file（无证据价值） |
| `wp-f-runtime/app/release-a.pid` | 7 | `0a9545a30738e8bbc023e1b3fa60a6958d7053f88e4450b6a9bb7932a2acf7b8` | runtime pid file（无证据价值） |
| `wp-f-runtime/app/release-b-baddb.pid` | 7 | `1a13cdf7330f7e8db435b9ca15ef7e7247219165b9955f42eb8f4f753176b97b` | runtime pid file（无证据价值） |
| `wp-f-runtime/app/release-c-badport.pid` | 7 | `18fa3591a0df7e7b20b5cfd8ea13834453f2f1353d7edbc356736738f570315b` | runtime pid file（无证据价值） |
| `wp-f-runtime/db/test_hse_fix01_fgate.dump` | 1053804 | `e01cacd9f8a7e2799736bcf1eafb9b7aba1da9816b3f5048ab1a21abe4001b43` | binary pg_dump of isolated synthetic DB（含测试库用户口令哈希），不公开；本地证据目录保留 |
| `wp-f-runtime/fp/fp-baseline.dump` | 65817 | `e18cea56d37491b67654f63826c9648f1b8cca1219889ce9e61e565973e76d3b` | binary pg_dump of isolated synthetic DB（含测试库用户口令哈希），不公开；本地证据目录保留 |
| `logs/secret-scan.log` | — | — | 仓库秘密扫描原始命中清单（含待复核字面量与示例口令），不公开；结论摘要见 `SPRINT13FIX01-RELEASE-READINESS.md` / 配置审计报告 |
| `scripts/tools/wp-f/sample-token.txt`（本地 `tools/wp-f/`） | 227 | — | 用隔离库合成账号签发的 JWT 样本（供 WP-F 端点探针使用），按“不上传任何 Token”要求不纳入公开包 |

## 3. 其余扫描结果

- 除上表文件外，未发现其他 JWT、凭据赋值或私钥模式命中。
- `logs/`、`deliverables/`、`scripts/` 中出现的 `admin/admin123`、`sprint10_manager/admin123` 等为隔离库 `test_hse_fix01_*` 合成测试账号（种子自既有合成 dump），非生产账号、非生产凭据；真实 COS/生产密钥不存在于本包。
- 本包不含任何生产数据库导出、生产 `.env`、生产密钥、生产业务数据；全部证据来自隔离 PG `127.0.0.1:55432` 与隔离 Express 端口 15841–15849、Vite 5193、Chrome CDP 9343。
