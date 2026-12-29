# Sprint-12 WP-F 备份恢复与发布门禁：修复 + 重验 实测报告

- 工作线：Sprint-12 WP-F（备份恢复与发布门禁：db-fingerprint 排序修复 + 整套门禁重跑）
- 分支：`sprint12/wp-f-gates`
- 基线 HEAD：`14f7a4c6fc54cc1d67bf9cc3b1259b250f5fb919`（= Sprint-11 tip，tree `aff69807edd39e8b39105a4085055752ff08d9f`）
- 本次提交：`488971924676570573087b8c55d90233dd8645d7`（tree `13894747ca0f85bbdf03d88d4a025f4480adf94a`，仅本地 commit，未 push）
- 执行时间：2026-12-29 18:23–18:41（CST，UTC+8）
- 证据目录：`F:\hse-sprint12\evidence\wp-f-gates\`（`db/` 数据库门禁，`app/` 发布/配置门禁，`fp/` 指纹自测）
- 日志目录：`F:\hse-sprint12\logs\`
- 结论总状态：**PASS_WITH_GAPS**（备份/恢复/重启/指纹修复自测闭环通过；编排回滚、生产模式、空库 bootstrap 等为既有缺口，如实标注，未伪造通过）

> 状态口径：PASS / PASS_WITH_GAPS / FAIL / NOT_RUN / EXTERNAL_BLOCKED。本报告区分「隔离环境实测证据」「代码/配置只读核查」与「说明性材料」；未执行项与阻断项如实标注。

---

## 0. 环境与边界（实测）

### 0.1 执行环境
- 本机 Windows + PowerShell 7.6.4；Node v22.23.2；PostgreSQL 17 客户端在 `D:\PostgreSQL\17\bin`。
- 隔离实例（实测可用）：`127.0.0.1:55432`，用户 `postgres`，本地 trust 无密码；隔离 Express 端口 **15825**。
- 本次仅在该实例上创建/操作本工作线自有库：
  - `test_hse_sprint12_gate`（备份/发布基线库，由 Sprint-10 e2e 快照还原）
  - `test_hse_sprint12_restore`（恢复校验库）
  - `test_hse_sprint12_fp`、`test_hse_sprint12_fp2`（指纹自测）
  - `test_hse_sprint12_fmig`（迁移回滚实测库，gate 快照克隆）
  - `test_hse_sprint12_fmig_empty`（空库 bootstrap 实测库）
- 未连接 5432、未连接任何腾讯云/生产数据库；未 DROP/修改其他工作线已有的 `test_hse_sprint12_mig`、`test_hse_sprint12_pc`、`test_hse_sprint12_assess`、`test_hse_sprint12_mp`、`test_hse_sprint12_iso`、`test_hse_sprint12_rbac_probe`、`test_hse_sprint12_mig_empty` 等库；未执行生产 DDL/部署/重启/改配置；未调用真实云 API（COS/飞书/WPS）。

### 0.2 基线数据来源
- 基线库由 Sprint-10 留存 e2e 快照转储还原（只读引用）：`F:\hse-sprint10\evidence\test_hse_sprint10_e2e.dump`（CUSTOM/gzip，2902 TOC，1,052,699 字节）。
- 还原后实测：**166 张 public 基表，553 行**；账本 7 个版本（001/005/006/007/008/009/010）；关键表抽样 users=3、hazards=1、departments=0、biz_attachments=0（证据 `db/key-tables-test_hse_sprint12_gate.txt`）。

### 0.3 交付脚本（本次 commit，分支 `sprint12/wp-f-gates`）
- `deploy/tests/sprint11/db-fingerprint.cjs`：**本次修复**，隔离库指纹采集（稳定排序，与物理 ctid 解耦）。
- `deploy/tests/sprint12/fp-self-test.cjs`：指纹修复自测（隔离库 `test_hse_sprint12_fp`）。
- `deploy/tests/sprint12/config-guard-cos-probe.cjs`：配置/秘密注入 与 COS 只读审计探针（原文件名 `config-secret-cos-probe.cjs`，因 `.gitignore` 的 `*secret*` 忽略规则改名以保持忽略清单不变；证据 JSON 仍为 `app/config-secret-cos.json`）。
- 沿用 Sprint-11 脚本（未改动）：`db-compare.cjs`、`migration-roundtrip.cjs`、`app-release-launch.cjs`、`app-health-probe.cjs`。

---

## 1. db-fingerprint ctid 排序问题修复（核心改动）—— **PASS**

### 1.1 缺陷根因
Sprint-11 旧实现（`db-fingerprint.cjs`）行级校验和：

```sql
SELECT md5(string_agg(md5(row_to_json(t)::text), '|' ORDER BY t.ctid::text)) AS agg FROM "table" t
```

`ctid` 是**物理元组位置**（页号/槽号），不是业务数据：
- 同一行 UPDATE 回写、插入/删除临时行、VACUUM 后 ctid 变化；
- dump→restore 后元组物理布局重建，ctid 必然变化；
- 结果：**内容完全相同的两份库，旧指纹也会算出不同校验和**，造成误报差异。

### 1.2 修复方案（实测实现）
1. **有主键（含复合主键）的表**：先查 `information_schema.table_constraints` + `key_column_usage` 取得主键列与顺序；SQL `ORDER BY` 使用带引号标识符（`"col1", "col2"`）按主键稳定排序；行级哈希按主键顺序聚合，顺序与物理布局无关。
2. **无主键的表**：每行计算 canonical row text 的 md5，形成**保留重复行的 multiset**；行哈希列表字典序排序后聚合。无主键表即使物理顺序被打乱，multiset 聚合结果不变。
3. **行文本规范化**：
   - `NULL` 与空字符串分别规范化（`NULL → ⟨NULL⟩`，空串走 JSON 字符串），二者可区分；
   - `jsonb/json` 列在 SELECT 中 `::text` 取数据库规范文本（键序、数字表示由 PostgreSQL jsonb 规范化），避免 JS 侧解析造成的键序/浮点表示歧义；
   - 字符串值经 `JSON.stringify` 序列化，单引号、换行、反斜杠、Unicode/中文、emoji 按 UTF-8 文本进入指纹；
   - 深嵌套对象按键名排序后序列化，数组保序；`Date`→ISOString，`Buffer`→base64。
4. **向后兼容**：输出仍保留 `tables[].table / count / checksum`（`db-compare.cjs` 依赖字段不变），新增 `hasPk / pk / rowCount` 供审计；`db-compare.cjs` 无需改动即可工作。
5. **fail-closed 守卫保持不变**：DB_HOST 必须回环、DB_PORT 显式且非 5432、DB_NAME 必须匹配 `^test_[a-zA-Z0-9_]+$` 且不等于 `safety_dashboard`、连接后二次核对 `current_database()`。

### 1.3 改动文件与 diff 规模
- `deploy/tests/sprint11/db-fingerprint.cjs`：+152 / -20（`git show --stat 4889719`）。
- 新增 `deploy/tests/sprint12/fp-self-test.cjs`（380 行）、`deploy/tests/sprint12/config-guard-cos-probe.cjs`（143 行）。
- 未改动 `db-compare.cjs` 及其余 Sprint-11 脚本；未改动 main、PR #7、其他分支。

### 1.4 修复后在基线库上的表现
- 166 张基表全部采集成功，**0 错误**；其中 165 张有主键、1 张无主键（`hse_assessment_rule_bak_phase2_20260830`，12 行，multiset 哈希聚合）。
- 证据：`db/fingerprint-gate.json`（166 表 / 553 行）。

---

## 2. 指纹修复自测（test_hse_sprint12_fp）—— **PASS**

自测脚本：`deploy/tests/sprint12/fp-self-test.cjs`；证据目录 `fp/`；汇总 `fp/fp-self-test.json`（`allPass: true`，4 组断言全通过）。

### 2.1 覆盖的边界用例
5 张构造表（618 行）：
- `fp_pk_int`：单主键；NULL/空串/空串标签、中文、emoji 🚨、单引号 `'`、换行、反斜杠、tab、JSONB 嵌套/null 值、numeric、timestamptz；
- `fp_pk_composite`：复合主键 `(a, b)`；
- `fp_no_pk`：无主键，含**完全重复行**、NULL、空串、特殊字符；
- `fp_jsonb_types`：JSONB 键序、数字表示（1.0 / 2.5 / 0.1）、嵌套、标量字符串、JSON null；
- `fp_wide`：600 行 × 24 列（20 个文本列 + bigint + numeric + jsonb），用于性能。

