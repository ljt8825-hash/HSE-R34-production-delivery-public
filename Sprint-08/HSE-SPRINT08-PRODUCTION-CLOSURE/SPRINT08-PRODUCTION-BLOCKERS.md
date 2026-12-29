# Sprint-08 生产上线阻断矩阵

> 代码状态：`COMPLETED — WAITING FOR CHATGPT INDEPENDENT ACCEPTANCE`
> 生产准入：`BLOCKED` / `PRODUCTION_NOT_READY`
> 本轮未执行任何生产操作；不得因代码修复或测试通过自动解除阻断。

## 1. 阻断项矩阵

| 编号 | 阻断项 | 状态 | 本轮事实 | 解除条件 | 责任方 | 阻断上线 |
| ---: | --- | --- | --- | --- | --- | --- |
| B-01 | Docker Compose 真实运行态 | `NOT_RUN` | 环境无 Docker；未启动 `hse-db`/`hse-backend`/`hse-outbox-worker`/`hse-frontend` | 在非生产隔离 Docker 环境构建并 `up -d`，验证健康依赖、Nginx `/api` 反代、Worker 独立健康、日志 | 运维/发布负责人 | 是 |
| B-02 | Worker 真实容器运行与故障恢复 | `NOT_RUN` | 单测通过；`healthcheck.disable: true` 与独立入口静态核验通过；无真实容器运行/停止/异常退出恢复记录 | 隔离 Docker 下启动 Worker，验证 API 停止时 Worker 仍正常、Worker 异常退出恢复、不误继承 API 健康检查 | 工程/运维 | 是 |
| B-03 | 真实浏览器 PC-Express 联调 | `NOT_RUN` | 静态核验 Nginx 代理已修正为 `hse-backend:3000`；Vite 开发代理默认 5800 vs API 默认 5666 不一致（开发项）；无浏览器实跑 | 隔离环境启动 API + 前端，真实登录并调用核心接口，核对网络请求与响应 | 前端/后端 | 是 |
| B-04 | 小程序现有项目接入真实联调 | `NOT_RUN` | 仓库候选小程序静态路径 `/api/mobile/v1/*`；D 盘 `D:\WeChatProjects\miniprogram-1` 仍为旧 `/api/mobile/*`，未覆盖 | 明确上线使用哪一版本；升级 D 盘项目（如需要）并在微信开发者工具/真机联调鉴权、上传、业务流程 | 小程序/后端 | 是 |
| B-05 | 完整隔离 PostgreSQL 业务基线 E2E | `NOT_RUN` | 仅 010 迁移 13/13 与 Jest 单测/契约；无预置隔离业务 schema/测试账号，无完整核心流程 E2E | 准备隔离 PG 业务 schema 与测试账号，跑通隐患→整改→复查→关闭、事故、应急、培训、三违、人员权限链路 | 测试/后端 | 是 |
| B-06 | H5 旧链路与双底座边界 | `BLOCKED`（外部依赖） | `grid-mobile-cloudflare/frontend` 仍调用旧 `/api/mobile/*`；`worker` 仍飞书多维表格后端并存在飞书直写保护逻辑，不符合“PG 唯一权威/禁止飞书直写/统一 Express” | 由双底座/独立任务确定 H5 迁移方案与排期并实施验收；本轮不重复建设 | 双底座负责人/项目负责人 | 是（如 H5 纳入首批上线） |
| B-07 | 生产数据库/角色/权限与 BASE DDL | `EXTERNAL_APPROVAL_REQUIRED` | 未连接生产数据库；未核实生产 PG 版本、实例、角色最小权限；`public.users(id)` / `public.employee(id)` 权威 DDL 未取得签字 | DBA 只读核查并签字，确认 BASE DDL、PK/唯一约束/类型/空值/一致性 | DBA | 是 |
| B-08 | 生产备份与 RPO/RTO | `EXTERNAL_APPROVAL_REQUIRED` | 历史本地隔离恢复演练不等同生产；本轮未修改/验证生产备份策略 | 明确备份位置/权限/保留/加密/异地副本、恢复责任人、RPO/RTO 签字并做恢复验证 | DBA/运维 | 是 |
| B-09 | 配置与秘密注入（生产） | `EXTERNAL_APPROVAL_REQUIRED` | 代码级 env guard 通过；未验证生产密钥注入与权限隔离 | 按 `deploy/.env.production.example` 与生产编排注入真实强密钥（只在受控环境），核验文件权限与日志脱敏 | 运维/安全 | 是 |
| B-10 | 测试账号实际轮换 | `EXTERNAL_APPROVAL_REQUIRED` | 仅沿用历史盘点/方案；本轮未轮换、未创建/修改任何测试账号 | 测试管理员在隔离/测试环境实际轮换并留存验证与回退记录 | 测试管理员 | 是 |
| B-11 | 历史文档敏感信息 finding | `BLOCKED` | 沿用 R35-FIX07 结论：`docs/191副/_index.md:29` 历史 finding 保持 OPEN；本轮未修改历史文档风险原文、未输出明文、未降低扫描器灵敏度 | 文档所有者分类处置授权、脱敏变更记录、同灵敏度复扫与统一入口复跑 | 文档所有者 | 是 |
| B-12 | 原 FIX05 Git 对象链连续性 | `BLOCKED`（历史限制） | 既有 R35-FIX07 报告：原私有裸库缺失，候选对象库不含原 FIX05 commit/tree/parent，保持快照基线 `bfdfa6c3c525742c522a5d0abee3c291fef24da8`；本轮未恢复、未伪造。Sprint-08 候选基于 `69d1bfc...` 完整父链，不等同原 FIX05 | 找到原对象库备份/归档，或项目负责人独立决定接受快照基线及补丁重放 | 工程/资产保管人/项目负责人 | 是（独立审查证据完整性） |
| B-13 | DBA、业务负责人确认与用户逐阶段授权 | `EXTERNAL_APPROVAL_REQUIRED` | 无签字、无生产授权；仅候选代码与隔离测试 | DBA/业务负责人签字；用户对部署、迁移、切流、回滚各阶段书面授权并指定窗口/停止条件 | DBA/业务负责人/用户 | 是 |
| B-14 | 生产部署/迁移/切流/生产回滚 | `NOT_RUN` | 严格保护边界，未执行任何生产连接、SQL/DDL/迁移、部署、重启、切流或生产回滚 | 前置门禁关闭后按发布清单执行并留存健康/业务验证 | 运维/用户 | 是 |
| B-15 | ChatGPT 独立验收 | `NOT_RUN` | 已提交公开脱敏交付包等待独立审查；公开上传不等于验收通过 | 独立验收结论 | ChatGPT（独立验收方） | 是 |

## 2. 已关闭/代码级通过项

| 项 | 结果 | 说明 |
| --- | --- | --- |
| 010 迁移同名索引误跳过 | PASS（隔离 PG） | 基线全定义结构化校验 + 本轮 13/13 实测；不改 SQL |
| 生产配置弱默认/空/占位符/过短值 | PASS（单测） | env guard 强化；42 tests 定向通过 |
| 回滚 chmod/stat 失败关闭、清理、脱敏、不执行 compose down | PASS（Linux 隔离） | 45/45 + 43/43 真实运行；真实 Docker 运行态仍为 B-01/B-02 |
| Nginx 上游服务名错误 | PASS（代码静态回归） | `backend:3000` → `hse-backend:3000`；运行态见 B-01 |
| 合法角色 `hse_manager` | PASS（单测） | 未引入 `safety_manager`；历史命名清理列入上线后清单 |

## 3. 阻断结论

当前**不存在可宣称“生产已就绪”的条件**：代码级候选可独立验收，但生产运行态（Docker/浏览器/小程序/完整业务 E2E）与外部审批（DBA、备份、轮换、授权）均未闭环，且 H5 旧链路、历史文档 finding、FIX05 历史对象链仍为明确阻断/外部事项。生产准入保持 `BLOCKED`。