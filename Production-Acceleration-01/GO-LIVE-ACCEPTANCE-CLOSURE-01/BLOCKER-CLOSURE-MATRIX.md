# BLOCKER-CLOSURE-MATRIX · HSE-GO-LIVE-ACCEPTANCE-CLOSURE-01

- 最终候选 HEAD：`f1517b8996484d9effd83282116a7981562f5d5e`
- 基线 HEAD：`a622f43a5c79b543365ce56ffa913827f7ab2fd4`
- 结论口径：代码级阻断以最终 HEAD 的本机/隔离实测为准；生产侧项目无授权证据，全部 `NOT_RUN` / `NOT_VERIFIED`。

## 1. 上轮遗留及本轮任务收敛

| ID | 问题 | 级别（判定） | 本轮处置 | 结果 | 首发影响 | 本机可验证方案 | 需真实生产环境验证 |
|---|---|---|---|---|---|---|---|
| AC-01-A | 全量 Jest 13 例失败（人员保险/导入日期敏感夹具固定 `2027-01-01`） | P1 阻断（CI/验收全绿） | 夹具改为基于业务日动态日期；未改生产逻辑/未 skip/降断言 | **PASS / CLOSED**；最终 HEAD 180 套件 2995 用例全通过 | 否（已清） | 已完成 | 否 |
| AC-01-B | `/api/demo-data` 生产未禁用、任意认证角色可写 9 张业务表 | P0/P1 阻断（生产数据安全） | 生产入口无条件 403 禁用全部方法；非生产仅 `system_admin`/`admin`；新增 24 项安全矩阵测试 | **PASS / CLOSED**；生产、未登录、普通用户、`hse_manager` 均拒绝且业务表零变化 | 否（已清） | 已完成（本地 mock/隔离） | 生产烟雾复核可选 |
| AC-01-C1 | `hazard_record` 旧闭环可绕过 `hazards` 状态机独立整改/复查/关闭/删除 | P0 阻断（双台账 双权威） | 17 个旧写端点统一 410 守卫，先于 DB/service；旧台账只读、受控暂存与 formal-hazard 桥接保留 | **PASS / CLOSED**（C 任务整体 `PASS_WITH_GAPS`，本条关闭） | 否（已清） | 已完成（真实 PG 集成 20 例 + 表快照） | 否 |
| AC-01-C2 | 复查/关闭人可取自请求体 `reviewerId/operatorId` | P0 阻断（越权/冒名审核） | 权威链路操作人仅取 `req.user`；缺身份 fail-closed；body 冒用拒绝 | **PASS / CLOSED**；单测与集成覆盖 | 否（已清） | 已完成 | 否 |
| AC-01-C3 | `POST /api/risk-control/:id/generate-hazard` 直写 `hazards`（旧中文状态 `未完成`）绕过状态机 | P1 阻断（权威台账旁路） | 路由鉴权后绑定 410 收口守卫；服务层移除直写，直接调用 fail-closed 410 且零 pool 访问 | **PASS / CLOSED**；单测 38 例 + 真实 PG 集成 20 例 | 否（已清；风险→隐患联动暂关闭，不属首发闭环） | 已完成 | 否 |
| AC-01-C4 | web-naive 检查任务详情仍调用旧 `hazard-records` 动作接口 | P2 体验/一致性 | 移除旧提交整改/复核/关闭按钮，操作列只读并引导 `/hazards`；主导航 `/hazards` 使用 `/api/hazards` 不受影响 | **PASS / CLOSED**（web-naive） | 否则仅影响旧检查页操作 | 已完成（vitest 77 通过 + 浏览器 E2E 4/4） | 否 |
| AC-01-D | `completeTask` 无事务/无行锁/缺非法状态守卫 | P1 阻断（并发一致性） | 单事务 + 行锁 + 条件更新 + 状态/归属/组织守卫 + 原子审计；重复请求幂等 | **PASS / CLOSED**；单测 9 + 真实 PG 集成 4（含 8 路并发/回滚/越权/跨组织） | 否（已清） | 已完成 | 否 |
| AC-01-E | 首页安全总览查询不存在列 `hazards.org_unit_id`，错误被吞仍返回 200 | P1 阻断（首页核心数据可靠性） | 改用已核实字段 `hazards.responsible_dept_id`；缺列/缺表/断连显式 `schema_missing`/`error`/`DATABASE_UNAVAILABLE`，不伪造零 | **PASS / CLOSED**（E 任务 `PASS_WITH_GAPS`，本条关闭）；全新库/迁移库/断连实测通过 | 否（已清） | 已完成（真实 PG 全新库+迁移库） | 否 |
| AC-01-F | 生产部署前风险与准备材料需按本轮基线复核 | P1 生产门禁 | 静态审查 + 本机隔离实跑（TLS 27/27、PG TLS 9/9、健康/账本/迁移/治理 138/138、语法 9+13 项全 0）；形成检查清单/脚本/证据清单 | **PASS_WITH_GAPS**（本机部分 PASS；生产侧全部 `NOT_RUN` / `NOT_VERIFIED`） | 是（生产上线前必须补证据） | 本机已完成 | **是** |