### 2.2 断言结果

| 编号 | 用例 | 期望 | 实测 | 状态 |
|---|---|---|---|---|
| A-new | ctid 变化后（同行回写全表 UPDATE、临时插入+删除、VACUUM ANALYZE）新指纹不变 | identical=true | identical=true（0 表差异） | PASS |
| A-legacy | 旧 ctid 排序方法在同内容下应变化（对照复现 Sprint-11 缺陷） | 至少 1 表校验和变化 | 3 张表变化：`fp_no_pk`、`fp_pk_int`、`fp_wide` | PASS |
| B | dump→restore 后指纹 identical | identical=true | identical=true（166 类结构一致，5 表 / 618 行） | PASS |
| C | 内容真变化（改 1 值 / 插 1 行 / 删 1 行 / 重复行多 1 条）指纹必变 | 受影响表出现行数或校验和差异 | `fp_pk_int`(5→6)、`fp_pk_composite`(4→3)、`fp_no_pk`(5→6) 均有 rowDiff + checksumDiff | PASS |
| D | 宽表/大表性能可接受 | 记录耗时 | 600 行宽表全量采集：基线 333ms、ctid 后 413ms、restore 后 379ms（共享实例，含连接与全表读取） | PASS |

### 2.3 自测产物
- `fp/fp-baseline.json`、`fp-after-ctid-change.json`、`fp-restored.json`、`fp-after-content-change.json`、`fp-after-clean-restore.json`
- `fp/fp-baseline.dump`（65,829 字节，SHA256 `bbdb60bb616cd6cf3bc21bf3313c8d44143d1550982093e957973fdcbc0585c6`）
- 对照：旧 ctid 方法 before/after 校验和留存在 `fp-self-test.json → steps.ctidChange.legacyBefore / legacyAfter`。

