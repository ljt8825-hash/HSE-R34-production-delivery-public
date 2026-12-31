# WP-C 本机隔离预演报告（HSE-PREPRODUCTION-AND-PG-DISCOVERY-02）

## 1. 隔离环境

| 项 | 实际值 |
|---|---|
| 宿主机 | 用户现有 Windows 11 本机（未新购服务器） |
| Node/npm | Node `22.23.2`、npm 可用（项目要求 Node >=22.18.0，满足） |
| PostgreSQL | 本机安装的 PostgreSQL 17，使用 `D:/PostgreSQL/17/bin/initdb.exe` 新建独立数据目录 |
| 数据目录 | `F:/hse-preproduction-02/pg/data` |
| 监听 | `127.0.0.1:55432`，`trust` 本地认证，仅本机可访问 |
| Express 预演 | `http://127.0.0.1:5699`，`NODE_ENV=development`，预演结束后已停止（PID 文件见原始日志说明） |
| 对象存储 | `ATTACHMENT_STORAGE_DRIVER=mock`，仅返回本地伪签名 URL，未连接真实 COS；未启动 5698 监听 |
| 隔离数据库 | `test_hse_preproduction_02`、`test_hse_fix06_acc03_preprod02`、`test_hse_fix06_acc02_preprod02`、`test_hse_preproduction_empty_02` |
| Docker | 本机无 Docker；本轮未安装，未使用 Docker Compose |
| 生产连接 | **未连接任何腾讯云生产 PG/COS/飞书/微信接口** |

`worktrees/code/server/node_modules` 通过 Windows Junction 复用既有本地依赖目录，未新安装依赖。

## 2. 真实发现：迁移链不是独立空库初始化

候选 `server/db/migrations` 实际文件仅有：

`001, 005, 006, 007, 008, 009, 010, 011`（**不存在 002/003/004 文件**）。

- 在严格空库 `test_hse_preproduction_empty_02` 执行 `run-migrations.cjs --up`：
  - 退出码 `1`
  - 错误：`relation "public.users" does not exist`
  - 证据：`evidence/migrations-empty-db.log`、`evidence/migrations-empty-db.exit`
- 结论：这些文件是**基于既有基础 Schema 的增量迁移**，不能从零创建全部业务表。候选缺少完整 baseline/002–004 等价物。生产准入前必须补一份可复现的完整初始基线方案（或明确生产空库由哪套 baseline 初始化），否则“新库/灾备空库恢复”不成立。

为继续验证增量迁移与业务逻辑，本轮从本机既有旧模板库 `test_hse_t0b_e_schema_01`（旧测试集群 55437，仅本地测试）只读导出 schema-only（`evidence/legacy-base-schema.sql`，730,603 bytes，212 张 public 表），导入隔离库后清理 `hazard_versions`、`migration_011_hazard_version_remap` 与 `schema_migrations`，再按候选迁移链执行：

| 步骤 | 结果 | 退出码 | 证据 |
|---|---|---:|---|
| `--dry-run` | 8 个迁移全部 `dry_run_rolled_back` | 0 | `evidence/migrations-dryrun.log` |
| `--up` 首次 | 001/005/006/007/008/009/010/011 全部 applied | 0 | `evidence/migrations-up.log` |
| `--up` 再次 | 返回 `[]`（幂等） | 0 | `evidence/migrations-up-idempotent.log` |

迁移 ledger 记录 SHA：`001=f983bad5...`、`005=5d3812e5...`、`006=8855c74b...`、`007=a81289ef...`、`008=ba7da4ea...`、`009=f8031813...`、`010=e081c317...`、`011=abd80c46...`。

## 3. 业务与容错验证

