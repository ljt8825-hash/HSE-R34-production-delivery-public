# 证据包索引与 Git 坐标说明（HSE-RELEASE-GATE-01）

## 1. 固定基线与本轮坐标

| 项目 | 值 |
| --- | --- |
| 仓库 | `ljt8825-hash/HSE` |
| 分支 | `integration/hse-production-acceleration-01` |
| 固定候选代码提交 | `84ebfeef978f4463885437c6ce66de6ab7103a31` |
| 固定候选 Tree | `b5c63053b449cbb63a306e8b552d52b61fd4d2fc` |
| 固定候选父提交 | `4b4bdbbd32a990c8dff01725fe0a3e0e0019f409` |
| Task04 证据仓库提交 | `6b333c2031b82264870c35545fbf9739466c6777` |
| 本轮业务代码差异 | **无**（0 个业务代码文件变更；`84ebfee..HEAD` 仅新增 `docs/release-gate/` 报告） |
| 本轮报告文档提交 SHA / Tree / Parent | 见证据包 `git/GIT_COORDINATES.txt`（提交后生成） |
| 本轮验证方式 | 只读审查 + 复用 Task04 已通过测试证据 + 本轮只读基线/语法检查；未重跑已通过测试、未连接生产、未部署 |

## 2. 证据包目录结构（上传到 `ljt8825-hash/HSE-R34-production-delivery-public/Production-Acceleration-01/RELEASE-GATE-01/`）

```
Production-Acceleration-01/RELEASE-GATE-01/
├── HSE-RELEASE-GATE-01.zip                 # 原始 ZIP（与解压文件同目录结构）
├── SHA256SUMS                              # 除自身外全部文件的相对路径+SHA256
├── README.md                               # 证据包说明
├── docs/release-gate/
│   ├── RELEASE-GATE-01-TECHNICAL-REVIEW.md
│   ├── PG-VERSION-COMPATIBILITY-REPORT.md
│   ├── FEISHU-REAL-API-VERIFICATION-PLAN.md
│   ├── NATIVE-NODE-VS-DOCKER-DEPLOYMENT-REPORT.md
│   ├── LEGACY-25-TEST-DISPOSITION.md
│   ├── PRODUCTION-RELEASE-GATE-CHECKLIST.md
│   └── EVIDENCE-INDEX.md
├── git/
│   ├── GIT_COORDINATES.txt                 # 分支、候选提交、报告提交、Tree、Parent、状态、protected 边界
│   ├── GIT_LOG.txt                         # 相关提交历史
│   └── GIT_DIFF_STAT.txt                   # 84ebfee..HEAD 文档差异统计
├── patches/
│   └── RELEASE-GATE-01.patch               # 84ebfee..HEAD 文档 diff（证明无业务代码改动）
├── logs/
│   └── gate-readonly-checks.log            # 本轮只读命令输出（Git 坐标、Node/psql、6 个脚本 node --check、边界存在性）
└── evidence/
    ├── ENVIRONMENT-AND-SCOPE.json          # 环境、时间、命令、只读声明、未执行项
    └── TASK04-REUSE-MANIFEST.json          # 复用 Task04 证据清单与坐标（未重跑声明）
```

## 3. 各报告与任务对应关系