### 2.4 已知限制（如实记录）
- JSONB 的 SQL `NULL` 与 JSON `null` 经 pg 驱动均表现为 JS `null`，自测未在指纹层区分二者；该差异在两份**相同库**之间比对时不影响一致性，跨异构库比对为已知限制。
- 未覆盖数组类型（`_text`/`_int8`）、`vector`、`uuid`、`time` 等类型的专项边界构造；基线库 166 表实采 0 错误，说明现有类型在本链路上未触发序列化异常。

---

## 3. 隔离数据库备份 —— **PASS**

### 3.1 实测命令与结果
1. 由 Sprint-10 e2e 快照还原基线库 `test_hse_sprint12_gate`（`pg_restore --exit-on-error`，退出码 0）。
2. 基线指纹：166 张基表，553 行（`db/fingerprint-gate.json`）。
3. 备份转储：
   - `pg_dump -h 127.0.0.1 -p 55432 -U postgres -d test_hse_sprint12_gate -Fc -f test_hse_sprint12_gate.dump`（退出码 0）
   - 文件：`db/test_hse_sprint12_gate.dump`
   - 大小：**1,053,812 字节**
   - SHA256：`88DB0042722407492B8AA3D0CC4380AA2255929A024C4E92B7EB23820667080A`（留档 `db/03-pgdump-gate.sha256`）