- API 集成脚本 `tools/preproduction-api-integration.cjs`：36/36 PASS（`evidence/preprod-api-integration.log`，exit 0）
  - 生产模式 mock 微信禁用；未绑定登录返回 `bindTicket`；错误密码不绑定；正确员工绑定；绑定后登录；管理员登录；
  - `/api/mobile/v1/me` 服务端员工身份；无 token 401；未绑定老密码 token 被 `WECHAT_BINDING_REQUIRED` 拒绝；停用员工 403；绑定关系不一致 409；
  - 附件上传 201、授权签名 URL 200、历史 legacy token 映射 200、未知 token 404；
  - 移动端隐患提交忽略客户端伪造 `role/user_id/employee_id`，actor 来自服务端；版本 `1.0`、审计、Outbox 同事务；提交幂等；
  - 14 个读接口 200；非管理员访问安环 assignable 403；带附件巡查提交；v1 改密返回 `changed:true`。
- FIX06-ACCEPTANCE-03 PG 回归：14/14 PASS，`allPass=true`（`evidence/fix06-acceptance03-preprod.log`，exit 0）
  - 覆盖版本分配、审计 actor、并发写不重复不回退、缺 actor/伪造 actor 拒绝、附件清理、Outbox/审计计数。
- FIX06-ACCEPTANCE-02 PG 回归：26/26 PASS，`allPass=true`（`evidence/fix06-acceptance02-preprod.log`，exit 0）
  - 覆盖移动写缺 actor 拒绝、缺事务连接拒绝（`DB_TRANSACTION_REQUIRED`）、多路径同隐患并发、无伪造/未知 changed_by。
  - 注意：两个回归克隆库需预置合成 `employee id=1`（E0001），因 legacy schema 存在 `fk_hazards_checker_id REFERENCES employee(id)`，而 ACC03 bridge fixture 使用 `hazard_record.employee_id=1`；该 fixture 依赖已如实记录，不代表生产存在该记录。
- 断库/事务失败/Outbox 失败：
  - ACC02/ACC03 通过 mock/事务缺失连接注入验证“缺事务连接全部拒绝、零写入、零部分提交、返回失败”；
  - API 集成验证模拟 COS 上传/下载和 Outbox 同事务落库，未出现内存假成功；未连接真实飞书，故“PG 成功、飞书失败不影响业务数据”由同事务 Outbox 设计与既有回归覆盖，生产真实飞书失败注入尚未执行（需隔离凭据后补）。
- 小程序静态适配检查：10/10 PASS，43 个 TS 文件转译 0 语法错误（`evidence/miniprogram-static-check.log`，exit 0）。

## 4. 服务器 Jest 与前端状态（如实暴露）

- 完整 Jest 首轮：`169 suites / 2791 tests`，`164 suites passed / 5 failed`，`2774 tests passed / 17 failed`，退出码 1（`evidence/server-jest-unit.log`）。
- 因本轮给 `wechatBindingService.js` 增加 mock 分支、在 `mobileV1Attachments.js` 增加 legacy 路由，导致 3 个审计/矩阵套件（4 个测试）出现行号/静态清单漂移；已通过移动新路由位置并重新生成确定性 `server/db/audit/t3-schema-compat-audit.json` 修复，重跑 3 套件 `74/74 PASS`（`evidence/jest-reporting-suites-after-audit-refresh.log`，exit 0）。
- 剩余 2 个套件 13 个测试失败：`hazard-ac-integration-contract.unit.test.js`、`hazard-edit-delete-boundary.unit.test.js`。在未修改的基线 worktree `c0f23a18...` 上复跑同样 13 failed / 12 passed，证明属于**候选基线既有失败**，非本轮引入（`evidence/jest-baseline-five-suites.log`、`evidence/jest-hazard-baseline-failures.log`）。失败表现为旧 mock 未匹配候选服务 SQL 形态，需单独建 FIX 任务处理，不在本轮擅自改业务代码。
- 前端 Vben：工作区无 `node_modules`，本轮按“不新增安装/不扩展范围”未执行前端 lint/typecheck/build；此前轮次前端状态需在受控发布前补跑。

## 5. 本地预演结论

候选 Express + PG17 + Outbox + 移动端 API 可在本机隔离环境运行；增量迁移 001/005–011 在 legacy 基线上 dry-run、首次 up、再次 up 均成功；API/ACCEPTANCE 回归通过。但**严格空库不可初始化、生产 PG 未定位、前端未构建、2 个基线 Jest 套件失败**，因此不能将本轮写成生产 READY，也不能把本地通过替代生产兼容性通过。
