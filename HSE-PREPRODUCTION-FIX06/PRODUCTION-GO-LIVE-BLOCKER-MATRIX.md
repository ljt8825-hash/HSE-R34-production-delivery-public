# FIX06 上线阻断收敛矩阵（PRODUCTION-GO-LIVE-BLOCKER-MATRIX）

口径：仅“有可核验实际证据”才可标 `PASS`；方案/静态审查不等于完成；外部未提供一律 `EXTERNAL_APPROVAL_REQUIRED` / `NOT_RUN`。本矩阵不改变“生产零变更、不得自行宣布生产 READY”。

## 1. 逐项分类（任务5清单）

| ID | 阻断项/核查项 | 优先级 | 分类 | 状态 | FIX06 实际证据/缺口 | 解除条件（最小动作） | 责任方 | 解除后可推进 |
|---|---|---|---|---|---|---|---|---|
| B01 | 生产 PostgreSQL 只读审计权限及 DBA 配合 | P0 | `EXTERNAL_APPROVAL_REQUIRED` | OPEN / NOT_RUN | 生产只读账号/网络未提供；FIX05 `PRODUCTION-PG-READONLY-AUDIT.sql` 已本地只读验证；FIX06 专用 schema-status 集成 3/3 通过仅证明隔离夹具，不证明生产 | DBA 提供只读账号（CONNECT+SELECT+只读系统目录）与来源白名单，执行审计 SQL 并保存结果 | DBA/云管理员 | 真实生产结构兼容性判定 |
| B02 | 生产数据库结构、迁移基线与迁移台账 | P0 | `EXTERNAL_APPROVAL_REQUIRED` | OPEN / NOT_RUN | 未连接生产；生产迁移执行器仅允许 `test_*`，需 DBA 迁移方案/窗口；FIX06 专用夹具库 `schema_migrations` 仅夹具 | 凭 B01 结果确认 schema/迁移台账；DBA 审批迁移窗口与回滚/补偿方案；在隔离库完整预演 | DBA+研发 | 生产迁移审批与实施 |
| B03 | 生产备份、PITR 及恢复演练 | P0 | `EXTERNAL_APPROVAL_REQUIRED` | OPEN / NOT_RUN | 无生产备份/恢复实例权限；FIX05 仅方案 | DBA 提供备份策略、PITR 时间点与隔离恢复演练记录（RTO/RPO） | DBA | 迁移窗口与灾难恢复审批 |
| B04 | 生产主机只读审计权限 | P0 | `EXTERNAL_APPROVAL_REQUIRED` | OPEN / NOT_RUN | 无腾讯云生产主机/Nginx/systemd/证书只读访问；FIX06 已在隔离 VM 完成权限/模板/Nginx-TLS stub 组件演练，但真实主机与真实 Express+PG 未验 | 运维提供生产主机只读账号与盘点窗口，输出服务/Nginx/location/证书/旧 H5/端口/权限/环境变量清单 | 运维 | 生产部署方案定稿与变更审批 |
| B05 | 旧 Cloudflare Worker 及飞书直接写入风险 | P0 | `EXTERNAL_APPROVAL_REQUIRED` | OPEN / NOT_RUN（静态审查完成，生产未核验） | FIX06 重跑 `audit-feishu-write-paths.cjs` exit 0：34 findings，唯一允许生产写端 `server/services/feishuBitableClient.js`；旧 `grid-mobile-cloudflare/worker/storage/feishuAdapter.js` 仍为 `legacy_runtime_direct_writer`（`production_ready=false`）；旧 Worker 默认守卫关闭不等于生产 env 已关闭 | Cloudflare 只读确认生产部署版本/环境变量/路由；审批下线或隔离旧 Worker，撤销生产飞书写凭据，确认旧写路由不可达 | 运维/飞书管理员 | 飞书只读展示副本架构成立；才可进入真实飞书联调后开启审批 |
| B06 | 微信 AppID、AppSecret、业务域名与测试员工账号 | P0（阻断小程序上线） | `EXTERNAL_APPROVAL_REQUIRED` | OPEN / NOT_RUN | 无真实 AppID/AppSecret/HTTPS 白名单/测试员工；仅本地 JWT 模拟 | 小程序管理员提供测试 AppID/Secret（仅安全配置，禁止进 Git/日志/证据包）、HTTPS 业务域名白名单、测试员工账号与绑定规则确认 | 小程序管理员+业务+运维 | 真机登录→绑定→权限→解绑联调 |
| B07 | 飞书测试租户、多维表格及最小权限应用 | P0（阻断同步能力上线） | `EXTERNAL_APPROVAL_REQUIRED` | OPEN / NOT_RUN | 无测试租户/表副本/最小权限应用/字段映射；Worker 字段映射 fail-closed | 飞书管理员提供独立测试租户、表副本、仅所需表/字段权限应用；业务确认字段映射；验证幂等/重试/死信/对账 | 飞书管理员+业务 | 隔离 Worker 真实联调，之后才可申请 `FEISHU_SYNC_ENABLED` |
| B08 | COS 测试桶及附件访问权限 | P1（阻断 COS 驱动上线） | `EXTERNAL_APPROVAL_REQUIRED` | OPEN / NOT_RUN | 无隔离测试桶/最小权限子账号；生产模板保持 `ATTACHMENT_STORAGE_DRIVER=local` | 云管理员提供独立测试桶、仅测试前缀最小权限子账号（禁止连接生产桶）；验证上传/下载/短时签名 URL/过期/越权/删除权限/生命周期/GC | 云管理员+研发 | COS 驱动联调与切换审批 |
| B09 | 域名、TLS 和正式证书 | P0（阻断部署与真机） | `EXTERNAL_APPROVAL_REQUIRED` | OPEN / NOT_RUN | 域名/证书/独立子域决策未提供；FIX06 仅隔离 VM 自签 TLS + stub upstream 验证 Nginx 模板可运行 | 业务/运维确定独立子域优先方案，提供/审批 TLS 证书、DNS 与 Nginx 变更窗口 | 业务/运维/域名管理员 | 生产 Nginx/TLS 配置与 HTTPS 就绪验证 |
| B10 | 历史飞书/H5 数据导出、迁移及完整性核对 | P1（阻断历史数据迁移） | `EXTERNAL_APPROVAL_REQUIRED` | OPEN / NOT_RUN | 无真实只读导出；FIX05 映射/脚本覆盖仅活动培训与附件 staging，员工/组织/用户/绑定/巡检/隐患正式迁移未演练；不得飞书历史直接写正式 PG | 业务提供只读导出与口径；研发补齐迁移脚本；在隔离库试迁、全量/抽样核对、回滚/旧入口关闭演练 | 业务+研发+DBA | 历史数据迁移实施与切换 |
| B11 | 真实微信设备联调 | P0（阻断小程序上线） | `NOT_RUN`（依赖 B06） | OPEN / NOT_RUN | 无真实设备/账号，未执行 | 获得 B06 资源后按清单跑真机场景并保存日志/截图/脱敏证据 | 小程序管理员+业务+研发 | 小程序生产入口发布审批 |
| B12 | 生产部署、回滚及监控验证 | P0（阻断上线） | `EXTERNAL_APPROVAL_REQUIRED` + Linux隔离预发 `NOT_RUN` | OPEN / NOT_RUN | FIX06 完成部署权限修复、模板校验、脚本 PLAN_ONLY、隔离权限实测、Nginx/TLS stub；隔离 VM 无 systemd PID1/无 PG，所以真实 systemd start/stop、真实 Express+PG 健康/就绪、真实故障回滚与监控告警/日志脱敏均未执行；生产零变更 | 提供隔离 Linux 预发（systemd+PG）或生产变更窗口；按 FIX05/FIX06 部署预案执行并验证 health/管理员 JWT `/api/postgres/status online=true`；配置监控告警；人工审批回滚演练 | 运维+研发+DBA | 生产发布审批（仍需最终 Go/No-Go） |

