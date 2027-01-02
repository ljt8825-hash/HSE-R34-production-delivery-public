# 06 · Nginx / HTTPS-TLS / 安全头 / 反代 / 进程运行态核查清单

> 项目：HSE-GO-LIVE-ACCELERATION-03 · PRODUCTION-READINESS
> 状态基线：**NOT_RUN / NOT_VERIFIED** —— 本轮未在生产宿主读取 Nginx 配置、未探测生产域名、未核验证书链；示例域名 `api.example.example` 为占位符。
> 适用范围：边缘 Nginx（HTTPS 终结、反代到后端 localhost）、安全响应头、TLS 配置、进程管理方式（systemd / PM2 / Compose）。

## 1. 只读安全声明

- 本轮不修改 Nginx 配置、不 reload、不重启 Nginx/后端进程、不轮换证书。
- 核查以只读查看配置语法、只读读取配置元数据、只读回环探测健康接口为主；不打印证书私钥、不打印环境变量取值。
- 状态取值：`PASS / FAIL / NOT_RUN / NOT_VERIFIED / BLOCKED`；本轮生产项默认 `NOT_RUN/NOT_VERIFIED`。

## 2. Nginx 与反代核查表

| 编号 | 检查项 | 期望判据 | 核查方式（只读） | 状态 | 备注/缺口 |
|---|---|---|---|---|---|
| NGX-01 | Nginx 进程运行态 | 主进程 + worker 进程存在；由 systemd（或等价进程管理器）托管并可自动拉起 | 只读 `systemctl status nginx` / `ps` | NOT_VERIFIED | 未在生产宿主执行 |
| NGX-02 | 配置语法有效 | `nginx -t` 语法测试通过，无告警 | 只读语法测试 | NOT_VERIFIED | 配置未读取 |
| NGX-03 | 反代到后端 localhost | `proxy_pass` 指向 `127.0.0.1:<后端端口>`，后端不对公网直暴露 | 只读查看反代配置 | NOT_VERIFIED | 后端绑定地址待核 |
| NGX-04 | 后端端口绑定 | 后端仅监听回环地址；无 `0.0.0.0` 直暴露的业务端口 | 只读 `ss -tlnp` | NOT_VERIFIED | — |
| NGX-05 | 反向代理头透传 | 正确透传 `Host`、`X-Forwarded-For`、`X-Forwarded-Proto`，不丢失原始协议 | 只读核对配置 | NOT_VERIFIED | — |
| NGX-06 | 代理超时与体限 | 超时、`client_max_body_size` 与业务上传/附件需要匹配；无过宽限制 | 只读核对配置 | NOT_VERIFIED | 附件大小限制待确认 |
| NGX-07 | 静态资源与 API 分流 | 前端静态资源与 `/api/` 路由分流清晰，不存在 API 落到静态兜底 | 只读核对 location 配置 | NOT_VERIFIED | — |
| NGX-08 | 错误页与降级 | 后端不可用时返回受控 5xx，不泄露后端版本/路径 | 只读核对错误页配置 | NOT_VERIFIED | — |

## 3. HTTPS / TLS 配置核查表

| 编号 | 检查项 | 期望判据 | 状态 | 备注/缺口 |
|---|---|---|---|---|
| TLS-N-01 | HTTPS 终结 | 443 提供 HTTPS；80 强制跳转 HTTPS，不提供明文业务访问 | NOT_VERIFIED | 生产域名未探测 |
| TLS-N-02 | 证书有效 | 叶子证书在有效期内，链完整，SAN 覆盖站点域名 | NOT_VERIFIED | 证书链 NOT_VERIFIED |
| TLS-N-03 | 证书签发者 | 由受信 CA 签发；非自签/过期/临期 | NOT_VERIFIED | — |
| TLS-N-04 | 协议版本 | 仅允许 TLSv1.2 / TLSv1.3；禁用 TLSv1.0/1.1 | NOT_VERIFIED | 托管/边缘配置待核 |
| TLS-N-05 | 密码套件 | 仅保留强套件；排除弱密钥与过时加密算法 | NOT_VERIFIED | — |
| TLS-N-06 | HTTP 跳转 | 80 端口 301 跳转到 HTTPS；无混合内容（HTTP 资源嵌入 HTTPS 页面） | NOT_VERIFIED | — |
| TLS-N-07 | 证书轮换 | 存在轮换流程与临期告警；轮换不中断业务 | NOT_RUN | 流程项 |

