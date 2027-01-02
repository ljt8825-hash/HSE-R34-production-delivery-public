# 06 · Nginx / HTTPS-TLS / 安全头 / 反代 / 进程运行态核查清单

> 项目：HSE-GO-LIVE-ACCEPTANCE-CLOSURE-01 · 任务 F · 生产发布准备
> 基线：`a622f43a5c79b543365ce56ffa913827f7ab2fd4`（wt-f / `fix/ac-01-f-readiness`）
> 状态基线：**NOT_RUN / NOT_VERIFIED** —— 未在生产宿主读取 Nginx 配置、未探测生产域名、未核验证书链。
> 代码依据（基线只读审查）：`deploy/nginx/hse.conf`、`deploy/nginx.conf`、`deploy/native/systemd/hse-api.service`、`hse-outbox-worker.service`、`hse-api-readiness.service`、`deploy/native/scripts/deploy-release.sh`、`rollback-release.sh`、`deploy/scripts/worker-health-gate.sh`。

## 1. 只读安全声明

- 本轮不改 Nginx 配置、不 reload、不重启 Nginx/后端进程、不轮换证书。
- 核查以只读查看配置语法、进程态、监听端口、环境文件权限、回环探测健康接口为主；不打印证书私钥、不打印环境变量取值。
- 状态取值：`PASS / FAIL / NOT_RUN / NOT_VERIFIED / BLOCKED`；本轮生产项默认 `NOT_RUN/NOT_VERIFIED`。

## 2. 基线静态审查要点

| 层 | 基线实现（只读审查） | 位置 |
|---|---|---|
| 反代上游 | `upstream hse_backend { server 127.0.0.1:3000; keepalive 32; }` | `deploy/nginx/hse.conf` |
| 端口/跳转 | 80 → 301 HTTPS；443 `ssl http2`；`ssl_protocols TLSv1.2 TLSv1.3` | `deploy/nginx/hse.conf` |
| 安全头 | `X-Frame-Options SAMEORIGIN`、`X-Content-Type-Options nosniff`、`X-XSS-Protection`、`Referrer-Policy`、`Content-Security-Policy` | `deploy/nginx/hse.conf` |
| HSTS | 模板中 `Strict-Transport-Security` 为注释状态（首次启用建议先短时间测试） | `deploy/nginx/hse.conf` |
| 代理头 | `Host`/`X-Real-IP`/`X-Forwarded-For`/`X-Forwarded-Proto` 透传 | `deploy/nginx/hse.conf` |
| 上传限制 | `/api/` 20m；`/uploads/` 50m | `deploy/nginx/hse.conf` |
| 后端服务 | `hse-api.service`：`User=hse`、`Restart=always`、`RestartSec=5`、`NoNewPrivileges`、`ProtectSystem=full`、`PrivateTmp`、`ReadWritePaths` 受限 | `deploy/native/systemd/hse-api.service` |
| Worker | `hse-outbox-worker.service` 独立单元；API 内嵌 Worker 默认关闭 | systemd unit / env 模板 |
| 就绪门禁 | `hse-api-readiness.service`（oneshot）调 `api-readiness-probe.cjs` 探测 `/api/health/ready` | `deploy/native/systemd/` |
| 部署/回滚 | 脚本仅切版本软链 + systemd 重启 + 探针校验；不执行 DB down migration；前置检查 Node 版本/env 占位值/探针可用性 | `deploy/native/scripts/` |

> 观察项（供复核，不改代码）：
> - CSP 当前含 `script-src 'unsafe-inline' 'unsafe-eval'`，生产收紧需评估前端构建是否依赖；HSTS 未启用，灰度期建议先短 `max-age`。
> - `deploy/nginx/hse.conf` 仅对 `location = /api/health` 做了专门代理块；`/api/health/ready` 走通用 `/api/` 反代，需在生产确认两个路径均可达。
> - Runbook 记 Node 24 基线，部署脚本最小主版本门槛为 22；本机实测 Node 22.23.2，生产 Node 运行态 **NOT_VERIFIED**。

## 3. Nginx 与反代核查表

| 编号 | 检查项 | 期望判据 | 核查方式（只读） | 状态 | 备注/缺口 |
|---|---|---|---|---|---|
| NGX-01 | Nginx 进程运行态 | 主/worker 进程存在；由 systemd 托管并可自动拉起 | 只读 `systemctl status nginx` / `ps` | NOT_VERIFIED | 未在生产宿主执行 |
| NGX-02 | 配置语法有效 | `nginx -t` 通过，无告警 | 只读语法测试 | NOT_VERIFIED | 配置未读取 |
| NGX-03 | 反代到后端 localhost | `proxy_pass` 指向 `127.0.0.1:3000`，后端不对公网直暴露 | 只读查看反代配置 | NOT_VERIFIED | 后端绑定地址待核 |
| NGX-04 | 后端端口绑定 | 后端仅监听回环；无 `0.0.0.0` 直暴露业务端口 | 只读 `ss -tlnp` | NOT_VERIFIED | — |
| NGX-05 | 反代头透传 | 正确透传 `Host`/`X-Forwarded-For`/`X-Forwarded-Proto`，不丢原始协议 | 只读核对配置 | NOT_VERIFIED | — |
| NGX-06 | 代理超时/体限 | 超时、`client_max_body_size` 与附件需要匹配；无过宽限制 | 只读核对配置 | NOT_VERIFIED | 附件大小待确认 |
| NGX-07 | 静态/API 分流 | 前端静态资源与 `/api/` 分流清晰，API 不落静态兜底 | 只读核对 location | NOT_VERIFIED | — |
| NGX-08 | 错误页降级 | 后端不可用时返回受控 5xx，不泄露后端版本/路径 | 只读核对错误页配置 | NOT_VERIFIED | — |

