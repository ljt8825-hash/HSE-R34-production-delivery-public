# FIX05 历史数据迁移准备与映射（飞书 / 旧 H5 / 旧 Worker → PG）

状态：映射与迁移准备方案；**历史数据导入 = NOT_RUN（本轮禁止向正式 PG 写入）**
依据：`server/scripts/r04-legacy-migration.cjs`、`server/config/legacyToV1MigrationMatrix.json`、`server/config/feishuSyncSchemas.js`、`server/db/migrations/001–011`、本地只读导出盘点的代码事实。

## 1. 历史数据来源清单

| 来源 | 证据/位置 | 数据形态 | 当前可用性 |
|---|---|---|---|
| 飞书多维表格（生产） | `docs/191副/project_memory.md` 记生产租户/表；`server/services/feishuBitableClient.js` 为 Outbox 写端；旧 Cloudflare Worker `STORAGE_BACKEND=feishu` 直接读写 | 多维表格记录、附件字段、人员/组织/活动/隐患等历史业务数据 | 真实租户未提供测试/只读导出授权，本轮不可访问 |
| 旧 H5 后端/拍板数据库 | `docs/191副/project_memory.md` 记旧 H5 `/opt/h5-mobile/frontend` 与旧 API；旧代码可能使用独立存储 | 用户/登录、活动、培训、附件等 | 无生产只读账号/网络，本轮未盘点实际存储与行数 |
| 旧 Cloudflare Worker | `grid-mobile-cloudflare/wrangler.toml`、`worker/index.js`、`worker/storage/feishuAdapter.js` | 旧小程序 `/api/mobile/*` 入口与飞书存储后端 | 旧 Worker 仍在仓库中具直接写飞书能力；生产实际部署版本/路由需只读盘点 |
| 旧微信小程序 | `miniprogram/`（以及 `D:\` 原始小程序，本轮禁止覆盖/修改） | 前端调用路径通过 `legacyToV1MigrationMatrix.json` 映射到 v1 | 代码可见，真实线上调用量未统计 |
| 现有迁移导出文件 | `r04-legacy-migration.cjs --input <jsonl>`（测试库验证） | 每行一条 legacy 记录 `source/entity/legacy_id/legacy_parent_id/...` | 仅格式与测试样本，真实导出文件未生成 |

> 注：`docs/191副/project_memory.md` 中域名/IP/旧 AppID 等生产细节需在上线前重新只读确认，本文不复制敏感值。

## 2. 表与 PG 目标映射

### 2.1 核心业务实体

| 业务实体 | 旧来源候选 | PG 目标表 | 当前自动化程度（代码事实） | 迁移规则/前置条件 |
|---|---|---|---|---|
| 员工 | 飞书员工表/旧 H5/旧 Worker | `employee`（基线表，含 `employee_code`、`phone` 等） | `r04-legacy-migration.cjs` 仅将非活动类记录写入 `legacy_migration_records` 控制面（staged/orphan/failed），**不自动写正式 employee** | 需单独审批的映射导入脚本；`employee_code` 与 `phone` 精确唯一（见审计 D06/D07）；不匹配行进入隔离，不自动合并 |
| 组织/岗位/部门 | 飞书/旧 H5 | `hse_org_unit`、`employee_assignment`、`department/departments` 等基线表 | 仅控制面 staging，不自动写正式业务表 | 以旧组织编码/名称与上级链映射；重名需业务确认；不得仅凭名称模糊匹配合并 |
| 用户账号 | 旧 H5/旧系统 | `users`（`username`、`phone`、`employee_id` 等） | 不自动写正式表 | `username + phone + employee_id` 精确绑定；孤儿/重复（D01–D03、D08）先清理；旧密码哈希不可直接迁移时走重置流程 |
| 微信绑定 | 旧 Worker/飞书绑定记录 | `wechat_user_bindings`（`appid`/`openid`/`user_id` 等） | 不自动写正式表 | 必须绑定公司员工身份（`employee_id` 非空）；同一 appid+openid 活跃唯一（D05）；解绑保留历史状态，不物理删 |
| 安全活动/培训活动 | 旧小程序 activity、飞书活动表 | `training_activity_records` | **自动化已实现**：`--formal` 按 `employeeCode` 精确解析员工，写正式表并写 `pg_sync_outbox`；状态 active/voided 转换保留；不匹配员工即隔离 | 先 dry-run；员工必须已先迁移；`client_request_id` 幂等；旧 voided 不被覆盖为 active；附件不伪造 bound/COS |
| 新员工入职培训（onboard/induction） | 旧 training/onboard、飞书三级教育 | 对应业务表（`employee_induction_records` 等；以 r04 工具支持的 `activity/training` 路由与目标表为准） | 工具文档仅明确 activity/training → `training_activity_records`；入职培训如走独立表需补充映射与验证，不假定已自动覆盖 | 逐字段核验工具载荷类型，缺映射的行保留控制面，不直接猜测插入 |
| 巡检记录 | 旧 Worker/H5 巡检 | `grid_inspection_records` | 仅控制面 staging，**不自动写正式表** | 需映射 `client_request_id` 为业务唯一/幂等键（D10）；与员工/组织/附件关联需按旧 ID 映射表转新 ID |
| 隐患 | 旧巡检/飞书隐患表 | `hazards` + `hazard_versions` + `migration_011_hazard_version_remap`（仅 011 迁移辅助） | 仅控制面 staging，不自动写正式表 | `client_request_id` 非空唯一（D09）；巡检关联 `inspection_record_id` 需存在（D16）；状态/整改字段按业务字典映射；版本审计写入由正式业务路径生成，不伪造历史版本 |
| 附件元数据 | 飞书附件字段/旧 Worker 文件 | `biz_attachments`（staging 状态）+ `attachment_storage_gc_tasks` | **部分自动化**：仅当父记录已映射为 `training_activity_records` 时写入 `biz_attachments(staging)`，不伪造 bound/COS 对象 | 先迁移对象文件到隔离 COS/本地目录并计算 SHA256；`object_key` 唯一（D11）；`uploader_user_id` 需存在（D12）；未绑定父记录/未上传对象保持 staging 不对外可见 |
| 附件对象 | 飞书附件/旧文件存储 | COS 对象（对象键命名空间需审批）或本地受控目录 | 不自动复制 | 一对象一校验（大小/SHA256/类型）；与 `biz_attachments` 元数据对应；禁止直接上传生产 COS，需隔离桶演练后审批 |
| 同步事件/外部映射 | 旧 Worker/飞书映射 | `pg_sync_outbox`、`external_record_map` | 活动正式导入会写 `pg_sync_outbox` | Outbox 仅作为异步展示副本同步来源；飞书从 PG 单向读取，不允许旧飞书数据反向回写正式 PG；`external_record_map` 记录 PG↔飞书 record_id 映射 |
| 登录尝试 | 旧 H5 | `login_attempts` | 不自动迁移 | 历史登录尝试无业务保留必要性，需业务/合规审批；默认不迁移，避免把历史口令尝试/手机号导入新库 |
| 操作日志/审计 | 旧系统 | `sys_operation_log` | 不自动迁移旧日志；新系统操作实时写入 | 旧日志如需留存走归档只读，不写正式审计表污染新审计链 |
| 历史迁移控制面 | 本次迁移 | `legacy_migration_batches`、`legacy_migration_records`、`legacy_migration_failures` | 工具自动写 | 每批记录 source_file/SHA256/dry_run/status/checkpoint/统计；支持 `--resume`、`--reconcile`；失败行进 failures 不丢原数据 |
| 待审批扩展对象 | pending-approval SQL | 事故、评估、部分辅助表 | 不在核心迁移链，本轮不迁移 | 单独立项，不混入本轮历史数据迁移 |

### 2.2 旧 API→V1 路由矩阵

- `server/config/legacyToV1MigrationMatrix.json`：24 条旧路由，`v1Available=24`、`v1Missing=0`（矩阵记录，需 `r04-t1-legacy-v1-matrix-contract.unit.test.js` 持续校验）；覆盖 activity（培训/入职提交）、patrol/巡检、hazard/隐患、roster/人员、org/组织、auth/登录等域名。
- 旧 Cloudflare Worker 中部分 handler（如 `worker/training.js`）未在已提交的 `worker/index.js` fetch 路由表挂载（矩阵 `legacyMountedInCfWorker=false` 记录），说明旧生产实际调用路径可能依赖未跟踪/未提交文件；真实流量与路由必须从生产只读日志/配置盘点，不能只信仓库代码。
- 小程序已切换到 v1 路径的结论来自矩阵静态扫描，生产真实调用需只读访问日志核验（本轮 `NOT_RUN`）。

## 3. 字段转换规则（草案，需业务确认）

| 类别 | 规则 |
|---|---|
| 标识 | 新 PG 主键由数据库生成（bigserial/identity，按表实际定义）；旧 ID 保存在 `legacy_migration_records.legacy_id` 与 `raw_sha256`，业务可追溯；业务幂等键 `client_request_id` 保留原值，仅在确认非空且唯一后写入（D09/D10） |
| 员工身份 | `employee_code` 精确匹配（trim，大小写策略需确认）；`phone` 仅作辅助核对，不以手机号单独合并；姓名不能作唯一键 |
| 用户身份 | `username` 唯一、`phone` 与 `employee_id` 精确配对；旧账号无员工关联时进入人工复核，不自动建员工 |
| 时间 | 保留原始 ISO/时间戳字符串到字段支持格式；日期零点按业务时区（+08:00）确认；空值不默认当前时间 |
| 状态/枚举 | 旧中文/数字状态须显式字典映射；映射未定义的行进 fail/隔离，不默认 active；voided/deleted 状态按规则保留，不洗白 |
| 文本/人员/多选字段 | 飞书人员/多选数组转 `employee_code` 列表或 JSONB 前需确认目标列类型；未知字段不盲写 |
| 附件 | 旧 URL/文件 token 仅作为来源定位，不直接写入正式对象键；目标 `object_key` 带审批命名空间；staging → 校验对象存在/SHA256 → 绑定业务 → `bound`；GC 仅清理明确 orphan 且过保留期对象 |
| 敏感字段 | 手机号/身份证/账号映射等按最小化导入；不把 AppSecret/token 导入任何表或日志；证据包脱敏 |

## 4. 重复、缺失、冲突处理规则

- **重复**：以来源+实体+`legacy_id` 去重；业务幂等键重复（client_request_id/object_key/employee_code/username/employee_id）→ 整批标记冲突，相关行隔离，不覆盖已有正式数据。
- **缺失**：缺少员工解析、父记录未映射、字段字典无映射、附件对象缺失 → 进 `legacy_migration_failures` 或控制面 staged/orphan，保留原始行 SHA256，不猜测补值。
- **冲突**：正式表已有同一业务键且内容不同 → 不自动覆盖；输出差异清单人工复核，由业务确认保留新值/旧值/作废，再形成补偿批次。
- **孤立**：父记录不存在（如附件父记录非正式表、巡检关联隐患不存在）→ orphan，保留待补；不自动删除来源。

## 5. 增量迁移与最终切换方案

1. **冻结窗口前**：完成只读盘点、数据量基线、字段字典、映射脚本 dry-run 与抽样一致性；在隔离 PG 跑全量演练并计时。
2. **增量捕获**：冻结旧系统写入（公告窗口）→ 最终导出全量快照（记录导出时间与 SHA256）→ 如无法一次性冻结，需按旧系统更新时间做增量批次（以旧记录 ID+更新时间/版本进行幂等 upsert 到控制面/正式表），每批 `batch_id` 可追溯。
3. **最终切换顺序（未来审批后）**：员工/组织 → 用户/微信绑定 → 巡检/隐患 → 活动/培训 → 附件元数据 → 附件对象绑定 → Outbox 对账。
4. **旧入口关闭**：先关闭旧 Cloudflare Worker 飞书写入路径/旧 H5 写入（或切只读），新 Express 统一入口验证通过后再切流；旧入口关闭与回退预案必须成对准备，不允许新旧双写正式 PG/飞书。
5. **Outbox 开启**：真实飞书测试/生产租户映射审批后，先对账历史 PG→飞书展示副本；`FEISHU_SYNC_ENABLED` 由 false 改 true 需单独变更审批。

## 6. 数据量核对、抽样与全量一致性核对

- **数量**：来源导出总行数、按 `source+entity` 分组行数、`legacy_migration_batches.total_lines/processed_lines`、`legacy_migration_records` 状态分布、目标表 `count(*)` 五方对账；差异必须解释到行级。
- **抽样**：每类实体随机 ≥30 条 + 边界/异常行全量 + 高风险（隐患、附件、绑定）分层抽样；比对字段值、状态、员工归属、附件 SHA256。
- **全量一致性**：对可确定性哈希的字段（业务键+关键字段规范化 JSON）计算批次摘要，对比来源与目标；对附件逐对象 HEAD/大小/SHA256；对唯一键/外键/数量差值重新运行 D 组审计 SQL，要求 0 异常或逐项批准。
- **对账工具**：`r04-legacy-migration.cjs --reconcile` 仅用于其已支持的目标（活动/附件 staging）；其他实体需新增只读对账 SQL/脚本并审批，不能假设现有工具全量覆盖。

## 7. 失败回滚与旧入口关闭

- 失败批次：停止后续批次；已写正式表的活动/附件按 `legacy_migration_records.target_pg_id` + `batch_id` 生成补偿作废/删除方案（正式业务优先作废保留审计，不物理删）；回滚控制面在事务内完成；保留失败日志与原始行。
- 旧入口：切换前旧入口保持原状只读；如切换失败，恢复旧入口写入/路由（需事先演练），新 Express 回退到上一 release；不允许旧系统重新直接写正式 PG 或绕过 Outbox 写飞书。
- 本轮结论：历史数据映射框架已明确，**真实来源导出/生产数据导入/一致性对账均未执行**；旧飞书/旧 H5/旧 Worker 生产实际结构与数据量需外部只读权限后补齐。
