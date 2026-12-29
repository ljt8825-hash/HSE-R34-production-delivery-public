# HSE-Sprint-10-FIX03 生产阻断清单

- 候选 HEAD：`813c6c34fb8f8b81dc85fa0d8d1e23e52c73a3ba`
- 更新日期：2026-12-29
- 判定：`PASS_WITH_GAPS`（开发侧可关闭项关闭；外部材料缺口仍阻断生产准入）
- 最终状态：`COMPLETED — WAITING FOR CHATGPT INDEPENDENT ACCEPTANCE`

## A. 开发侧本轮已关闭

| 编号 | 问题 | 处理 | 真实证据 | 状态 |
|---|---|---|---|---|
| BLK-12 | hse_manager 直访 `/system/users` 渲染用户管理页面和新增按钮 | 路由守卫按角色二次校验 `meta.authority`，无权限跳 `/403`；新增用户按钮仅 admin 显示；安全总览允许 manager；保留后端 403 | `browser-e2e-result.json` A15/A16/A17a/A17b/A19/A20 | CLOSED（开发侧） |
| BLK-15 | 事故报告人必填校验与前后端字段不一致 | `reporterId` 表单规则 + `accidentForm.reporter` 回填；后端显式 reporter 字段 superRefine；历史省略兼容 | A10a/A10；5 条单测；API 400 实测 | CLOSED（开发侧） |
| BLK-16 | 事故页未导入 EmployeeSelector，报告人/处理人控件未渲染 | 补 `import EmployeeSelector from '#/components/hse/EmployeeSelector.vue'` | A10/A10a 与截图 `browser-accident-form-no-reporter.png` | CLOSED |
| BLK-17 | EmployeeSelector 下拉无选项（camelCase/snake_case、dropdownRender 覆盖、Spin 包裹、字符串 ID） | 归一化字段、移除覆盖默认菜单的 `dropdownRender`、移除 `Spin` 包装、ID 转数字、change 事件从 options 回查 | A10 选择 Sprint10 Admin 成功；`diag2-reporter.cjs` 输出 OPTIONS 2 | CLOSED |
| BLK-18 | 事故调查仅验证“开始调查”入口 | 新增调查信息 Modal、调查记录表、GET/POST API；真实提交/详情/刷新/数据库/审计验证 | A11/A11b/A11c/A11d；`verify-db-after-e2e.out.txt`；`sys_operation_log` id 138-140 | CLOSED（开发侧） |
| BLK-13 | `/api/overview/cards` 返回 500 | 查明缺 `public.hse_dashboard_card_config`；捕获 PG `42P01` 返回 200 降级空配置并列出 missingObjects；未自建权威表 | A2b；`server/routes/overview.js` | 开发降级 CLOSED；**权威归属/迁移仍 EXTERNAL_APPROVAL_REQUIRED** |
| BLK-14 | 构建依赖个人工作区 `.env*` | 新增干净导出构建脚本、仓库 `deploy/vben-env` 非秘密模板、frozen lockfile、`_app.config.js` 与资源路径校验 | `BUILD-REPRODUCTION.md`、`evidence/build-final/build-result.json` | CLOSED（开发侧） |
| BLK-19 | 服务不可用/恢复、接口超时/恢复、401/403 未完整浏览器验证 | 真实停 Express 触发代理 502 + 前端错误 toast + 登录态保留 + 恢复；真实 PG 表锁超时显示提示 + 释放后恢复；401/403 四层权限实测 | `browser-fault-e2e-result.json`、`browser-timeout-e2e-result.json`、主 E2E | CLOSED（真实 503 未产生，见 GAP-04） |

## B. 外部阻断（到责任方、材料、验收条件）