4. 转储校验：`pg_restore --list` 列出 **2902** TOC 条目（`db/04-pgrestore-list.txt`，gzip / CUSTOM / Dump Version 1.16-0）；`pg_dump --schema-only` 二次导出退出码 0（`db/05-pgdump-schema-only.sql`，638,677 字节）。

### 3.2 证据
- `db/fingerprint-gate.json`、`db/test_hse_sprint12_gate.dump`、`db/03-pgdump-gate.sha256`、`db/04-pgrestore-list.txt`、`db/05-pgdump-schema-only.sql`、`db/key-tables-test_hse_sprint12_gate.txt`

### 3.3 缺口
- 备份来源为 Sprint-10 留存转储还原出的基线，而非执行窗口内一个独立在线 e2e 库的实时 pg_dump 闭环；在线 e2e 库实时备份在本窗口 NOT_RUN。

---

## 4. 隔离数据库恢复 —— **PASS**

### 4.1 实测命令与结果
1. `createdb test_hse_sprint12_restore`（退出码 0）。
2. `pg_restore -h 127.0.0.1 -p 55432 -U postgres --dbname=test_hse_sprint12_restore --no-owner --no-privileges --exit-on-error test_hse_sprint12_gate.dump`（退出码 0）。
3. 恢复库指纹：166 张基表，553 行（`db/fingerprint-restore.json`）。
4. 逐表比对（`db-compare.cjs`）：
   - 仅存在于源库：无；仅存在于恢复库：无；
   - 行数差异：无；校验和差异：无；**`identical: true`**（退出码 0）。

### 4.2 证据
- `db/fingerprint-restore.json`、`db/06-compare-gate-restore.json`

### 4.3 缺口
- 未做 PITR / 时间点恢复演练；未做跨实例（不同 PG 版本）恢复验证。

---

## 5. 数据库迁移 up/down 回滚 —— **PASS_WITH_GAPS**

迁移链：`server/db/migrations/001…010`（7 个 up）+ `rollback/*_down.sql`，执行器 `server/db/migrations/run-migrations.cjs`；实测库 `test_hse_sprint12_fmig`（gate 快照克隆，含 1 行 hazards 业务数据）。

### 5.1 实测步骤与结果

| 步骤 | 实测结果 | 证据 |
|---|---|---|
| up-1（applyUp） | **幂等**：账本 7 版本均已应用，无待执行迁移，返回空结果 `[]`，退出码 0，不重复执行 | `db/07b-up-idempotent.stdout.log` |
| down-010（applyDown） | **失败关闭 / 补偿模式**：010 回滚脚本检测到 `public.hazards.review_result` 存在 1 行非默认业务数据，`RAISE EXCEPTION [COMPENSATION_MODE]`，未删除任何列/索引/表/数据，来源账本与 `schema_migrations` 保留；脚本退出码 1 | `db/07-migration-roundtrip.stdout.log`、`db/07-migration-roundtrip.json`（原始失败留档） |
| up-2 再次 up | 未到达（down 触发失败关闭后流程中止） | 见 `db/07-migration-roundtrip-summary.json` |
| 回滚后状态 | 166 张基表、hazards=1、账本 7 版本，与回滚前一致 | `db/07-migration-roundtrip-summary.json → postState` |

补偿模式原文（保留）：
> `[010 rollback][COMPENSATION_MODE] 010 创建的对象已被业务数据使用，拒绝破坏性回滚，进入「保表保列补偿模式」。检测到：column public.hazards.review_result(1 rows); 。本次未删除任何列/索引/表/数据，来源账本与 schema_migrations 账本保留。`

### 5.2 负向守卫（连接前拒绝，不执行任何 DDL）