## 4. HTTPS / TLS 配置核查表

| 编号 | 检查项 | 期望判据 | 状态 | 备注/缺口 |
|---|---|---|---|---|
| TLS-N-01 | HTTPS 终结 | 443 提供 HTTPS；80 强制跳转 HTTPS，不提供明文业务访问 | NOT_VERIFIED | 生产域名未探测 |
| TLS-N-02 | 证书有效 | 叶子证书在有效期内，链完整，SAN 覆盖站点域名 | NOT_VERIFIED | 证书链 NOT_VERIFIED |
| TLS-N-03 | 证书签发者 | 受信 CA 签发；非自签/过期/临期 | NOT_VERIFIED | — |
| TLS-N-04 | 协议版本 | 仅允许 TLSv1.2/TLSv1.3；禁用 TLSv1.0/1.1 | NOT_VERIFIED | — |
| TLS-N-05 | 密码套件 | 仅保留强套件；排除弱密钥与过时算法 | NOT_VERIFIED | — |
| TLS-N-06 | 无混合内容 | HTTPS 页面不嵌入 HTTP 资源 | NOT_VERIFIED | — |
| TLS-N-07 | 证书轮换 | 有轮换流程与临期告警；轮换不中断业务 | NOT_RUN | 流程项 |

## 5. 安全响应头核查表

| 编号 | 检查项 | 期望判据 | 状态 | 备注/缺口 |
|---|---|---|---|---|
| SEC-01 | HSTS | 按需返回 `Strict-Transport-Security`（含 `max-age`/`includeSubDomains`） | NOT_VERIFIED | 模板当前注释，待灰度启用 |
| SEC-02 | 防点击劫持 | `X-Frame-Options` 或 CSP `frame-ancestors` | NOT_VERIFIED | 模板为 SAMEORIGIN |
| SEC-03 | MIME 嗅探 | `X-Content-Type-Options: nosniff` | NOT_VERIFIED | — |
| SEC-04 | CSP | 合理 `Content-Security-Policy`；收紧 `unsafe-inline/unsafe-eval` 前评估 | NOT_VERIFIED | — |
| SEC-05 | 引用/权限策略 | `Referrer-Policy`、`Permissions-Policy` 按需收紧 | NOT_VERIFIED | — |
| SEC-06 | 版本泄露 | 响应头不暴露 Nginx/后端版本号、框架指纹 | NOT_VERIFIED | — |
| SEC-07 | Cookie 安全属性 | 会话 Cookie 含 `Secure`/`HttpOnly`/`SameSite` | NOT_VERIFIED | — |

## 6. 后端进程运行态核查表

| 编号 | 检查项 | 期望判据 | 核查方式（只读） | 状态 |
|---|---|---|---|---|
| PRC-01 | 进程管理器 | 生产为原生 Node + systemd（`hse-api`/`hse-outbox-worker`）；记录实际形态 | 只读 unit / `ps` | NOT_VERIFIED |
| PRC-02 | 单一监听实例 | 同一后端仅一个监听进程/端口，无重复实例抢写 | 只读 `ss`/`ps` | NOT_VERIFIED |
| PRC-03 | 开机自启 | 单元 `enabled`，宿主重启后自动拉起 | 只读 `systemctl is-enabled` | NOT_VERIFIED |
| PRC-04 | 异常自动拉起 | 退出后由管理器秒级重启；重启次数可观测 | 只读核对 unit/状态 | NOT_VERIFIED |
| PRC-05 | Worker 进程 | 异步 Worker 独立进程；崩溃可恢复；不与 API 混部写同一链路 | 只读查看进程与状态 | NOT_VERIFIED |
| PRC-06 | 日志与轮转 | 进程日志落盘并配置轮转，不无限增长；stderr/stdout 有归集 | 只读查看日志目录与轮转配置 | NOT_VERIFIED |
| PRC-07 | 运行账号 | 后端以专用低权限账号（`hse`）启动，不以 root 运行 | 只读核对进程属主 | NOT_VERIFIED |

## 7. 典型只读核查命令（授权宿主执行，本轮不执行）

- 进程与自启：`systemctl status nginx hse-api hse-outbox-worker`、`systemctl is-enabled ...`
- 端口监听：`ss -tlnp`
- 配置语法：`nginx -t`
- 配置只读查看：`nginx -T`（输出含配置全文；复核时注意脱敏，不在交付物留存敏感段）
- 本地健康探测：`curl -sS -o /dev/null -w '%{http_code}' http://127.0.0.1:3000/api/health`、`/api/health/ready`
- 就绪探针：`node server/scripts/api-readiness-probe.cjs --url http://127.0.0.1:3000/api/health/ready`

## 8. 本轮缺口与未验证项

- Nginx 进程态、反代绑定、配置语法、安全头、TLS 协议/套件/证书链：**NOT_VERIFIED**。
- 后端进程管理器形态、单一实例、自启与自动拉起、运行账号：**NOT_VERIFIED**。
- 安全头与 Cookie 属性：**NOT_VERIFIED**。
- 未在生产宿主执行任何命令，未改配置，未 reload 或重启任何服务。
