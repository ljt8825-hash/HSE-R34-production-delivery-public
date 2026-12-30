# SPRINT13FIX01-PRODUCTION-BLOCKERS — 生产阻断与风险清单（Sprint-13-FIX01）

| 项 | 值 |
| --- | --- |
| 候选坐标 | `integration/hse-sprint13-fix01-release-candidate` @ `a585862f3b0b275b8f7bcd4ae52072dafd94230c`（tree `5c5812029ec2bd9b5cfd6be4313460eb714039c4`，parent `8cfd53aaae317137937c6b639b27dc9e9f538800`） |
| 固定基线 | `integration/hse-sprint13-production-candidate` @ `53933c1ccf3c1b41d53412fdce5140ee7f6cd225` |
| 技术判定 / 生产准入 | `PASS_WITH_GAPS` / **`NOT_READY`** |
| 终态 | `COMPLETED — WAITING FOR CHATGPT INDEPENDENT ACCEPTANCE` |
| 责任方标注 | 以角色标注（DBA / 数据架构 / 后端 / 安全 / 发布审批人）；日历日期由发布审批人回填，不编造 |

---

## 1. 阻断清单（按严重度）

### P0 — 阻断「首批上线提交生产发布审批」

| # | 阻断 | 责任方 | 状态 | 证据 | 要解除需做什么 | 验收方法 |
| --- | --- | --- | --- | --- | --- | --- |
| B-01 | 权威完整 PG DDL（除 BASE 身份表外全量基础表）未交付 | DBA + 数据架构权威方 | **EXTERNAL_BLOCKED** | `SPRINT13FIX01-EXTERNAL-DELIVERY-MATRIX.md` D1a；`SPRINT13-DB-AUTHORITY-STATUS.md` §2 | 交付可执行 DDL（含列类型/约束/索引/注释/GRANT/RLS/幂等口径）并归档哈希 | 隔离 `test_` 库空库 fail-closed 重建无报错、无半套结构；与 D2/D4 比对一致；独立评审签字 |
| B-02 | BASE `public.users` / `public.employee` 身份表定义未交付 | DBA + 数据架构；安全复核 | **EXTERNAL_BLOCKED** | 同上 D1b；001 共 10 处外键引用 | 交付两表权威定义（主键/唯一/非空/生成策略/RLS），不得内置默认口令种子 | 重建后外键目标齐全；身份链读写/跨组织拒绝用例通过；独立评审签字 |
| B-03 | 正式空库 bootstrap 不可通过 | DBA + 后端 | **EXTERNAL_BLOCKED**（由 B-02 决定） | `SPRINT13FIX01-MIGRATION-VERIFY.md` | B-02 交付后重跑 001→… 账本链 | 隔离空库账本逐版本上滚至基线 `ledger` 完整 |
| B-04 | 权威 Schema 指纹未交付 | DBA | **EXTERNAL_BLOCKED** | 矩阵 D2 | 交付冻结指纹（表/列/约束/索引规模哈希 + 关键对象哈希 + 规范化口径 + 工具/PG 版本） | 隔离复算逐位一致；偏差有书面裁定 |
| B-05 | 权威迁移账本未交付；候选迁移未入账 | DBA + 后端负责人 | **EXTERNAL_BLOCKED** / 候选 `EXTERNAL_APPROVAL_REQUIRED` | 矩阵 D3、§3.1（01/02/13/补偿候选） | 账本基线起点、版本号+文件 SHA256、上/下滚、失败回滚口径；候选链审批留痕并入账本 | 账本可校验；全链往返 up→幂等→down→up 0 差异 |
| B-06 | 表/字段/约束/索引权威清单未交付 | DBA | **EXTERNAL_BLOCKED** | 矩阵 D4 | 逐表逐列清单+废弃/保留/迁移判定 | 隔离库目录逐项 diff 并签字 |
| B-07 | 错误码与事务边界规范未交付 | 后端负责人 + 安全负责人 | **EXTERNAL_BLOCKED** | 矩阵 D7 | 成文错误码表、事务边界、失败回滚与一致性判定标准 | 与代码枚举逐项对照；条款经安全复核 |
| B-08 | 正式部署方式为 Compose，但 Compose 运行态本轮未验证 | 发布/运维负责人 + 后端负责人 | **NOT_RUN**（环境无 Docker；非代码缺陷） | `SPRINT13FIX01-RUNTIME-VERIFICATION.md` §部署方式判定；`deploy/docker-compose.production.yml` | 在具备 Docker 的授权预发/隔离主机执行 `deploy/docker-compose.production.yml` 运行态验证（前端/后端/worker/db/健康检查/备份 profile）及 `deploy/deploy.sh`/`deploy/rollback.sh` 失败回滚 | 记录命令+exit+健康探针+回滚后指纹一致；未通过前不得声明首批具备端到端运行条件 |
| B-09 | 生产主机只读核查未获授权 | 发布审批人 | **EXTERNAL_BLOCKED** | 同上 | 授权后只读核查 OS/进程/端口/环境（脱敏）/PG 版本与扩展/Nginx/CF/COS/Outbox/APM | 只读输出留档，与隔离配置对照 |

