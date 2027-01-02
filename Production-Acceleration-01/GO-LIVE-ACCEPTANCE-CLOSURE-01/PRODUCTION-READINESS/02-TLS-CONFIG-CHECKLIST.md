# 02 · 腾讯云 PostgreSQL TLS 配置与连接核查清单

> 项目：HSE-GO-LIVE-ACCEPTANCE-CLOSURE-01 · 任务 F · 生产发布准备
> 基线：`a622f43a5c79b543365ce56ffa913827f7ab2fd4`（wt-f / `fix/ac-01-f-readiness`，Tree `86ac4ce9fc7daa02ba92c77740d551c8db274f39`）
> 状态基线：**NOT_RUN / NOT_VERIFIED** —— 未在生产环境执行，生产证书链 **NOT_VERIFIED**，未连接生产网络、未读取生产证书。
> 代码依据（基线只读审查）：`server/config/dbTls.js`、`server/config/db.js`、`server/scripts/lib/pg-tls-policy.cjs`、`deploy/native/env/hse-api.env.example`、`hse-outbox-worker.env.example`。
> 示例域名：`db.example.example`、`api.example.example` 均为占位符。

## 1. 只读安全声明

- 本轮不修改 TLS 配置、不换证书、不重启实例、不连接生产 PG。
- 核查以只读读取配置项名称/路径/存在性、只读查看证书元数据、只读查看本地隔离集群连接状态为主；不打印证书内容、不输出密码/Token。
- 状态取值：`PASS / FAIL / NOT_RUN / NOT_VERIFIED / BLOCKED`；本轮生产项默认 `NOT_RUN/NOT_VERIFIED`。

## 2. 基线代码已固化的 TLS 策略（静态审查结论）

| 项 | 基线实现（只读审查） | 位置 |
|---|---|---|
| 支持模式 | `require` / `verify-ca` / `verify-full`（Node pg 路径） | `server/config/dbTls.js` |
| 生产 fail-closed | `NODE_ENV=production` 时未设置 `DB_SSLMODE` 或 `disable` → 拒绝创建连接池并启动失败 | `db.js` → `dbTls.resolveDbTlsConfig` |
| CA 来源 | `DB_SSLROOTCERT`（优先）/ `DB_SSL_CA_PATH` / 内联 `DB_SSL_CA`；`verify-ca`/`verify-full` 缺 CA → `DB_SSL_CA_FILE_MISSING/UNREADABLE/EMPTY` | `dbTls.js` |
| 校验强度 | `require` → `rejectUnauthorized:false`（仅加密）；`verify-ca`/`verify-full` → `rejectUnauthorized:true`，`verify-full` 校验主机名 | `dbTls.js` |
| 错误码 | `DB_TLS_MODE_REQUIRED` / `DB_TLS_MODE_INVALID:<mode>` / `DB_TLS_DISABLE_*` / `DB_SSL_CA_FILE_*` | `dbTls.js` |
| 错误信息脱敏 | 错误信息只含模式名/原因码/布尔标记；不输出口令、CA 文件内容、私钥、证书主体明细；`db.js` 捕获错误后不回显原始配置 | `db.js`、`dbTls.js` |
| libpq/CLI 包装器 | `pg-tls-policy.cjs` 支持 `require`/`verify-full`/`disable`；`disable` 仅允许显式 synthetic/本机恢复 + 回环 + 非 5432 + `test_*` 库 | `server/scripts/lib/pg-tls-policy.cjs` |
| 环境模板 | API/Worker 模板均为 `DB_SSLMODE=verify-full`，`DB_SSLROOTCERT=/etc/hse/certs/tencent-pg-ca.pem` | `deploy/native/env/*.env.example` |

> 观察项（非阻断，供复核）：libpq/CLI 包装器 `VALID_SSL_MODES` 仅含 `require/verify-full/disable`，未列 `verify-ca`；Node pg 路径支持 `verify-ca`。若 CLI/备份恢复链路使用 `verify-ca` 需另行对齐，否则按 `verify-full` 落地。

## 3. TLS 连接模式语义（DB_SSLMODE）

| 模式 | 加密 | 校验 CA | 校验主机名 | 生产适用性 |
|---|---|---|---|---|
| `disable` | 否 | 否 | 否 | 生产禁止；仅本机合成/隔离测试受限允许 |
| `require` | 是 | 否 | 否 | 不推荐（存在中间人风险） |
| `verify-ca` | 是 | 是 | 否 | 可用（建议） |
| `verify-full` | 是 | 是 | 是（CN/SAN） | **推荐**，与环境模板一致 |

## 4. 生产核查表

