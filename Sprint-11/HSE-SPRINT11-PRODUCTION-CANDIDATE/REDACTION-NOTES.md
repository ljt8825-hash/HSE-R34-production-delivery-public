# 公开上传脱敏与排除说明（REDACTION-NOTES）

- 原始证据位于本地 `F:\hse-sprint11\evidence\`，未改动；本目录 `evidence/` 为面向公开仓库的副本。
- 扫描范围：`F:\hse-sprint11\evidence\` 全部文件，模式：JWT（`eyJ*.*.*`）、`JWT_SECRET/DB_PASSWORD/POSTGRES_PASSWORD` 赋值、连接串、私钥、GitHub/云凭据前缀、`client_secret`。
- 所有 token、口令均来自隔离库合成账号的本地测试响应，非生产凭据；为遵守“公开仓库不上传任何 Token/密钥”要求，仍做脱敏处理。

## 1. 已脱敏文件（公开副本中已替换为 `[REDACTED_SYNTHETIC_JWT]` / `[REDACTED_SYNTHETIC_TEST_VALUE]`）

| 文件（evidence/ 相对路径） | 替换的 JWT 处数 | 其他处理 | 原文件 SHA256 |
|---|---|---|---|
| `wp-a-accident-violation/login-admin.json` | 3 | - | `e9892f478df9a143f92923569eabd29b7a7e363e28e93cce905a2a1aaf4b6282` |
| `wp-a-accident-violation/login-employee.json` | 3 | - | `8ccc609103887b7c581a9a4f5123c968ef9fbb33ea9029c9aa05a92c1312e33e` |
| `wp-a-accident-violation/login-manager.json` | 3 | - | `fcf89428d11fe7883a9525f6a1f5fdf71d61f2b2e717188dc868e4e805e94173` |
| `wp-c-pc/login-admin.json` | 3 | - | `4b6be1e9a3e29a6a15278bfb63d329781284659bcc989833290c62e637d897cd` |
| `wp-c-pc/login-manager.json` | 3 | - | `b34cf20dc8f6828bb5a90c525bf90dff2de8e13be9a6d69d9e4ddb2f4d678602` |
| `wp-d-org-miniprogram/launch-express.ps1` | 0 | env secret assignment redacted | `5c2a076788ee39e93da5b970fb3c00a7f5a79bbe78fbb54b5bdf89f58eb07d50` |
| `wp-d-org-miniprogram/login-nobind_wx.json` | 3 | - | `b119b06687676bf4a4a8e446538607c7f6844734c4e8f18e2d63d9907a8c2af4` |
| `wp-d-org-miniprogram/login-wpd11_admin.json` | 3 | - | `ee9deb1034541563a0d312110710b76a9c8cdea2a408c0b7378d1a755601d3b8` |
| `wp-d-org-miniprogram/login-wpd11_inspector.json` | 3 | - | `b6ece353796c84d533088ca180d766efa3c91ca5d107f9131911a93e03b4e5dd` |
| `wp-d-org-miniprogram/login-wpd11_manager.json` | 3 | - | `18e03a91c3f75cbf82474be204b8d99f7ffe87767933e9efa203714061a4cb7e` |
| `wp-d-org-miniprogram/login-wpd11_nobind.json` | 3 | - | `2a4aa7498385c378728c8a3159ff7fd7f04878bc3d424c5a18b38beea9b31dd1` |
| `wp-d-org-miniprogram/login-wpd11_orgA.json` | 3 | - | `ecdad6a805a1e626949bb1fda8e8cff64d1311e3034abc877c7fe17dc0cf06df` |
| `wp-d-org-miniprogram/login-wpd11_orgB.json` | 3 | - | `df800c6b2965d540a3127df9e7a0ee9095f49bfbea67a66e702639569836eb69` |
| `wp-d-org-miniprogram/tokens.json` | 6 | - | `eec3e7ecb3c87f987ea71f950fb24ddebb85de8897090f4b4add3416d321c3ad` |

## 2. 未纳入公开包的文件（本地保留）

| 文件（evidence/ 相对路径） | 大小(字节) | SHA256 | 原因 |
|---|---|---|---|
| `wp-a-accident-violation/express.pid` | 7 | `9af35d8caf3b7e8eb75939b77e3a0903f7ae3d4f4a6db4bab54c80a00c53a438` | runtime pid file（无证据价值） |
| `wp-e-release-gates/app/release-a-restart.pid` | 7 | `4ee66cdb9b64ca4d99e3f0a510c11543c0c96512054c55337f317b9036b4659e` | runtime pid file（无证据价值） |
| `wp-e-release-gates/app/release-a-rollback.pid` | 7 | `153f4ce482581c0f5010075c2639f4aed44179303f53ea97aedd434ae8acd761` | runtime pid file（无证据价值） |
| `wp-e-release-gates/app/release-a-rollback2.pid` | 7 | `7eb4b6a85bc9c46e4fc5dc17eb7185392bb4f1f54effe089009ba42327443b3f` | runtime pid file（无证据价值） |
| `wp-e-release-gates/app/release-a.pid` | 7 | `1747d9a8c1a3746529e60ccff6e20163413fc2aed0f423d762a1f6f0a6d39aab` | runtime pid file（无证据价值） |
| `wp-e-release-gates/app/release-b.pid` | 7 | `3e51b21d185a4baec8af205d9968ed7419cdf23f83999723f464ef65a765586f` | runtime pid file（无证据价值） |
| `wp-e-release-gates/app/release-badport.pid` | 7 | `9d31bd9361e964282a089f92c1a15fe6c23a9f0d36c40008daea3911e28b4e16` | runtime pid file（无证据价值） |
| `wp-e-release-gates/db/test_hse_sprint11_gate.dump` | 1053812 | `c6f1f8e5b2cfacb34ba14a292fcadfc3fbc0b5ea24ae2bbf944b48e30d39d89e` | binary pg_dump of isolated synthetic DB（含测试库用户口令哈希），不公开；本地证据目录保留 |

## 3. 其余扫描结果

- 除上表文件外，未发现其他 JWT、口令赋值、连接串、私钥或云凭据。
- `logs/`、`deliverables/` 文档中无 JWT/密钥模式命中。
- 文档中出现的 `admin/admin123`、`sprint10_manager/admin123` 为隔离库合成测试账号（Sprint-10 dump 内经 bcrypt 存储），非生产账号；如公开审阅仍需收紧可在公开仓库替换。