### P1 — 阻断「能力对外放行 / 安全复核」

| # | 风险/阻断 | 责任方 | 状态 | 证据 | 缓解 / 解除 |
| --- | --- | --- | --- | --- | --- |
| B-10 | 三违自动扣分仍为「扣分记录—快照更新—事件状态」分步语句，非单事务 | 后端负责人 | **NOT_RUN**（已披露） | `SPRINT13FIX01-ASSESSMENT-COMPENSATION.md` 事务边界章节；`-ASSESSMENT-CONSISTENCY.md` | 当前以幂等 + 两段部分唯一索引 + 事件状态机（`pending/failed/processing/applied`）+ 补偿重放收敛兜底；存在“扣分已提交、快照未刷新”窗口；解除：合并为单事务或出具正式风险接受；**在此之前自动考核不对外开放** |
| B-11 | 进程 SIGKILL 后 OS 级重启 E2E 收敛、DB 断连后连接池自动重连、引擎真实抛错服务级 E2E、事件侧 legacy `CLOSED/UNCLOSED` 撤销链 | 后端负责人 | **NOT_RUN** | WP-B 报告 NOT_RUN 表 | 补做自动化回归；已在库内验证 stale processing 收敛与断连 fail-closed |
| B-12 | 经理岗自动考核依赖 `driver_three_violation` / `driver_monthly` 等台账未交付 | 业务代表 + 数据架构 | **EXTERNAL_BLOCKED** | 矩阵 §3.2；`SPRINT13FIX01-ASSESSMENT-CONSISTENCY.md` | 保持自动考核关闭/隔离；交付台账定义或书面豁免后评估解锁 |
| B-13 | 权限余量：G-2 admin/hse_manager 跨组织无行级组织过滤、三违当事人跨组织未 403；G-1 inspector/township_manager 宽读口径待业务裁定；G-4 非隐患域写侧词表与存量中文回填；G-6 员工/事故写路径字段级行级隔离未逐字段展开；G-7 非培训路径 dept 读法 | 业务裁定人 + 后端/安全负责人 | G-1 **NOT_RUN**；其余 **PASS_WITH_GAPS** | `SPRINT13FIX01-PERMISSIONS-AUDIT.md`、`-PERMISSIONS-RBAC-MATRIX.md` | 业务书面裁定数据范围口径→按裁定实现并 HTTP+DB 双验证；未扩大管理员权限、未重构 auth |
| B-14 | API 契约（D5）、Outbox/Worker 契约（D6）、文件存储契约（D8）未成文 | 后端负责人 + 安全负责人 | **EXTERNAL_BLOCKED** | 矩阵 D5/D6/D8 | 交付成文契约并复核权限/数据范围/反向写禁令/COS 签名与生命周期 |
| B-15 | COS 真实对象/预签名未验证；附件仅本地磁盘模式 | 后端负责人 + 安全负责人 | **NOT_RUN** | `SPRINT13FIX01-PC-E2E-CLOSURE.md` §7.4；`-RUNTIME-VERIFICATION.md` | 隔离测试桶 put/get/delete/签名用例 + 桶最小权限/生命周期复核 |
| B-16 | 秘密扫描 629 条未逐条人工签字（已按 test_fixture 418 / documentation 110 / source_or_config 101 分类，无本轮新增生产秘密） | 安全负责人 | 分类完成，**待逐条复核签字** | `evidence/secret-scan-result.json`；`logs/secret-scan-meta.log` | 逐条复核：真实秘密→清除并轮换；示例/测试占位→标注；误报→规则收敛 |

