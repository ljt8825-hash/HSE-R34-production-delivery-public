# 生产部署与只读盘点 Runbook（Sprint-10）

> 所有生产操作必须等待用户另行授权。本文件仅为方案与命令清单，本轮未执行任何生产操作。

## 1. 生产环境只读盘点（运维执行并回传脱敏结果）

要求：不输出密码、Token、私钥、完整连接串（含密码的 URL）；只回传命令输出经脱敏后的文本。

```bash
# 1) OS / 硬件 / 磁盘
lsb_release -a; uname -a; nproc; free -h; df -h

# 2) 运行时版本
node -v; npm -v; git --version; psql --version 2>/dev/null || true

# 3) 服务与进程（仅查看）
systemctl list-units --type=service --state=running | grep -Ei 'hse|nginx|postgres|pm2|node' || true
pm2 list 2>/dev/null || true
ps -eo pid,user,args | grep -Ei 'node|hse|pm2|nginx' | grep -v grep

# 4) Nginx 与证书（仅查看；不要输出含密钥路径以外的敏感值）
nginx -T 2>/dev/null | grep -E 'server_name|listen|proxy_pass|ssl_certificate|root|location' | head -200
for f in $(nginx -T 2>/dev/null | grep -E 'ssl_certificate ' | awk '{print $2}' | tr -d ';'); do
  [ -f "$f" ] && openssl x509 -in "$f" -noout -subject -issuer -dates
done

# 5) 实际部署目录与版本（注意 /opt/hse-readonly 只是只读镜像，不能当生产运行代码）
readlink -f /proc/$(pgrep -f 'server/app.js' | head -1)/cwd 2>/dev/null || true
for d in /opt/hse* /srv/hse* /var/www/hse* /opt/h5-mobile; do
  [ -d "$d" ] && echo "== $d ==" && (cd "$d" && git rev-parse HEAD 2>/dev/null || true; git status --porcelain 2>/dev/null | head)
done

# 6) PostgreSQL 版本、连接来源（只看名称与是否存在，不打印值）、迁移账本
sudo -u postgres psql -Atc 'select version();' 2>/dev/null || true
# 环境配置文件仅列出“变量名”和“是否为空”，绝不 cat 值：
# 例：grep -E '^[A-Z0-9_]+=' /etc/hse/express.env | sed -E 's/=.*/=<REDACTED>/'
# 迁移账本（只读）：
# sudo -u postgres psql -d <DB> -c "select version,name,applied_at from public.schema_migrations order by version;"

# 7) Node 版本与候选要求比对
# 候选 server/package.json engines / Dockerfile 要求由评审人对照 node -v 结果
```

补充：检查 H5 是否仍有直连飞书写路径（查看实际对外部署的 H5/Worker 配置、Cloudflare Worker 路由；不要修改）；`/opt/h5-mobile` 不得当作已接入 Express/PG 的新架构。

## 2. 生产部署前置条件（全部满足才申请授权）

1. ChatGPT 独立验收通过并撤回 `PASS_WITH_GAPS` 阻断。
2. 双底座权威 Schema/DDL/契约交付完成，DBA 审核 `sql/sprint10_*.sql` 与迁移账本。
3. 运维只读盘点完成，Node/PG/Nginx/证书/端口/秘密注入确认兼容。
4. 生产备份完成且隔离恢复演练通过（见 `BACKUP-RESTORE-ROLLBACK.md`）。
5. 外部依赖测试租户最小验证完成或首批功能安全关闭（见 `EXTERNAL-DEPENDENCIES.md`）。
6. 用户明确给出生产发布授权。

## 3. 生产部署步骤（获授权后）

1. **备份**：按 `BACKUP-RESTORE-ROLLBACK.md` 完成生产 PG 备份、SHA256/大小记录、隔离实例恢复验证。
2. **冻结窗口与基线**：记录当前生产 Express/H5/Nginx 版本、配置校验和；禁止覆盖 `/opt/hse-readonly` 历史证据。
3. **发布候选**：从 bundle 解包/克隆并核对 HEAD `32f581b...`、Tree `e974359...`；`npm ci` 或锁定依赖安装；在服务器构建/启动环境执行配置校验。
4. **数据库迁移**：走 `DATABASE-MIGRATION-RUNBOOK.md`，先只读对账、后受控事务执行并写账本，绝不直接运行仅允许测试库的 CLI。
5. **应用发布**：部署 Express 候选、按需部署 Vben 静态资源；保持 `FEISHU_SYNC_ENABLED=false`、不启用未验证的 COS/H5/小程序入口（除非已完成验证并获授权）。
6. **健康检查与冒烟**：执行第 4 节冒烟清单，记录真实响应和 DB 查询结果。
7. **观察**：监控 5xx、DB 连接、Outbox 积压、登录/权限失败；异常时按回滚步骤处理。

## 4. 生产冒烟测试清单（授权后在窗口执行）

- [ ] `GET /api/health` 返回健康且确认后端连接真实 PG（非内存降级；结合日志/DB 查询）
- [ ] admin 登录成功；错误密码/锁定失败路径正确
- [ ] hse_manager 登录成功；访问 `/api/core/users` 返回 403；访问 `/api/hazards` 200
- [ ] PC 前端加载、登录、隐患列表可读
- [ ] 隐患测试数据：登记 → 整改 → 提交复查 → 复查 pass → 关闭，并核对 DB 状态、hazard_versions、sys_operation_log
- [ ] 三违列表/登记（按首批范围与测试数据规范）
- [ ] 事故列表/登记/调查记录（仅在权威事故 Schema 交付后）
- [ ] 移动端未绑定微信 401；若发布小程序，绑定后身份与权限正确
- [ ] Outbox 仅 PG→飞书方向；失败重试/死信不影响 PG 事务
- [ ] 回滚/备份可用性与监控告警确认

## 5. 回滚步骤（应用优先，数据库见专项 Runbook）

1. 停止/切回上一稳定应用版本（保留当前日志与 DB 证据，不覆盖失败版本）。
2. 若仅应用缺陷且数据库向后兼容：回滚应用到上一发布版本，验证健康与核心读取。
3. 若数据库结构/数据损坏：停止写入 → 按 `BACKUP-RESTORE-ROLLBACK.md` 恢复至迁移前备份 → 再回滚应用。
4. 严禁把简单 DDL 降级或反向 SQL 当作可靠数据回滚；任何恢复后需重新执行只读校验与冒烟。

## 6. 安全关闭方案（未纳入首批的功能）

- H5/旧 Cloudflare Worker：不发布/禁用路由与 Worker 入口；不得保留绕过 Express 直接写飞书的正式写入路径。
- 小程序：不发布新版本入口；保持 mobile v1 强制微信绑定与员工身份校验，不开放直连 PG/飞书。
- 飞书：`FEISHU_SYNC_ENABLED=false`，Worker 不启动；Outbox 仅留存待同步，不回写 PG。
- COS：不启用生产桶/不发布附件写入口；禁止以未验证附件能力冒充可用。
