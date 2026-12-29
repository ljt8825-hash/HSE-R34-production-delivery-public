# 备份、恢复与回滚（Sprint-10）

## 1. 本机隔离子库演练（已完成，非生产）

- 实例：本机隔离 PostgreSQL 17.10，`127.0.0.1:55432`（trust 本地测试示例，禁止用于生产）。
- 源库：`test_hse_sprint10_e2e`
- 备份命令：`pg_dump -h 127.0.0.1 -p 55432 -U postgres -Fc -f test_hse_sprint10_e2e.dump test_hse_sprint10_e2e` → exit 0
- 备份文件：`evidence/test_hse_sprint10_e2e.dump`
  - 大小：**1,052,699 bytes**
  - SHA256：`b4cdf2f883f27ec14df8bfc2b18e76b17ba5238d2701547e294d2ac22a552ebc`
- 恢复目标：`test_hse_sprint10_restore`
  - `createdb ... -E UTF8 -T template0 test_hse_sprint10_restore` → exit 0
  - `pg_restore --no-owner --exit-on-error -d test_hse_sprint10_restore test_hse_sprint10_e2e.dump` → exit 0
- 前后核验（两库逐项一致）：

| 指标 | 源库 | 恢复库 |
|---|---|---|
| public 基表 | 166 | 166 |
| public 列 | 3035 | 3035 |
| schema_migrations | 7 | 7 |
| hazards | 1 | 1 |
| hazard_versions | 8 | 8 |
| violation_records | 1 | 1 |
| accidents | 1 | 1 |
| accident_investigations | 1 | 1 |
| sys_operation_log | 11 | 11 |
| users | 3 | 3 |

**限制**：这是本机隔离实例演练，不能冒充生产恢复演练；未在生产执行任何备份/恢复/DDL。

## 2. 生产 PG 备份策略（建议，待 DBA/运维批准）

1. 迁移/发布前必须执行一次完整逻辑备份（`pg_dump -Fc` 或经批准的物理备份），记录时间、PG 版本、文件大小、SHA256、保留路径。
2. 生产开启定期备份（日全量 + WAL/PITR，保留周期由业务与 DBA 决定），备份文件加密并限制访问权限。
3. 定期在隔离恢复实例验证备份可恢复性；每次发布前必须验证本次备份。
4. 备份日志与校验值进入受控证据目录，禁止记录密码/连接串明文。

生产备份命令模板（由运维填充脱敏变量后执行）：

```bash
export PGHOST=... PGPORT=... PGUSER=... PGDATABASE=...
TS=$(date +%Y%m%d%H%M%S)
OUT=/secure/backup/hse_${TS}.dump
pg_dump -Fc -f "$OUT" "$PGDATABASE"
sha256sum "$OUT"; stat -c '%s %y' "$OUT"
psql -Atc 'select version();'
```

隔离恢复验证模板：

```bash
createdb -h <isolated-host> -p <isolated-port> -U <user> -T template0 hse_restore_check_${TS}
pg_restore -h <isolated-host> -p <isolated-port> -U <user> --no-owner --exit-on-error \
  -d hse_restore_check_${TS} "$OUT"
# 核对关键表、索引、约束、序列、schema_migrations、关键业务状态（Outbox/作废/隐患等）
```

## 3. 恢复后核验清单

- [ ] 表/列/索引/约束/外键/序列数量与迁移前一致；序列 last_value 与业务最大 ID 匹配
- [ ] `schema_migrations` 版本与 SHA256 账本一致
- [ ] 关键业务表记录数与状态（含 `voided` 作废状态）一致
- [ ] Outbox：无重复、无丢失、方向仍为 PG→飞书，不回写 PG
- [ ] 应用健康检查、登录、权限、隐患闭环冒烟通过
- [ ] 记录恢复耗时（RTO）与可接受数据丢失窗口（RPO）并由业务确认

## 4. 回滚策略与顺序

1. **仅应用问题**：回滚应用到上一稳定版本，保留数据库不变；验证健康与核心读取。
2. **数据库迁移/数据校验失败**：先停止新写入与新版本流量 → 保留失败日志与现场 → 在隔离实例确认备份恢复 → DBA/业务批准后恢复生产 DB → 再回滚/重新启动上一稳定应用。
3. **一致性影响**：备份恢复会丢失备份时间点之后的新写入，需业务负责人确认；应用回滚不会修复被写坏的数据库。禁止把简单数据库降级或反向 SQL 当作可靠回滚方案。
4. **服务启动失败**：先回滚应用；若确认 DB 结构已部分改变且不兼容，则启动数据库恢复评估，不得反复试错启动。
5. 每次回滚后重新执行只读校验、冒烟清单与监控确认，并形成事件记录。

## 5. 生产演练状态

`NOT_VERIFIED`：本轮无生产访问与授权，生产备份、生产隔离恢复与生产回滚均未执行；仅本机隔离子库演练 PASS。