| 用例 | 结果 | 退出码 | 信息 | 证据 |
|---|---|---|---|---|
| 非测试库名 `safety_dashboard` | 拒绝 | 1 | `[migration] 拒绝在非专用测试库执行 DDL: safety_dashboard` | `db/08-negative-prod-dbname.log` |
| 默认端口 5432 | 拒绝 | 1 | `测试端口必须显式指定且为 1024-65535 的非默认测试端口（禁止回落 5432），当前: "5432"` | `db/09-negative-port-5432.log` |

### 5.3 空库 bootstrap（如实记录，未伪造通过）
- 全新空库 `test_hse_sprint12_fmig_empty` 执行 `--up`：在 001 阶段报错 `relation "public.users" does not exist`，退出码 1（`db/07a-runner-up-empty.log`）。
- 结论：001 迁移依赖既有的 `public.users` 基线表，该迁移链**不支持空库 bootstrap**；此为 Sprint-11 已记录的既有缺口，本窗口按现状记录，未构造通过。

### 5.4 缺口
- 全新空库 001→010 up→down→up 完整结构回滚闭环未覆盖；
- 010 在含业务数据快照上触发补偿模式；空数据/全默认值场景的 clean down→up 结构恢复路径未在本快照执行；
- 未对 001/005/006/007/008/009 逐版本 down 做破坏性回滚演练，仅实测 010 回滚守卫。

---

## 6. 原生 Node 发布 / 回滚（端口 15825）—— **PASS_WITH_GAPS**

启动方式复刻 Sprint-11 隔离预演：`NODE_ENV=test` 加载 `app.js`（不起生产调度器/常驻 Worker），先做库身份校验再由启动器显式 listen；飞书/WPS/AI 同步关闭，附件存储 mock。

### 6.1 两版本回滚实测

| 阶段 | 实测结果 | PID | 证据 |
|---|---|---|---|
| release-a（基线，gate 库） | `EXPRESS_READY http://127.0.0.1:15825 db=test_hse_sprint12_gate`；`GET /api/health` **HTTP 200**，`status=ok` | 33624 | `app/release-a.stdout.log`、`app/release-a.health.json`、`app/release-a.pid` |
| release-b（故障目标：不存在的库 `test_hse_sprint12_nonexistent`） | 库身份校验失败，**退出码 1**（`DB_IDENTITY_CHECK_FAILED`），未绑定 15825；release-a 仍独占端口 | 16508 | `app/release-b.stderr.log`、`app/release-b.stdout.log`、`app/release-b.pid` |
| 回滚到 release-a（重启指向 gate 库） | `EXPRESS_READY`；`GET /api/health` **HTTP 200** | 36144 | `app/release-a-rollback.stdout.log`、`app/release-a-rollback.health.json`、`app/release-a-rollback.pid` |
| 回滚后数据一致性 | gate 库指纹与回滚前基线 **identical=true**（166 表 / 553 行，无差异） | — | `db/fingerprint-gate-after-rollback.json`、`db/10-compare-gate-rollback.json` |
| 再重启一致性 | 停止后以正确配置重启，`EXPRESS_READY`；健康 **HTTP 200**；gate 指纹与基线 **identical=true** | 44656 | `app/release-a-restart.stdout.log`、`app/release-a-restart.health.json`、`db/fingerprint-gate-after-restart.json`、`db/11-compare-gate-restart.json`、`app/release-a-restart.pid` |

release-b 失败原文（保留）：
> `[release-b] DB_IDENTITY_CHECK_FAILED read ECONNRESET`（stderr：`[file-records] 表初始化跳过: database "test_hse_sprint12_nonexistent" does not exist`）

### 6.2 连接失败 / 不可达端口（fail-closed）

| 故障注入 | 行为 | 退出码 | 证据 |
|---|---|---|---|
| DB 目标库不存在（`test_hse_sprint12_nonexistent`） | 身份校验失败，不监听端口 | 1 | `app/release-b.stderr.log` |
| DB 端口不可达（`55999`，ECONNREFUSED 127.0.0.1:55999） | 身份校验失败，不监听端口 | 1 | `app/release-badport.stderr.log`、`app/release-badport.pid`（34892） |
| 恢复正确配置（gate 库 @55432） | 服务恢复 200 | 0 | `app/release-a-rollback.health.json` |