## 2. 当前未关闭 / 残余项

| ID | 问题 | 风险等级 | 是否影响 PC 首发 | 本机可验证方案 | 需真实生产环境验证 | 状态 |
|---|---|---|---|---|---|---|
| R-01 | 生产 PostgreSQL 只读结构/账本/SSL/角色/归档/行数核验 | 高（生产门禁） | 部署前阻断；不阻断代码候选验收 | 只读 SQL 已备（`PRODUCTION-READINESS/01-*.sql`） | **是** | `NOT_RUN` / `NOT_VERIFIED` |
| R-02 | 生产 TLS 证书链/CA/主机名/`verify-full` 真实连接 | 高（生产门禁） | 部署前阻断 | 本地隔离 TLS PG 已实测 9/9 | **是** | `NOT_VERIFIED` |
| R-03 | 腾讯云备份/WAL 归档/PITR/异地副本/加密 | 高（生产门禁） | 部署前阻断 | 清单已备（`03-*.md`） | **是** | `NOT_VERIFIED` / `NOT_RUN` |
| R-04 | 隔离实例恢复演练与 RPO/RTO 实测 | 高（生产门禁） | 部署前阻断 | 清单已备（`04-*.md`） | **是** | `NOT_RUN` / `BLOCKED` |
| R-05 | 生产迁移执行与回滚（011~014 无自动 down） | 高（生产门禁） | 部署前阻断 | 本地新库 11/11、二次 0 应用、失败回滚、006 down/reapply 已实测 | **是** | 本机通过；生产 `NOT_VERIFIED` |
| R-06 | Linux 宿主 / Nginx / systemd / 健康严格模式运行态 | 高（生产门禁） | 部署前阻断 | 只读脚本 `05-*.sh` 仅 `bash -n` 通过；本机无 Linux/WSL 发行版 | **是** | `NOT_RUN` / `NOT_VERIFIED` |
| R-07 | web-antd 旧“风险点→生成隐患”按钮前端未移除（后端已 410 零写入） | 低（体验） | 否（不属首发看板范围；无数据风险） | 可后续前端清理并回归 | 否 | 遗留（不阻断） |
| R-08 | `demo-data` 种子代码直写 `hazards`（`is_demo=true`）；仅非生产 `system_admin/admin` 可调用 | 低（已由生产门禁隔离） | 否 | 已有 24 项权限测试 | 否 | 遗留（不阻断） |
| R-09 | 空隔离库上权威隐患闭环全链路 E2E 未单独重跑（API E2E 与浏览器 E2E 已在迁移库通过） | 低（已有等价覆盖） | 否 | 可后续用空库迁移后播种补跑 | 否 | `NOT_RUN`（不阻断） |
| R-10 | 生产准备观察项：`pg-tls-policy.cjs` 缺 `verify-ca`；`DATA_ENCRYPTION_KEY` 未纳入启动强制清单；HSTS/CSP；`server/` 一次性脚本清点；Node 24/22 口径 | 中（部署前确认） | 部署前复核 | 文档已记录，未擅改代码 | 部分需生产宿主确认 | 观察项 |
| R-11 | 历史 TypeScript 229 项基线错误仍存在（本轮 0 新增；修改文件 3 项仅行号平移） | 中（既有技术债） | 否（已阻断级清零，构建/运行按既有） | 已完成逐项对比 | 否 | 遗留（不新增） |
| R-12 | 数据库/Redis/MinIO 等依赖进程运行态、生产真实部署与切流 | 高（生产执行） | 部署前阻断 | 不适用 | **是** | `NOT_RUN` |

## 3. 矩阵结论

- 代码级 P0/P1 阻断（AC-01-A ~ AC-01-F 中本机可验证部分）已清理，最终 HEAD 完整 Jest 与全部定向回归通过，源码与证据可独立核验 → **技术候选可判 `TECHNICAL_CANDIDATE_READY`**（等待 ChatGPT 独立审查确认）。
- 生产侧证据全部缺失 → **`PRODUCTION_STATUS = PRODUCTION_NOT_READY`**；`ELIGIBLE_FOR_PRODUCTION_RELEASE_APPROVAL = false`，在补齐生产只读核验、真实 TLS、备份/PITR/恢复演练、生产迁移审批与 Linux 运行态证据前不得进入发布批准/部署。