| 任务 | 交付报告 | 核心结论 |
| --- | --- | --- |
| 当前候选技术审查 + 最终回执 | `RELEASE-GATE-01-TECHNICAL-REVIEW.md` | 技术 `PASS_WITH_GAPS`；生产 `PRODUCTION_NOT_READY`；不具备发布审批条件；最终 `COMPLETED — WAITING FOR CHATGPT INDEPENDENT ACCEPTANCE` |
| 任务 A：PostgreSQL 生产版本兼容性 | `PG-VERSION-COMPATIBILITY-REPORT.md` | 候选最低 PG16+（`pg_input_is_valid`）；生产精确版本 `NOT_CONFIRMED`，历史证据倾向 17.10；缺只读查询；若 <16 给出 PL/pgSQL 最小兼容方案（未应用、未在 PG15 验证） |
| 任务 B：真实飞书 API 验证方案 | `FEISHU-REAL-API-VERIFICATION-PLAN.md` | 真实 API `NOT_RUN` / `EXTERNAL_BLOCKED`；给出权限/接口/字段映射/同步链/限流/重试/幂等/对账/独立测试表/合成数据/凭据注入/验证矩阵；不伪造 PASS |
| 任务 C：部署方式与回滚路径 | `NATIVE-NODE-VS-DOCKER-DEPLOYMENT-REPORT.md` | 推荐原生 Node24 + systemd 独立 API/Worker + 现有 Nginx；Docker Compose 现有本地 `hse-db` 配置与腾讯云 PG 单权威冲突，禁止按现状使用；给出 unit/备份/迁移/回滚设计，未部署生产 |
| 任务 D：25 项旧测试债务最终处置 | `LEGACY-25-TEST-DISPOSITION.md` | 2 项真实缺陷已修复关闭；6 项新接口替代；2 项非首发；15 项仅历史债务；首发核心风险未关闭 0 项；不机械改绿 |
| 任务 E：P0/P1/P2 发布门禁清单 | `PRODUCTION-RELEASE-GATE-CHECKLIST.md` | P0 4 项、P1 7 项、P2 7 项；逐项状态/证据/阻断/最小方案/本机可完成性/授权需求；不具备 `RELEASE_APPROVAL_ELIGIBLE` |

## 4. 复用 Task04 原始证据坐标（不重复上传，指向既有公开证据）

- Task04 证据仓库提交：`6b333c2031b82264870c35545fbf9739466c6777`，Tree `3cbd7565929fc5179313a41689e9ef066d05fafc`；远端前缀 `Production-Acceleration-01/LOCAL-TEST-ENVIRONMENT-04/`。
- Task04 ZIP SHA256：`0e9a3b489e3e1c74c679324c43f0e284d81f991fbf4c77f2b42e47325794db2c`；SHA256SUMS 文件 SHA256：`5da67b555576f4c5f998759ef94de9159d34fd411bdb4b2e2edb05027eac1054`。
- 复用要点：Worker 当前候选 8/8 PASS（`candidateHead=84ebfee...`，模板 `test_r4_worker_template_01`/运行库 `test_r4_worker_runtime_01`）；历史审计 JSONB 修复后完整链与 006 独立路径各 15 项断言 PASS、12/12 行保留、重复幂等；空白初始化 70 steps/199 tables/13 views/20 migrations；迁移重复指纹一致；历史升级 PASS；首发 E2E 10/10；R03 98/98；前端生产构建 PASS。
- 本轮 **未重跑** 上述已通过测试；原因：任务要求“不重复已通过测试”，Release Gate 聚焦门禁审查；Task04 原始日志/JSON 已在该前缀可供 ChatGPT 对照。本轮新增只读检查输出见 `logs/gate-readonly-checks.log`。

## 5. 上传与回读核验

- 交付脚本：`F:\hse-local-test\scripts\package-release-gate-01.ps1`、`upload-release-gate-01.cjs`、`verify-remote-release-gate-01.cjs`。
- 上传方式：ZIP 解压后按原目录结构上传 + 同时上传原始 `HSE-RELEASE-GATE-01.zip` 与 `SHA256SUMS`；上传后逐文件回读，比较本地原件与远端文件字节大小及 SHA256；核对目标前缀之外无任何新增/修改。
- 上传 commit、Tree SHA、ZIP SHA256、回读一致数/不一致数及前缀外变更数：见本地交付回执 `F:\hse-local-test\deliverables\RELEASE-GATE-01-REMOTE-READBACK-VERIFICATION.md` 与 `remote-verify-release-gate-01.json`。
- **上传成功 ≠ ChatGPT 独立验收通过；仍须等待独立验收。**