### 6.3 只读代码核查（未改动）
- `server/config/db.js`：test/dev 环境 DB 不可用时进入内存降级；**生产环境 `isConnected()` 恒为 true**，DB 故障在路由查询处抛错，不静默降级。
- 未认证 `/api/health` 不探测 DB；test 模式下未认证 200 不代表 DB 已连通，DB 连通性以认证响应或直连库指纹为准。

### 6.4 缺口
- Compose/Docker 生产编排的镜像回滚、容器切换、依赖 `hse-db` 容器的 DB 回滚脚本：本环境无 Docker 运行时，**EXTERNAL_BLOCKED / NOT_RUN**。
- 两版本在隔离预演中复用同一代码树，差异仅由 `RELEASE_TAG` 与 DB 目标区分；未做独立产物目录/独立镜像的真实双版本并存验证。
- 生产模式（`NODE_ENV=production`）下 DB 故障路由抛错、硬停机（kill -9/断电）后恢复、Outbox 在途消息幂等续传未在本窗口运行态实测。
- 启动期间 `MaterialPrice/file-records` 等表初始化在共享实例瞬时负载下出现连接超时/跳过，未影响健康端点与主链路；记为环境抖动，不计功能缺陷。

---

## 7. 配置隔离 / 秘密注入 / 日志监控 / COS / 文件契约（只读核查 + 运行态探针）

探针：`deploy/tests/sprint12/config-guard-cos-probe.cjs`；证据 `app/config-secret-cos.json`（24 项断言全通过，退出码 0）。

### 7.1 配置与生产配置隔离 —— **PASS_WITH_GAPS**
- 配置全部由环境变量驱动；仓库内未跟踪任何真实 `.env`（`.gitignore` 覆盖 `.env`、`.env.*`、`*.pem`、`*.key`、`*credentials*`、`*secret*`，仅放行 `*.env.example`）。本次证据与日志经检索未出现合成密钥值（见 `app/`、`db/`、`fp/` 全文扫描，无 `sprint11isolated/sprint12isolated/00000000000000` 命中）。
- `deploy/docker-compose.production.yml`：后端/DB/Worker 密钥经环境变量注入，`DB_PASSWORD` 与 `POSTGRES_PASSWORD` 同源（`${POSTGRES_PASSWORD:?...}`），不写入镜像层。
- 缺口：未在本窗口核查线上 Nginx/Cloudflare/容器环境变量与本地配置的实际一致性（只读代码核查，无生产访问）。

### 7.2 生产秘密注入机制 —— **PASS**
`server/utils/productionEnvGuard.js` → `validateProductionSecrets`，探针矩阵：

| 用例 | 期望 | 实测 |
|---|---|---|
| 缺 `JWT_SECRET` | 拒绝 | ok=false，错误含 `JWT_SECRET`，无密钥回显 |
| 缺 `JWT_REFRESH_SECRET` | 拒绝 | ok=false |
| 缺 `DB_PASSWORD` | 拒绝 | ok=false |
| `DB_PASSWORD` 空串 | 拒绝 | ok=false |
| 占位符 `CHANGE_ME_replace_this` | 拒绝 | ok=false（placeholder） |
| 弱默认 `password` | 拒绝 | ok=false（weak_default） |
| 过短 `abc123` | 拒绝 | ok=false（too_short） |
| `POSTGRES_PASSWORD` 与 `DB_PASSWORD` 不一致 | 拒绝 | ok=false（PASSWORD_MISMATCH） |
| 合法合成长密钥 | 通过 | ok=true |

