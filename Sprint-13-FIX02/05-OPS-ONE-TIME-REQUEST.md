# 05-OPS-ONE-TIME-REQUEST — 运维一次性交付与部署实施清单

候选：`a585862f3b0b275b8f7bcd4ae52072dafd94230c`；本机隔离验证已通过原生 PG/Express 路径，Docker Compose 运行态未验证。责任方：运维（主责）+ 发布审批人 + 后端/安全复核。**未获生产变更审批前不得在生产执行安装、重启、改 Nginx、改端口、改环境变量或切流。**

## 1. 正式部署材料与本机/外部任务分类

| 项 | 候选要求/现状 | 分类 | 责任/验收 |
| --- | --- | --- | --- |
| Node 运行版本 | 本机 v22.23.2；候选服务端 `package.json` 需 Node 22；生产容器/主机版本须 ≥22 且 LTS | 本机已验证；生产需只读核验 | 运维回传 `node -v`，版本与镜像 digest |
| 前后端构建产物 | 服务端 `node --check app.js` 可验证；Vben 本机 `pnpm run build:naive` exit=0，dist 429 文件 7,825,276 bytes，index.html sha256 `c566ea1b...`；生产需用候选 SHA 重新构建并归档 SHA256 | 本机 PASS；生产构建需授权执行 | 产物清单+SHA256+构建日志 |
| Docker Compose 正式配置 | 仓库 `deploy/docker-compose.production.yml`；本机无 Docker，**NOT_RUN**；需按方案安装 Docker 或到授权预发/隔离主机执行；包含前端/后端/worker/db/健康检查/备份 profile | 本机不可验证；需授权预发或运维主机执行 | `docker compose config`、up 日志、health、重启/重建持久性、备份 profile |
| 环境变量与秘密注入 | 仅注入进程环境变量或平台 secret；启动时缺 `JWT_SECRET/JWT_REFRESH_SECRET` 会 fail-closed；变量名见 §2，不在公开证据写值 | 本机合成值验证 fail-closed；生产由运维/密钥平台注入 | 只回传变量名/是否配置/指纹前缀，不回传秘密值；轮换记录 |
| Nginx / HTTPS | 终止 TLS、反代 Express API 与前端静态站，仅暴露 443/必要 80→443；禁止暴露 PG 端口与 Worker 管理接口；保留原始 Host/转发头；上传体量限制符合附件需求 | 生产只读核验 + 运维授权修改 | `nginx -T` 脱敏、证书有效期、HTTPS 探测、安全头 |
| systemd 或容器运行 | 二选一：Compose（推荐按正式文件）或 systemd 管控后端/Worker；配置重启策略、日志轮转、非 root 用户、只读挂载（可行时） | 生产授权执行 | unit/compose 文件、`systemctl status`/`docker compose ps`、失败自启记录 |
| 日志/健康检查/告警 | `/api/health` 匿名 200 最小信息；后端/Worker/DB 日志集中与脱敏；健康探针失败告警、重启策略、磁盘/备份失败告警；不打印 token/密码/Authorization | 本机 health PASS；生产告警需运维 | 探针配置、告警规则、演练告警截图/日志 |
| 数据库连接池/资源限制 | `DB_HOST/DB_PORT/DB_NAME/DB_USER/DB_PASSWORD`、`DB_POOL_MAX` 等；生产按实例规格设置 max connections、内存/CPU/ pids 限制；Worker 与 API 分开限流 | 生产需运维/DBA 联合确认 | 参数清单、压测/估算、`pg_stat_activity` 上限核对 |
| 附件存储与访问控制 | 本机 `ATTACHMENT_STORAGE=mock`（仅逻辑）；生产必须切换真实 COS 或受控存储，最小权限、预签名过期、对象路径隔离、病毒/类型校验、生命周期与删除审计；**真实 COS NOT_RUN** | 安全/运维授权验证 | 测试桶 put/get/delete/预签名/越权拒绝记录 |
| 备份周期、保留、恢复演练 | 本机 `pg_dump -Fc`+restore 验证 169 表/630 行完全一致；生产须明确全量/增量/WAL/PITR、保留天数、异地副本、加密、恢复 RPO/RTO、每周期恢复演练 | 本机逻辑 PASS；生产制度与 PITR 待运维/DBA | 备份策略文档、最近成功备份 SHA256、恢复演练报告、告警 |
| 回滚步骤与验证 | 应用回滚到上一批准镜像/提交；数据库迁移按各 SQL 配对 rollback，回滚前备份、回滚后指纹对账；自动考核保持关闭 | 隔离回滚 PASS；生产窗口需审批 | 回滚 runbook、演练日志、回滚后健康/指纹 |
| 旧 H5 直接写飞书入口关闭 | 候选代码反向写默认拒绝/写入口 410，唯一写者为 Outbox Worker；生产需关闭旧 H5 直写路径、旧 Cloudflare Worker/旧定时任务写权限、回收旧 token | 代码检测 PASS；生产关闭需运维授权 | 关闭前后匿名/鉴权探测、旧入口 403/404/410、飞书权限只读确认 |

