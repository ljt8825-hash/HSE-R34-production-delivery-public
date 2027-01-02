# 02 · 腾讯云 PostgreSQL TLS 配置与连接核查清单

> 项目：HSE-GO-LIVE-ACCELERATION-03 · PRODUCTION-READINESS
> 状态基线：**NOT_RUN / NOT_VERIFIED** —— 本清单尚未在生产环境执行，生产证书链 **NOT_VERIFIED**，未连接生产网络、未读取生产证书。
> 适用范围：HSE Express 后端 → 腾讯云 PostgreSQL 的数据库 TLS 连接；Nginx/HTTPS 层见 `06-nginx-tls-process-checklist.md`。
> 示例域名：`db.example.example`、`api.example.example` 均为占位符，不代表真实生产地址。

## 1. 只读安全声明

- 本清单仅用于**发布前准备与核查口径固化**，不包含任何生产变更命令；不要求也不允许在本轮执行线上改配置、换证书、重启实例。
- 核查动作以只读为主：读取环境变量名与路径（**不打印取值**）、只读查看证书元数据、只读查看连接状态；任何证书轮换/参数调整均需另行授权并走变更单。
- 清单中不记录、不填写任何密码、Token、CA 私钥、证书私钥内容；示例路径使用占位。
- 状态取值约定：`PASS`（实测通过）、`FAIL`（实测不通过）、`NOT_RUN`（未执行）、`NOT_VERIFIED`（条件受限/无法核验）、`BLOCKED`（外部授权阻断）。本轮所有生产项默认 `NOT_RUN/NOT_VERIFIED`。

## 2. TLS 连接模式语义（DB_SSLMODE）

PostgreSQL 客户端连接 TLS 的 `sslmode` 语义必须与生产配置一致；禁止 `disable` / `allow` 出现在生产连接串中。

| 模式 | 是否加密 | 是否校验 CA | 是否校验主机名 | 生产适用性 | 备注 |
|---|---|---|---|---|---|
| `disable` | 否 | 否 | 否 | 禁止 | 明文传输，凭据与业务数据可被窃听 |
| `allow` | 可选（先尝试非加密） | 否 | 否 | 禁止 | 可降级为明文 |
| `prefer` | 可选 | 否 | 否 | 禁止 | 默认尝试 TLS 但不强制，失败可回退明文 |
| `require` | 是 | 否 | 否 | 不推荐 | 仅加密，存在中间人风险（不验 CA） |
| `verify-ca` | 是 | 是（校验证书链与受信 CA） | 否 | 可用（建议） | 防止伪造证书，但不校验主机名 |
| `verify-full` | 是 | 是 | 是（CN/SAN 与主机名一致） | **推荐** | 最强校验，生产应优先采用 |

## 3. 环境变量与配置项核查（只核对名称/路径/存在性，不打印取值）

