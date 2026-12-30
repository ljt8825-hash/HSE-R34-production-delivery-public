# 08-REMAINING-BLOCKERS — 剩余 P0/P1/P2 清单（FIX02 基线与本轮更新）

固定候选 `a585862...`；沿用 FIX01 编号，本次仅记录真实状态，不把 NOT_RUN/EXTERNAL 改写成 PASS。

## P0（阻断生产发布审批）

| 编号 | 阻断 | 轮次状态 | 责任方 | 解除/验收 |
| --- | --- | --- | --- | --- |
| B-01 | 权威完整 PG DDL 未交付 | **EXTERNAL_BLOCKED** | DBA+数据架构 | D1a 交付，空库隔离重建 0 报错、与 D4 一致 |
| B-02 | BASE `users/employee` 定义未交付 | **EXTERNAL_BLOCKED** | DBA+安全 | D1b 交付，001 外键目标齐全、无默认口令 |
| B-03 | 正式空库 bootstrap 不可通过 | **EXTERNAL_BLOCKED** | DBA+后端 | B-02 后按账本链重建通过 |
| B-04 | 权威 Schema 指纹未交付 | **EXTERNAL_BLOCKED** | DBA | D2 交付，隔离复算逐位一致 |
| B-05 | 官方迁移账本未交付、候选未入账 | **EXTERNAL_BLOCKED / 候选 EXTERNAL_APPROVAL_REQUIRED** | DBA+后端 | D3 交付，隔离账本链+候选往返通过 |
| B-06 | 表/字段/约束/索引权威清单未交付 | **EXTERNAL_BLOCKED** | DBA | D4 交付，catalog diff 签字 |
| B-07 | 错误码与事务边界规范未交付 | **EXTERNAL_BLOCKED** | 后端+安全 | D7 交付并评审 |
| B-08 | Compose 运行态未验证 | **NOT_RUN**（本机无 Docker；本轮新增原生 PG/Express 运行态 PASS，不等于 Compose PASS） | 运维+发布 | 授权隔离/预发主机执行 Compose/重建/回滚并回传 |
| B-09 | 生产主机只读核查未授权 | **EXTERNAL_BLOCKED** | 发布审批人+运维 | 一次性只读盘点并对照隔离配置 |
| B-10 | 三违自动扣分分步补偿非单事务 | **NOT_RUN（已披露）** | 后端 | 首批自动考核关闭；后续单事务或书面风险接受 |
| B-11 | SIGKILL 重启收敛/断连自动重连/真实抛错 E2E/legacy CLOSED 撤销链 | **NOT_RUN** | 后端 | 补自动化回归；首批准入不以自动考核为前提 |
| B-12 | 经理岗自动考核依赖台账未交付 | **EXTERNAL_BLOCKED** | 业务+数据架构 | 交付 `driver_three_violation/driver_monthly` 定义或书面豁免 |
| B-13 | 权限余量 G-1/G-2/G-4/G-6/G-7 | **NOT_RUN / PASS_WITH_GAPS** | 业务裁定+后端安全 | 业务书面裁定数据范围并实现 HTTP+DB 验证 |
| B-14 | D5 业务契约、D6 Outbox、D8 文件存储契约未成文 | **EXTERNAL_BLOCKED** | 后端+安全 | 成文并复核 |
| B-15 | 真实 COS 附件/预签名未验证 | **NOT_RUN** | 后端+安全+运维 | 隔离测试桶 put/get/delete/签名/越权用例 |
| B-16 | 秘密扫描分类待逐条人工签字 | **待签字**（FIX01 629 条分类沿用；FIX02 交付包另行扫描） | 安全 | 逐条复核并签字；真实秘密清除轮换 |

## P1

- **P1-01 生产运营审批**：Nginx/HTTPS/systemd/Compose、备份周期与恢复演练、告警、连接池资源限制、旧 H5/Cloudflare 直写入口关闭，均待运维一次性回执；属 `PRODUCTION_OPERATIONAL_APPROVAL_REQUIRED`。
- **P1-02 真实飞书租户集成**：本轮 `FEISHU_SYNC_ENABLED=false`，Outbox 真实消费/重试/死信 NOT_RUN；生产首批建议关闭同步或灰度启用，验证后开启。
- **P1-03 历史凭据风险**：6 处旧测试密码在公开证据保留目录，未获授权清理；按潜在泄露处理，生产复用待 DBA/运维核验；详见 `10-LEGACY-CREDENTIAL-RISK.md`。
- **P1-04 业务规则未签**：事故报告人、三违来源、隐患关闭权限、数据范围、首批组织范围，详见 `06-BUSINESS-CONFIRMATION.md`。
- **P1-05 历史飞书数据回填与对账**：未执行、方案未交付（D8）。

## P2

- 历史 typecheck 债 229 条；PITR/备份加密/异地副本/APM 告警；生产规模数据迁移耗时/锁/NULL 回填演练（NOT_RUN）；小程序真机、旧 H5 全量迁移、旧 Worker 迁移后置；视觉/体验/低优先级重构。

## 本轮源码修改清单

- 修改文件：**无**（`git diff --name-only` 相对 FIX01 为 0；候选 HEAD 与 FIX01 同一提交）。
- 新增交付证据/脚本仅位于 `F:\hse-sprint13-fix02\` 与公开证据仓库，不在 HSE 业务源码仓库。