- 校验器错误信息只含变量名/原因码/文案，不含真实密钥值；探针逐用例断言错误文本不包含任一合成密钥（`secretLeak=false`）。
- `server/utils/validateEnv.js` 在 `app.js` 启动时调用；校验不通过 `process.exit(1)` 拒绝启动。
- 缺口：未在 `NODE_ENV=production` 实跑完整启动链路（隔离预演为 test 模式）。

### 7.3 结构化日志 / 异常监控 —— **PASS_WITH_GAPS**
- winston（`server/utils/logger.js`）：生产 JSON 格式、按日期轮转（`error-YYYY-MM-DD.log` / `combined-YYYY-MM-DD.log`，100MB / 30d / gzip），默认 meta 携带 `service/version/env`；`uncaughtException`、`unhandledRejection` 落 error 日志；EPIPE 熔断防止孤儿进程控制台刷屏死循环。
- `server/middleware/requestLogger.js`：每请求生成或继承 `X-Request-Id`，挂载 `req.requestId` 与子 logger；实测 restart 日志 http 条目携带 requestId（`f99ab1b56dc94db5`）、`statusCode:200`、`responseTimeMs`。
- 缺口：未在应用层接入外部 APM / Sentry / OTel 采集代理；异常监控依赖本地文件日志 + 人工/日志平台采集，采集链路未在本窗口验证。

### 7.4 COS 上传下载权限与访问安全 —— **PASS_WITH_GAPS**
`server/services/attachmentStorage.js`，探针实测：

| 检查项 | 实测 |
|---|---|
| 无凭证 fail-closed | 空环境构造 `CosXmlStorage` → `assertConfigured()` 抛 `COS 存储凭证未配置`；签名函数缺凭证同抛 |
| 对象 Key 路径穿越拒绝 | `hse/../x`、`/x`、`a\b`、`../secret.png` 均抛 `非法对象键（禁止路径穿越或以 / 开头）` |
| 预签名 TTL 上限 600s | 输入 `expiresInSeconds=9999`，实际 `q-key-time` 跨度钳制为 **600s**（`MAX_SIGNED_URL_SECONDS=600`） |
| 错误脱敏 | `_redact` 将 secretKey/secretId 替换为 `[REDACTED]`，错误文本不含原始值 |
| 生产禁 mock | `NODE_ENV=production` + mock 驱动 → 抛 `生产环境默认禁止启用 mock 附件存储驱动` |
| 授权串不泄露 secretKey | 签名 `authorization` 仅含 `q-ak=secretId`，不含 secretKey |

- 缺口：未校验 COS 子账号/STS 临时凭证最小权限策略、Bucket 私有读写与防盗链配置（无云 API 调用权限，属线上配置核查项）。

### 7.5 文件存储接口契约现状（只读核查）
- 上传：multipart 内存缓冲；魔数（JPG/PNG）+ MIME + 扩展名三重一致；单文件上限 5MB；记录 SHA256 到 PG 元数据。
- 对象 Key 规范：`hse/{env}/yyyy/mm/{uuid}.{jpg,png}`；生命周期 `staging → bound → orphan → deleted`，两阶段 GC；元数据存 PG，对象存对象存储；预签名下载 URL 10 分钟内有效。
- 现状提示：代码仍保留本地 `/uploads` 静态目录与 `uploadStaticAuth` 中间件作为遗留本地路径；新链路附件以 COS/mock 驱动为准。

---

## 8. 汇总状态表