| 编号 | 责任方 | 所需材料 | 验收条件 | 状态 |
|---|---|---|---|---|
| EXT-01 | 双底座工作线负责人 | 完整权威 DDL（含 `hse_dashboard_card_config` 或替代概览卡片视图/表定义） | 提供只读 DDL 文件、对象清单与版本标识；与 FIX03 候选差异逐项比对确认 | `EXTERNAL_APPROVAL_REQUIRED` |
| EXT-02 | 双底座工作线负责人 | Schema 对象指纹（表/视图/索引/约束/函数/触发器） | 提供可复算指纹算法与基线值，可对隔离/生产只读库核对 | `EXTERNAL_APPROVAL_REQUIRED` |
| EXT-03 | 双底座工作线负责人 | 权威迁移账本（版本、顺序、校验值、已应用记录格式） | 提供迁移账本规范与当前版本清单；与候选 `sql/`、`server/db/migrations` 差异报告确认 | `EXTERNAL_APPROVAL_REQUIRED` |
| EXT-04 | 双底座工作线负责人 | employee 组织关系字段定义（employee/relation/org/position/operation unit 字段、主数据来源、is_current/is_primary/status） | 字段级定义与约束、可空性、枚举值确认；与 `employeeSelectorService.js`、`v_employee_org_full` 差异逐项关闭 | `EXTERNAL_APPROVAL_REQUIRED` |
| EXT-05 | 双底座工作线负责人 | 考核事件日志定义（表名、事件类型、账本字段、幂等键、保留策略） | 定义文件及示例数据契约；与候选代码引用一致 | `EXTERNAL_APPROVAL_REQUIRED` |
| EXT-06 | 双底座工作线负责人 | 三张事故辅助表定义（表名、字段、索引、外键、生命周期） | 权威 DDL 与事故主表/调查表关系说明；确认与 `accident_investigations` 等候选引用差异 | `EXTERNAL_APPROVAL_REQUIRED` |
| EXT-07 | 双底座工作线负责人 | Outbox/Worker 契约（表结构、状态机、重试/退避、幂等、飞书只读展示边界） | 契约文档与 SQL 定义；可验证 PG 唯一正式业务源、飞书单向同步 | `EXTERNAL_APPROVAL_REQUIRED` |
| EXT-08 | 双底座工作线负责人 | 附件接口及存储契约（COS 对象键、PG 元数据表、上传/下载/删除/签名、大小/类型限制、安全扫描） | 接口契约与 DDL；安全要求（恶意文件、越权、路径遍历）验收 | `EXTERNAL_APPROVAL_REQUIRED` |
| EXT-09 | 双底座工作线负责人 | 事务边界、幂等规则、错误码表 | 业务写入事务边界与错误码文档；前端/Express 处理一致 | `EXTERNAL_APPROVAL_REQUIRED` |
| EXT-10 | 双底座工作线负责人 | 概览卡片接口依赖的表或视图定义 | 明确 `public.hse_dashboard_card_config` 是否权威表、迁移责任与初始化方式；提供 DDL 或确认弃用并给替代接口 | `EXTERNAL_APPROVAL_REQUIRED`（BLK-13 外部部分） |
| EXT-11 | DBA | 生产 PostgreSQL 版本及 Schema 只读盘点 | 脱敏只读输出：版本、扩展、Schema、表/视图对象清单；禁止写操作 | `EXTERNAL_APPROVAL_REQUIRED` |
| EXT-12 | DBA | 权威 DDL 与生产 Schema 差异比对 | 输出对象级差异清单（缺失/多出/类型不一致），与 EXT-01/02 对账 | `EXTERNAL_APPROVAL_REQUIRED` |
| EXT-13 | DBA | 生产备份策略、保留周期、真实备份文件校验 | 备份计划、保留周期、最近备份文件大小/SHA256/可恢复性校验记录 | `EXTERNAL_APPROVAL_REQUIRED` |
| EXT-14 | DBA | 隔离恢复演练报告 | 从真实备份恢复到隔离库的记录、耗时、校验结果、RPO/RTO 实测 | `EXTERNAL_APPROVAL_REQUIRED` |
| EXT-15 | DBA | 权威 Schema 迁移方案、迁移失败恢复、应用回滚与数据库恢复顺序、审批要求 | 迁移步骤/检查点/回滚脚本/审批人；明确迁移失败恢复与应用回滚先后顺序 | `EXTERNAL_APPROVAL_REQUIRED` |
| EXT-16 | 运维负责人 | 腾讯云生产 Node/PostgreSQL/Git 版本、Express 运行目录与代码版本 | 只读命令输出与版本标识（脱敏）；与候选版本对账 | `EXTERNAL_APPROVAL_REQUIRED` |
| EXT-17 | 运维负责人 | Nginx/HTTPS/systemd/PM2 配置只读盘点 | 站点配置摘要、TLS 证书到期、进程托管与自启、反向代理目标；不输出秘密值 | `EXTERNAL_APPROVAL_REQUIRED` |
| EXT-18 | 运维负责人 | 生产配置变量名称与缺失清单（不得输出秘密值） | 变量名/来源/是否缺失/注入机制（环境变量/密钥管理）说明；不含任何值 | `EXTERNAL_APPROVAL_REQUIRED` |
| EXT-19 | 运维负责人 | 日志、监控、磁盘、备份任务盘点 | 日志目录/轮转/监控告警/磁盘使用率/备份 cron 只读输出 | `EXTERNAL_APPROVAL_REQUIRED` |
| EXT-20 | 运维负责人 | H5 旧入口与飞书直写路径盘点、非首批入口安全关闭方案 | 列出真实可达写入路径及关闭方式（网络/路由/权限/开关）；不得只隐藏菜单 | `EXTERNAL_APPROVAL_REQUIRED` |
| EXT-21 | 业务负责人 | 首批发布范围确认：事故模块是否开放、三违模块范围、报告人强制规则 | 书面确认首批开放/暂缓模块清单、报告人必填适用范围、非首批入口关闭确认 | `EXTERNAL_APPROVAL_REQUIRED` |