## 4. 安全响应头核查表

| 编号 | 检查项 | 期望判据 | 状态 | 备注/缺口 |
|---|---|---|---|---|
| SEC-01 | HSTS | 返回 `Strict-Transport-Security`（含 `max-age`、`includeSubDomains`，按需 `preload`） | NOT_VERIFIED | 未读取响应头 |
| SEC-02 | 防点击劫持 | `X-Frame-Options: DENY/SAMEORIGIN` 或 CSP `frame-ancestors` | NOT_VERIFIED | — |
| SEC-03 | MIME 嗅探 | `X-Content-Type-Options: nosniff` | NOT_VERIFIED | — |
| SEC-04 | 内容安全策略 | 配置合理的 `Content-Security-Policy`，限制脚本/资源来源 | NOT_VERIFIED | — |
| SEC-05 | 引用策略 / 权限策略 | `Referrer-Policy`、`Permissions-Policy` 按需收紧 | NOT_VERIFIED | — |
| SEC-06 | 版本泄露 | 响应头不暴露 Nginx/后端版本号、框架指纹 | NOT_VERIFIED | — |
| SEC-07 | Cookie 安全属性 | 会话 Cookie 含 `Secure`、`HttpOnly`、`SameSite` | NOT_VERIFIED | — |

## 5. 后端进程运行态核查表

| 编号 | 检查项 | 期望判据 | 核查方式（只读） | 状态 |
|---|---|---|---|---|
| PRC-01 | 进程管理器 | 生产采用单一进程管理方式（原生 Node + systemd 优先）；记录实际形态 | 只读查看 systemd unit / PM2 / Compose | NOT_VERIFIED |
| PRC-02 | 单一监听实例 | 同一后端仅一个监听进程/端口，无重复实例抢写 | 只读 `ss`/`ps` | NOT_VERIFIED |
| PRC-03 | 开机自启 | 服务已 enabled，宿主重启后自动拉起 | 只读 `systemctl is-enabled` | NOT_VERIFIED |
| PRC-04 | 异常自动拉起 | 进程退出后由管理器在秒级自动重启；重启次数可观测 | 只读核对 unit/PM2 配置与状态 | NOT_VERIFIED |
| PRC-05 | Worker 进程 | 异步 Worker 独立进程运行；崩溃可恢复；不与 API 进程混部写同一链路 | 只读查看进程与状态 | NOT_VERIFIED |
| PRC-06 | 日志与轮转 | 进程日志落盘并配置轮转，不无限增长；stderr/stdout 有归集 | 只读查看日志目录与轮转配置 | NOT_VERIFIED |
| PRC-07 | 用户权限 | 后端以专用低权限运行账号启动，不以 root 运行 | 只读核对进程属主 | NOT_VERIFIED |

## 6. 典型只读核查命令（在授权宿主执行，本轮不执行）

- 进程与自启：`systemctl status nginx hse-express hse-worker`、`systemctl is-enabled ...`
- 端口监听：`ss -tlnp`
- 配置语法：`nginx -t`
- 配置只读查看：`nginx -T`（输出含配置全文；复核时注意脱敏，不在交付物中留存敏感段）
- 本地健康探测：`curl -sS -o /dev/null -w '%{http_code}' http://127.0.0.1:<端口>/api/health`
- TLS 线上探测（授权隔离网络）：`openssl s_client -connect api.example.example:443 -servername api.example.example`

## 7. 本轮缺口与未验证项

- Nginx 进程态、反代绑定、配置语法、安全头、TLS 协议/套件/证书链：**NOT_VERIFIED**。
- 后端进程管理器形态（systemd / PM2 / Compose）、单一实例、自启与自动拉起：**NOT_VERIFIED**。
- 安全头与 Cookie 属性：**NOT_VERIFIED**。
- 未在生产宿主执行任何命令，未修改配置，未 reload 或重启任何服务。