## 2. 本轮已通过代码/隔离证据解决的本地项

| 项 | 分类 | 状态 | 证据 |
|---|---|---|---|
| 部署目录运行账号可写代码风险 | `LOCAL_COMPLETABLE` | **PASS** | Linux VM root+非 root 实测 `PERMISSION_TEST_PASS`；`logs/linux-rehearsal/permission-test-attempt3-pass.log`；模板校验 exit 0 |
| PostgreSQL 专用集成测试夹具缺失 | `LOCAL_COMPLETABLE` | **PASS** | 专用库 `test_hse_t0b_e_schema_01` 12 表夹具；`r04-t3-schema-status.integration.test.js` 3/3 PASS，exit 0 |
| 全量 Jest 回归 | `LOCAL_COMPLETABLE` | **PASS**（第2轮） | 178 suites / 2872 tests PASS，exit 0；首次 5 suites/22 tests 失败日志保留并定位修复（日期跨日失效/过滤字面量/审计文件数） |
| Vben PC 生产构建与配置审计 | `LOCAL_COMPLETABLE` | **PASS** | build exit 0，429 文件/7,827,701 bytes，dist 门禁 0 findings，`_app.config.js`=/api，无 mock 域名/示例 key |
| 飞书直接写入代码静态审计 | `LOCAL_COMPLETABLE` | **PASS（静态）** | `evidence/fix06-feishu-direct-write-audit.json` exit 0；34 findings；旧 Worker 仍为阻断 |
| 双底座架构主干一致性 | `LOCAL_COMPLETABLE` | **PASS_WITH_GAPS** | 见 `CROSS-PLATFORM-ARCHITECTURE-GAP-REPORT.md`（代码层成立，生产实际部署/真实外部联调未验） |
| systemd 单元语法/模板静态校验 | `LOCAL_COMPLETABLE` | **PASS（仅 verify/静态）** | `systemd-analyze verify` exit 0；不等于真实 systemd 启动运行 |
| Nginx 模板/TLS/反代基础行为 | `LOCAL_COMPLETABLE` | **PASS（仅 stub 隔离）** | 自签 TLS + stub upstream HTTPS/路由/跳转/静态页；不是生产/真实 Express 验证 |

## 3. 外部资源未提供时对上线时间的影响

无生产只读访问/DBA 窗口 → B01/B02/B03 不能启动，整个发布审批无真实生产 schema 与恢复依据；无旧 Worker 下线授权 → 双写/直写风险无法关闭，阻断上线；无域名 TLS → 无法配置生产 Nginx/真机；无微信/飞书/COS 测试资源 → 小程序、飞书同步、COS 附件能力只能保持关闭/未上线；无隔离 Linux 预发 → 只能提交方案，不能把 systemd/Express+PG/回滚演练写成 PASS。

## 4. 状态字段

- `CODE_STATUS`: **PASS_WITH_GAPS**
- `LOCAL_TEST_STATUS`: **PASS**
- `PREPROD_DEPLOYMENT_STATUS`: **PARTIAL / NOT_RUN**
- `PRODUCTION_READINESS`: **NOT_READY**
- `EXTERNAL_APPROVAL_REQUIRED`: **YES**
- `GO_LIVE_DECISION`: **NO_GO（NOT_READY）**