| 编号 | 检查项 | 期望判据 | 核查方式（只读） | 状态 | 备注/缺口 |
|---|---|---|---|---|---|
| TLS-01 | 生产连接串未使用 `disable/allow/prefer` | `DB_SSLMODE` 取值为 `verify-full`（或最低 `verify-ca`） | 读取部署环境变量名；禁止打印连接串与密码 | NOT_VERIFIED | 生产环境变量未读取 |
| TLS-02 | CA 证书路径已配置 | `DB_SSLROOTCERT` 或 `DB_SSL_CA_PATH` 指向受信 CA 证书文件（PEM），路径存在且可读 | 只读 `stat`/`ls -l` 路径；不输出文件内容 | NOT_VERIFIED | 路径未在生产核对 |
| TLS-03 | CA 证书与云数据库签发 CA 一致 | 证书指纹/签发者与腾讯云控制台公布的 CA 一致 | 只读比对证书指纹（`openssl x509 -fingerprint`），不上传私钥 | NOT_VERIFIED | 需云控制台授权只读查看 |
| TLS-04 | 主机名校验开启 | `verify-full` 下连接主机名命中证书 CN/SAN；不使用 IP 直连绕过 | 只读核对证书 SAN 与连接目标 | NOT_VERIFIED | 示例目标 `db.example.example` |
| TLS-05 | 证书链完整 | 服务器证书 → 中间 CA → 根 CA 链完整，无缺失证书 | `openssl s_client -connect db.example.example:5432 -starttls postgres`（仅在授权隔离网络执行） | NOT_VERIFIED | 本轮未连接生产 |
| TLS-06 | 明文连接被拒绝 | 生产库对非 TLS 连接不接受；服务端 `ssl=on`，未授权账号无法明文登录 | 只读查看 pg_settings（见 SQL 01 第 7.1 节）；禁止在生产实测明文登录 | NOT_VERIFIED | 托管侧策略可能由云平台管控 |
| TLS-07 | 证书有效期未临近过期 | 叶子证书剩余有效期 ≥ 30 天（建议 ≥ 60 天），无过期/临期证书 | 只读读取证书 `notAfter` | NOT_VERIFIED | 轮换窗口需提前规划 |
| TLS-08 | 证书轮换流程 | 存在轮换窗口、旧 CA 回收、回退方案；轮换期间双 CA 并行受信 | 核对变更记录/Runbook 文档 | NOT_RUN | 流程项待补 |
| TLS-09 | 禁用弱 TLS/弱套件 | 服务端最小协议版本 ≥ TLSv1.2；不允许 TLSv1.0/1.1 与弱密码套件 | 只读查看 `ssl_min_protocol_version` 与云平台配置 | NOT_VERIFIED | 托管默认值需在控制台核验 |
| TLS-10 | 应用侧不关闭校验 | 客户端配置未设置 `rejectUnauthorized:false` / `sslmode=require` 兜底 | 只读审核生产构建配置与连接代码 | NOT_VERIFIED | 本地代码审阅范围，生产运行态未核验 |

## 4. CA / 主机名 / 证书链核验要点

1. **CA 核验**：客户端持有的 CA 证书必须能够签发服务器证书；链中任一中间证书缺失即判 FAIL。
2. **主机名核验**：`verify-full` 会校验连接主机名是否出现在证书 CN 或 SAN 扩展中；使用 IP 地址、内网别名、自签证书均可能导致校验失败。
3. **证书链**：顺序为「叶子证书（服务器）→ 中间 CA → 根 CA」；根 CA 可内置在客户端受信库中，不必随链下发。
4. **指纹比对**：只读记录证书 SHA1/SHA256 指纹用于跨环境比对；不得把证书私钥或私钥指纹纳入交付证据。

## 5. 常见错误码与现象（供排查对照，不在本轮复现）

| 错误现象（典型） | 可能原因 | 处置方向（需授权） |
|---|---|---|
| `certificate verify failed: self signed certificate` | CA 不匹配或未配置 `sslrootcert` | 核对 CA 路径与签发 CA，禁止关闭校验绕过 |
| `certificate verify failed: Hostname mismatch` | 证书 SAN/CN 与连接主机名不一致 | 使用证书覆盖的主机名，或更新证书 SAN |
| `server certificate does not support verify-ca/verify-full` | 服务端证书为自签/内部签发 | 更换受信 CA 签发证书 |
| `SSL connection has failed` | 网络中断开 TLS 协商、套件不兼容 | 核对网络策略与 TLS 版本/套件 |
| `no root CA certificate has been specified` | 未配置 CA 路径 | 配置 `DB_SSLROOTCERT` / `DB_SSL_CA_PATH` |
| 连接成功但链路非加密 | `sslmode=require` 之外未强制，或客户端降级 | 收紧为 `verify-full`，复核服务端拒绝明文 |

## 6. 本轮缺口与未验证项

- 生产 `DB_SSLMODE`、CA 路径、证书链、有效期、主机名一致性：**NOT_VERIFIED**（未读取生产环境、未连接生产实例）。
- 腾讯云控制台侧 TLS 策略、最小协议版本、弱套件禁用：**EXTERNAL_BLOCKED / NOT_VERIFIED**，需具备只读权限的账号在控制台核对。
- 证书轮换窗口与双 CA 并行受信方案：**NOT_RUN**，待变更计划落地后复核。
- 本清单不含任何真实凭据、真实域名、私钥内容；后续证据回填时同样遵守该约束。