## 2. 环境变量清单（仅变量名，禁止回传值）

- 运行：`NODE_ENV`、`PORT`、`CORS_ORIGINS`、`LOG_LEVEL`
- 数据库：`DB_HOST`、`DB_PORT`、`DB_USER`、`DB_PASSWORD`、`DB_NAME`、`DB_POOL_MAX`（及代码实际使用的连接池/SSL 变量）
- 认证：`JWT_SECRET`、`JWT_REFRESH_SECRET`、`JWT_ACCESS_EXPIRES_IN`（如需）
- 同步与集成：`FEISHU_SYNC_ENABLED`、`FEISHU_APP_ID`、`FEISHU_APP_SECRET`、`FEISHU_BITABLE_APP_TOKEN`、`COORDINATION_BITABLE_APP_TOKEN`、`FEISHU_*`（以实际注入清单为准）、`REVERSE_WRITE_ENABLED=false`
- 附件/其他：`ATTACHMENT_STORAGE`、`COS_*`、`WPS_GRID_SYNC`、`AI_PROVIDER`、`PYTHON_PATH`（不启用智能导入可留空但不影响主链）
- Worker 相关：`OUTBOX_*`（如有，按源码/运维清单）
- 生产秘密由密钥平台/运维一次性注入，轮换后仅报告“已配置+指纹前 6 位+轮换时间”，不写入任何报告/ZIP。

## 3. 运维一次性交付请求（请一次回复全部）

1. **只读盘点**（不修改）：OS/内核、Node/容器/PG 版本与扩展、监听端口、systemd/容器清单、Nginx 配置脱敏摘要、证书到期、现有环境变量名（不输出值）、PG 当前连接与备份状态、旧 H5/Cloudflare Worker/定时任务清单。命令示例：`node -v`、`docker version`/`docker compose version`、`systemctl list-units --type=service`、`ss -lntp`、`nginx -T`（脱敏）、`psql -Atc "select version()"`、`crontab -l`。
2. **部署演练**：在授权隔离/预发主机用候选 SHA 构建产物，执行 `docker compose -f deploy/docker-compose.production.yml --env-file <隔离env> config`、`up -d`、health、重启/容器重建持久性、备份 profile、`deploy/deploy.sh`/`deploy/rollback.sh` 失败回滚；回传命令、退出码、日志、构建产物及 ZIP SHA256。
3. **生产变更审批包**：Nginx/HTTPS、systemd/Compose、环境变量秘密注入、端口/防火墙、日志告警、备份周期与保留、旧入口关闭、切换与回滚窗口、责任人、回退触发条件。
4. **验收回执**：`nginx -T` 脱敏结果、HTTPS 探测、health、服务状态、备份成功与恢复演练、旧入口关闭探测、监控告警截图/日志、生产变更审批号。

## 4. 严禁

不得在未授权时改生产 Nginx/systemd/端口/环境变量/防火墙；不得输出秘密值；不得把本机合成密钥用于生产；不得将生产数据库端口暴露公网；不得以新增脱敏提交或本机隔离轮换替代生产轮换证明。