| 编号 | 检查项 | 期望判据 | 核查方式（只读） | 状态 | 备注/缺口 |
|---|---|---|---|---|---|
| TLS-01 | 生产 `DB_SSLMODE` | `verify-full`（最低 `verify-ca`）；禁止 `disable/require` | 只读核对生产 env 文件变量名与取值类别（不打印值） | NOT_VERIFIED | 生产 env 未读取 |
| TLS-02 | CA 路径存在且可读 | `DB_SSLROOTCERT`/`DB_SSL_CA_PATH` 指向受控 PEM，权限 0640/0644 root:hse | 只读 `stat`/`ls -l`；不读内容 | NOT_VERIFIED | 路径未在生产核对 |
| TLS-03 | CA 与云数据库签发 CA 一致 | 指纹/签发者与腾讯云控制台公布 CA 一致 | 只读比对证书指纹（`openssl x509 -fingerprint`） | NOT_VERIFIED | 需控制台授权只读查看 |
| TLS-04 | 主机名校验 | `verify-full` 下连接主机名命中 CN/SAN；不用 IP 直连绕过 | 只读核对证书 SAN 与 `DB_HOST` | NOT_VERIFIED | 占位 `db.example.example` |
| TLS-05 | 证书链完整 | 叶子 → 中间 → 根链完整，无缺失 | 隔离网络 `openssl s_client -connect ... -starttls postgres` | NOT_VERIFIED | 本轮未连接生产 |
| TLS-06 | 明文连接拒绝 | 服务端 `ssl=on`；未授权账号无法明文登录；应用侧不回退明文 | 只读 `pg_settings`（SQL 01 第 7.1 节） | NOT_VERIFIED | 托管策略由云平台管控 |
| TLS-07 | 证书有效期 | 叶子证书剩余有效期 ≥ 30 天（建议 ≥ 60 天），无临期 | 只读读取 `notAfter` | NOT_VERIFIED | 轮换窗口待规划 |
| TLS-08 | 证书轮换流程 | 有轮换窗口、旧 CA 回收、双 CA 并行受信、回退方案 | 核对变更记录/Runbook | NOT_RUN | 流程项待补 |
| TLS-09 | 弱协议/弱套件禁用 | 最小协议 ≥ TLSv1.2；禁用 TLSv1.0/1.1 与弱套件 | 只读查看服务端/边缘配置 | NOT_VERIFIED | 托管默认值待核 |
| TLS-10 | 应用侧不关闭校验 | 无 `rejectUnauthorized:false` 兜底；无内联跳过校验开关 | 只读核对生产构建配置与连接代码 | NOT_VERIFIED | 本地代码已审，运行态未核验 |

## 5. 本机已完成的可验证项（隔离环境实测，非生产）

| 项 | 结果 | 证据 |
|---|---|---|
| TLS 策略单元测试（模式/CA/错误码/脱敏） | 27/27 通过，退出码 0 | `logs/01-tls-unit.log` |
| TLS 本地隔离 PG 集成测试（55438/55440 hostssl，真实握手 + `pg_stat_ssl` 核验） | 9/9 通过，退出码 0 | `logs/02-tls-pg-integration.log` |

> 上述仅证明基线代码在本机隔离集群上行为符合策略；不等同于生产证书链、生产 CA 或生产主机名校验已验证。

## 6. 常见错误码与现象（排查对照，不在本轮复现）

| 现象 | 可能原因 | 处置方向（需授权） |
|---|---|---|
| `DB_TLS_MODE_REQUIRED` | 生产未设置 `DB_SSLMODE` | 配置 `verify-full`，禁止关闭校验绕过 |
| `DB_TLS_MODE_INVALID:<mode>` | 模式拼写/取值非法 | 改为 `verify-full` |
| `DB_SSL_CA_FILE_MISSING/UNREADABLE/EMPTY` | CA 路径缺失/不可读/空文件 | 核对受控 CA PEM 路径与权限 |
| `certificate verify failed: self signed certificate` | CA 不匹配或未配 CA | 核对 CA 签发链，禁止关闭校验 |
| `certificate verify failed: Hostname mismatch` | SAN/CN 与主机名不一致 | 使用证书覆盖的主机名或更新 SAN |
| `SSL connection has failed` | 网络/TLS 协商/套件不兼容 | 核对网络策略与协议套件 |

## 7. 本轮缺口与未验证项

- 生产 `DB_SSLMODE`、CA 路径、证书链、有效期、主机名一致性：**NOT_VERIFIED**。
- 云控制台侧 TLS 策略、最小协议版本、弱套件禁用：**EXTERNAL_BLOCKED / NOT_VERIFIED**。
- 证书轮换窗口与双 CA 并行受信：**NOT_RUN**。
- 材料内不含真实凭据、真实域名、私钥；后续证据回填同样遵守该约束。
