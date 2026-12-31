# 阻断项总表（HSE-PREPRODUCTION-AND-PG-DISCOVERY-02）

| ID | 级别 | 阻断项（事实/分类） | 责任执行方 | 前置条件 | 验证方法 | 预计影响 | 回滚方法 |
|---|---|---|---|---|---|---|---|
| B1 | **BLOCKER** | 生产 PostgreSQL 真实位置未确认；主机无 PG/无连接配置，但云账号资产因无 CAM 只读凭据 `CLOUD_INVENTORY_BLOCKED`（外部阻断） | 项目所有者（提供 CAM 只读 + DB 只读账号）；DBA/云管理员 | 所有者授权，不输出密钥 | 云实例 Describe + `WP-C-READONLY-SQL.sql` 只读结果 | 无法判定生产 Schema 兼容性，阻止生产上线 | 只读查询，无变更需回滚 |
| B2 | **BLOCKER**（需开发评审） | 候选缺少 002–004/完整 baseline，严格空库 `run-migrations.cjs --up` 失败（`relation "public.users" does not exist`） | DeepSeek（独立分支修复）+ 评审 | 不修改原候选分支；独立 worktree | 新空库执行完整 001–011 或等价 baseline，再验证重复执行幂等 | 新环境/灾备空库无法初始化，生产发布需先补 | 新分支可回退，不改生产 |
| B3 | **BLOCKER** | 生产 PG Schema 与候选 001/005–011、`hazard_versions`、`biz_attachments`、`legacy_migration_*`、Outbox 兼容性未验证（依赖 B1） | DeepSeek（拿到只读权限后）；DBA 审核 | B1 完成 | 只读 SQL + Schema diff + 孤儿/重复数据检查 + 锁表/长事务评估 | 直接迁移可能失败或锁表；没有生产兼容性结论 | 仅只读审计；生产变更前先备份和回滚演练 |
| B4 | **BLOCKER** | 生产 `/opt/h5-mobile` 旧 H5 仍直写飞书，双主写风险持续；切统一 Express API/关闭旧写入口未审批 | 项目所有者审批；DeepSeek 出方案/执行受控切换 | B1–B3 完成、备份、灰度/回滚方案批准 | 旧写入口关闭后监控飞书写入降至 0；统一 API 健康、PG+Outbox 写入正常 | 继续产生飞书独立数据，统一架构无法成为唯一底座 | 恢复旧 H5 写入口（配置级）并核对飞书与 PG 差异 |
| B5 | **BLOCKER**（外部） | 当前候选 SHA `c0f23a...` 无 GitHub Actions Run；历史 PR #9 job 注解显示账户账单/额度阻断 | 项目所有者处理 GitHub Billing；DeepSeek 不执行付费/不改 workflow | 账户 billing 恢复，确认可消耗 minutes | `gh workflow run ci-cd.yml --ref ... -f deploy_enabled=false`，核对 head_sha 与 deploy=skipped | 无当前 SHA CI 证据，不能作为发布准入 | 不触发/取消 run；不改代码 |
| B6 | **BLOCKER**（外部） | 真实微信 AppID/Secret 联调、真实飞书导出/迁移、真实 COS 附件迁移未授权，仅本地 mock/合成演练 | 项目所有者授权；微信/飞书管理员配合；DeepSeek 执行 | 安全交付真实凭据（不入仓库）、隔离环境、授权范围 | 真机 wx.login + 员工绑定 + 历史 token 下载；飞书导出 dry-run 对账；真实失败注入 | 小程序无法真实登录/历史数据不能上线迁移 | 授权回收；不改生产配置；保留原飞书写入口 |
| B7 | **HIGH/BLOCKER**（资源/运行时） | 生产主机 3.6 GiB 无 swap、默认 Node v20.20.2 不满足候选要求（有 `/opt/hse-node22` v22.23.2 但未被服务使用），承载统一架构未压测 | 项目所有者审批资源/启动方案；DeepSeek 做验证 | 评估外部托管 PG 或扩容/swap；审批后配置 Node22 | 内存/CPU/连接数压测与启动检查 | 统一架构上线可能 OOM 或 Node 版本不兼容 | 回退到旧 H5；不修改现有服务前先备份配置 |
| H1 | HIGH | 基线 Jest 2 个套件 `hazard-ac-integration-contract`、`hazard-edit-delete-boundary` 共 13 测试失败（已复现于未修改基线 `c0f23a18...`） | DeepSeek 独立 FIX 任务 | 独立分支，不混本轮 | 修复 mock/SQL 契约并全量 Jest 通过 | 不能宣称测试全绿；发布门禁不完整 | 独立分支可回退 |
| H2 | HIGH | 前端 Vben 未安装 `node_modules`，lint/typecheck/build 未执行 | 所有者批准安装依赖后 DeepSeek 执行，或 CI 恢复后跑 | 网络/依赖可用、不污染用户目录 | pnpm lint/typecheck/build 真实日志 | 生产前端构建状态未知 | 不修改现有前端产物 |
| H3 | MEDIUM | 真实飞书同步失败注入未执行；本地仅 mock/同事务逻辑验证 | DeepSeek 在隔离测试环境（需测试飞书凭据或本地模拟服务） | 不连生产飞书；可用本地 fake server | 注入同步超时/500，验证 PG 数据保留、Outbox 重试/死信 | 真实运行下同步失败行为未实测 | 仅测试环境 |
| H4 | MEDIUM | ACC03 bridge fixture 依赖合成 `employee id=1` 与 legacy FK `fk_hazards_checker_id` | DeepSeek 测试脚本修正或文档化 | 不改生产数据 | 新隔离库自动种子并复跑 | 手工复现测试需额外步骤 | 无生产影响 |
| P1 | POST_RELEASE | 真实生产数据量/慢查询/监控告警阈值与容量压测可在上线后按监控迭代 | 运维/DeepSeek | 上线与监控打通 | 生产监控 7 天观察 | 性能优化延后 | 监控回退/扩容 |
| P2 | POST_RELEASE | 小程序真实 UI 真机细节与 Vben 视觉回归可在灰度后优化 | DeepSeek/业务 | 真机与测试账号 | 灰度反馈与缺陷跟踪 | 不影响核心数据安全 | 前端版本回退 |

## 说明

- 级别定义：`BLOCKER` 必须上线前解决；`HIGH` 高风险，原则上上线前解决；`MEDIUM` 可带条件进入受控发布但需监控/预案；`POST_RELEASE` 可上线后迭代。
- 外部阻断：B1、B5、B6 以及 B7 审批部分属于项目所有者/外部授权，不由 DeepSeek 代为绕过。
- 所有“已验证事实”均见 `evidence/` 原始日志；“执行方报告/说明性材料”不标为生产事实。