## C. 本轮已知缺口（如实保留）

| 编号 | 缺口 | 影响 | 责任方/下一步 |
|---|---|---|---|
| GAP-01 | 双底座全部权威材料未收到 | 无法完成权威 Schema 与候选真实 PG 全量集成验收；BLK-13 仅完成降级，缺表根因的权威归属未定 | 双底座工作线按 EXT-01~10 交付；收到后逐项与 FIX02/FIX03 候选比对形成差异报告 |
| GAP-02 | DBA 生产只读盘点、备份/恢复演练未提供 | 无法判定生产数据可恢复性与迁移回滚可执行性 | DBA 按 EXT-11~15 提供；之后另授权执行 |
| GAP-03 | 运维生产盘点未提供 | 无法确认生产运行版本、进程托管、HTTPS、配置注入、旧写入路径关闭状态 | 运维按 EXT-16~20 提供只读盘点 |
| GAP-04 | 任务文本“503”未实际出现；实际触发为静态代理 502 | 只验证了服务不可用 502 与真实超时；未验证候选 Express 自身返回 503 的分支 | 由独立验收确认是否接受 502 作为“服务不可用”证据；如需 503 需明确真实 503 来源（候选 Express 无 503 注入开关） |
| GAP-05 | 事故报告人后端校验对省略字段的历史调用仍兼容 | 若业务要求所有新接口调用强制报告人，当前兼容策略不够严格 | 业务负责人确认 EXT-21；确认后如需强制可收紧 schema 并更新回归 |
| GAP-06 | 事故调查详情中“调查记录”与摘要字段双轨（`accident_investigations` 台账 + `accidents.investigation_process/cause_analysis`） | 权威 Schema 未到前不能确认双轨字段是否为生产正式模型 | 随 EXT-01/03/06 核对并纳入差异报告 |
| GAP-07 | 隔离 E2E 为可选员工新增了组织关系测试夹具 | 仅隔离库测试数据，不属于生产 Schema/种子数据；生产必须由权威迁移/主数据提供 | 不随代码迁移；生产验收时确认组织数据来源 |

## D. 禁止事项遵守情况

- 未修改 main、未更新/合并 PR #7、未部署生产、未执行生产迁移、未修改生产数据/配置/服务/Nginx/systemd/飞书权限、未覆盖 D 盘原始微信小程序。
- 未通过降权、跳测、删测制造 PASS；首次全量 Jest 失败日志保留；503 未产生如实登记 GAP-04。
- 未自行创建权威表结构；BLK-13 只做缺表降级并保留外部核对项。