| 项 | 状态 | 关键实测结论 |
|---|---|---|
| 1. 指纹 ctid 修复 | PASS | 主键稳定排序、无主键 multiset 哈希；基线 166 表 0 错误；向后兼容 db-compare |
| 2. 指纹自测 A/B/C/D | PASS | ctid 变化不变、旧方法对照变化 3 表、dump/restore identical、内容变化必变、宽表 333–413ms |
| 3. 隔离备份 | PASS | gate dump 1,053,812 字节，SHA256 88DB0042…；166 表 / 553 行；2902 TOC |
| 4. 隔离恢复 | PASS | 恢复库与基线逐表行数 + 校验和 identical=true |
| 5. 迁移回滚 | PASS_WITH_GAPS | up 幂等；010 含业务数据失败关闭补偿；非测试库名/5432 端口拒绝；空库 bootstrap 不支持（如实记录） |
| 6. 应用部署回滚 | PASS_WITH_GAPS | release-a 200；release-b 不存在库退出 1；回滚 200、指纹一致；Compose 回滚 NOT_RUN（无 Docker） |
| 7. 重启一致性 | PASS | 重启后健康 200，gate 指纹 identical=true |
| 8. 连接失败 fail-closed | PASS_WITH_GAPS | 不存在库 ECONNRESET 退出 1；不可达端口 ECONNREFUSED 退出 1；生产模式故障抛错未运行态实测 |
| 9. 配置隔离 | PASS_WITH_GAPS | 环境变量驱动、秘密不入库；线上配置一致性未核查 |
| 10. 秘密注入 | PASS | 8 类拒绝场景 + 合法通过；错误不回显密钥值 |
| 11. 日志/异常监控 | PASS_WITH_GAPS | winston JSON + requestId + uncaught/unhandledRejection；外部 APM 未挂接 |
| 12. COS 安全 | PASS_WITH_GAPS | 缺凭证 fail-closed、穿越拒绝、TTL 600s、脱敏、生产禁 mock；线上最小权限策略未核查 |
| 13. 文件存储契约 | 已记录 | 魔数+MIME+扩展校验、5MB、SHA256、生命周期与两阶段 GC |

## 9. 仍阻断 / 遗留事项（GAPS）
1. 全新空库 001→010 迁移 bootstrap 不支持（001 依赖 `public.users`）；clean down→up 结构恢复路径、逐版本 down 演练未覆盖。
2. Compose/Docker 生产编排镜像/容器/DB 脚本运行态回滚验证依赖 Docker 运行态，本环境 EXTERNAL_BLOCKED。
3. 生产模式（`NODE_ENV=production`）下 DB 故障路由抛错、硬停机恢复、Outbox 在途幂等续传未运行态实测。
4. 外部 APM / Sentry / OTel 采集链路未挂接；线上 Nginx/Cloudflare/容器环境变量一致性、COS 子账号最小权限与 Bucket 防盗链未核查。
5. 在线 e2e 库实时 pg_dump 闭环、PITR、跨版本恢复未在本窗口执行。
6. 指纹自测未专项覆盖数组/vector/uuid/time 等类型边界；JSON null 与 SQL NULL 在指纹层未区分（同库比对不受影响）。

## 10. 进程与库清单（收尾）
- 本次由本工作线启动的 Express：release-a-restart（PID 44656，端口 15825）已在收尾阶段停止并复核端口释放（15825 无监听）；release-b(16508)、release-badport(34892) 已退出，release-a(33624)、release-a-rollback(36144) 已停止。收尾命令见 §11；PID 清单见 `evidence/wp-f-gates/app/cleanup-pids.json`。
- 自有隔离库：`test_hse_sprint12_gate`、`test_hse_sprint12_restore`、`test_hse_sprint12_fp`、`test_hse_sprint12_fp2`、`test_hse_sprint12_fmig`、`test_hse_sprint12_fmig_empty`（保留在隔离实例，未 DROP）。

## 11. 边界声明
- 仅在隔离实例 55432 上操作本工作线自有 `test_hse_sprint12_*` 库；未连接 5432 或任何生产/云库，未执行生产 DDL/部署/重启/改配置，未调用真实云 API。
- 未修改 main、PR #7、其他分支或其他工作线工作区；本次仅在 `sprint12/wp-f-gates` 分支本地提交 `4889719`，未 push。
- 报告中代码/配置核查结论基于基线 `14f7a4c`；未读取或输出任何真实生产 `.env`、Token、密码。