### P2 — 非阻断（后置 / 体验 / 历史债）

| # | 项 | 状态 | 说明 |
| --- | --- | --- | --- |
| B-17 | PC typecheck 229 条历史类型债 | 历史债（不在本轮范围） | 本轮改动文件 0 新增；不为清零改无关模块、未弱化 tsconfig；清单见 `-PC-TYPECHECK-AND-PRODUCT.md` |
| B-18 | PITR / 备份加密 / 异地副本 / APM 告警 | NOT_RUN | 隔离条件不具备；生产运维能力需发布审批时评估 |
| B-19 | 生产规模数据迁移耗时/锁/NULL 归一回填 | NOT_RUN | 隔离库 0 行业务数据；上线前需在预发规模数据演练 |
| B-20 | 微信小程序真机、旧 H5 全量迁移、旧 Worker 迁移 | **后置（B 类）** | 见 `SPRINT13FIX01-FIRST-RELEASE-SCOPE-FREEZE.md` §3；不删除不破坏，隔离+恢复条件成文 |

---

## 2. 已解除的 Sprint-13 阻断（本轮修复对照）

| Sprint-13 阻断 | FIX01 状态 | 证据 |
| --- | --- | --- |
| `assessmentEventService` 失败回写 SQL 在真实 PG `42883` | **已修复**（PASS） | `logs/wp-b-probe-failure.log`；`-ASSESSMENT-COMPENSATION.md` |
| 补偿领取无并发保护 | **已修复**（PASS；4 路并行仅 1 路生效） | `evidence/wp-b-assessment/final-state.txt` |
| PC grid-records 身份异常 200 空列表（G-3） | **已修复**（403 fail-closed，DB 不变） | `-PERMISSIONS-VERIFY.md` |
| PC grid-records 无详情 GET（G-5） | **已修复**（跨组织不可见 code -2） | 同上 |
| 写接口 legacy 中文组织词表（G-4 主路径） | **已修复主路径**（余量见 B-13） | `d6c30cb`、`a585862`、全量 Jest |
| 培训接口 `employee.department` 500（G-7 主路径） | **已修复**（200，join `hse_org_unit`） | `-PERMISSIONS-VERIFY.md` |
| 派发任务流空夹具未实测（G-8） | **已实测**（越权 403 + DB 不变；本人 200 done） | 同上 |
| PC 浏览器三闭环 NOT_RUN | **已解除**（三条真实浏览器 UI 全链 PASS） | `-PC-E2E-CLOSURE.md` §7、`ui-flow/db-readback.json` |
| 构建产物含演示口令 `admin123` 默认凭据 | **已解除**（仅剩弱口令拒绝词典） | `-PC-TYPECHECK-AND-PRODUCT.md` §3 |
| t3 审计 JSON 漂移 | **已重生成**（occurrences 3408） | `logs/organizer-t3-audit-regen.log` |

---

## 3. 风险与边界声明

- 本轮仅在隔离环境验证，**生产环境零变更**；未连接或修改腾讯云正式业务数据库，未执行任何生产 DDL/迁移/数据修复，未部署/重启/停止/切流/回滚/改生产配置，未改 D 盘小程序，未改 main、未合并 PR #7、未覆盖 Sprint-08..13 历史证据。
- 上传成功 ≠ ChatGPT 独立验收通过 ≠ 生产 READY；候选迁移均 `EXTERNAL_APPROVAL_REQUIRED`，未写入正式迁移账本；未自造 BASE 表、未编造权威 Schema。
- 所有 `NOT_RUN` / `EXTERNAL_BLOCKED` / `EXTERNAL_APPROVAL_REQUIRED` 均不计 PASS；未用形式性测试替代真实证据。