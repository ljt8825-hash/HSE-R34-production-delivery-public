# Sprint-11 发布就绪判定（SPRINT11-RELEASE-READINESS）

- 生成时间：2026-12-29（Asia/Shanghai）
- 候选版本：分支 `integration/hse-sprint11-production-candidate`，HEAD `14f7a4c6fc54cc1d67bf9cc3b1259b250f5fb919`，Tree `aff69807edd39e8b39105a4085055752ff08d93f`
- **执行终态：`COMPLETED — WAITING FOR CHATGPT INDEPENDENT ACCEPTANCE`**
- **生产发布判定：`NOT READY_FOR_PRODUCTION_RELEASE_APPROVAL`（No-Go）**
- 判定口径：只有全部 P0 阻断关闭、且不存在未解释的 `EXTERNAL_BLOCKED / NOT_RUN` 关键门禁时，才可改判 `READY_FOR_PRODUCTION_RELEASE_APPROVAL`。

## 1. 判定摘要

| 判定对象 | 结论 | 说明 |
|---|---|---|
| 交付完整度（可否提交独立验收） | **具备**（`COMPLETED — WAITING FOR CHATGPT INDEPENDENT ACCEPTANCE`） | 11 份 SPRINT11-* 文档、候选分支（远端可读）、补丁、ZIP、SHA256SUMS、逐文件回读记录齐备 |
| 代码/候选版本质量门禁 | **PASS**（隔离/单测口径） | 全量 Jest 165 suites / 2766 tests PASS；事故闭环 PASS；PC 构建与浏览器读回显 PASS；备份恢复 PASS |
| 正式发布审批条件 | **不满足（No-Go）** | 双底座权威兼容 `EXTERNAL_BLOCKED`（P0）；事故迁移待审批（P0）；三违自动扣分 `NOT_RUN`（P0）；迁移账本漂移（P0）；小程序真机/H5/Compose `NOT_RUN`（P1） |

**一句话**：可以把本候选版本提交 ChatGPT 独立验收；**但不能据此宣布可正式发布上线**。

## 2. 发布门禁逐项（Gate Matrix）

| 门禁 | 判据 | 状态 | 证据 |
|---|---|---|---|
| G1 代码可追溯 | 候选分支 HEAD/Tree/Parent 确定且远端可读；未改 main/PR#7；与 Sprint-10 tip 差异可列 | **PASS** | `SPRINT11-GIT-TRACEABILITY.md`；`evidence/git-traceability/` |
| G2 全量单元测试 | 165 suites / 2766 tests 全通过，exit 0 | **PASS** | `logs/jest-full-sprint11-final.log` |
| G3 事故闭环（隔离） | 缺表解除；登记→附件→整改→复查→结案→版本/审计；重启一致；权限负向 | **PASS** | `SPRINT11-ACCIDENT-E2E.md`；`evidence/wp-a-accident-violation/` |
| G3b 三违闭环（隔离） | 状态机闭环+审计+权限 PASS；自动扣分落库 | **PASS_WITH_GAPS（扣分 NOT_RUN）** | `SPRINT11-VIOLATION-E2E.md` §七 |
| G4 双底座权威兼容 | 存在权威 Schema/DDL/账本/契约并可比对 | **EXTERNAL_BLOCKED** | `SPRINT11-DB-AUTHORITY-COMPATIBILITY.md` |
| G5 PC 工程与真实联调 | 正式工程=web-naive；安装/构建/dev/浏览器登录+回显+刷新+退出+守卫；typecheck；menus | **PASS_WITH_GAPS** | `SPRINT11-PC-INTEGRATION.md` §1、§10 |
| G6 跨组织隔离 | 跨组织读写 403 且库内未改；stats 收敛；移动待办员工绑定 | **PASS_WITH_GAPS** | `SPRINT11-DATA-ISOLATION.md` |
| G7 小程序 / H5 | 静态映射完成；真机/工具联调；H5 运行时 | **PASS_WITH_GAPS（静态）/ NOT_RUN（运行）** | `SPRINT11-MINIPROGRAM-READINESS.md` |
| G8 备份与恢复 | pg_dump → restore 新库逐表行数+行级 md5 identical | **PASS** | `SPRINT11-BACKUP-RESTORE-ROLLBACK.md` §DB |
| G9 迁移/应用回滚 | 迁移 up 幂等、down fail-closed；原生 Node 两版本发布/回滚预演；Compose 编排 | **PASS_WITH_GAPS（Compose NOT_RUN）** | `SPRINT11-BACKUP-RESTORE-ROLLBACK.md` §迁移回滚、§应用回滚 |
| G10 秘密/配置/日志/COS | 强制 JWT/Refresh/DB_PASSWORD、弱默认拒绝、不输出秘密；配置隔离；日志 requestId；COS fail-closed | **PASS_WITH_GAPS** | `SPRINT11-BACKUP-RESTORE-ROLLBACK.md` |
| G11 交付包完整性 | 11 文档+补丁+证据+SHA256SUMS；公开仓库 `Sprint-11/` 逐文件回读 | **PASS**（见 §8） | `SHA256SUMS`、`remote-verify.json` |

## 3. 正式发布前必须满足的条件（准出清单）

按依赖顺序：

1. **权威 Schema/契约到位（B-01）** → 隔离库重跑兼容比对并归档差异结论。
2. **迁移账本可在空库/基线库复现（B-04）**，并补齐隔离/在役库缺列缺表（menus.is_deleted、employment_relation、hse_assessment_*）。
3. **事故候选迁移走生产审批**并在预发/生产备份后执行（B-02），冒烟 `GET /api/accidents` 200 与附件/版本/审计落库。
4. **三违自动扣分复测通过（B-03）**，产出扣分行与事件日志。
5. **小程序**：完成身份/附件/公共层/端点迁移/去硬编码域名，真机跑通主要业务页（B-05）；H5 运行时核对（B-06）。
6. **Docker Compose 预发部署/回滚演练**（B-07）；真实基线库迁移 clean down→up 演练（B-08）。
7. **跨组织 assign/review 补测 + grid-records 接口修复（B-09）**；PC typecheck、menus、浏览器写操作补测（B-10）。
8. 生产可观测性与 COS 受控核验（B-12）；外部审批（生产 DDL、发布窗口）签批。
9. 上述完成后再产出 `READY_FOR_PRODUCTION_RELEASE_APPROVAL` 判定（本文件当前为 No-Go，不得提前改判）。

## 4. 分阶段发布建议（在阻断关闭后）

- **阶段 1（推荐首批）**：统一后端（Express + PostgreSQL）+ PC 管理端（web-naive 静态产物）。前置：B-01/B-02/B-04 关闭；灰度切读；保留旧入口只读对照与一键回滚（见 G8/G9 实测：恢复新库校验、原生 Node 回退）。
- **阶段 2**：小程序（完成 B-05 后在微信开发者工具与真机联调通过再放量）；H5 同步核对。
- **不变红线**：PG 为唯一正式业务数据底座；Outbox 与业务同事务；飞书只读副本；禁止小程序直连 PG/直写飞书；旧接口并行写入禁止。

## 5. 回滚与应急摘要（实测依据）

| 场景 | 机制 | 证据 |
|---|---|---|
| 数据库误操作/迁移失败 | 生产前 `pg_dump -Fc` 备份；恢复到新库后逐表行数 + 行级 md5 比对 identical；失败回退备份 | `SPRINT11-BACKUP-RESTORE-ROLLBACK.md` §DB（隔离实测 1,053,812 字节 / 166 表 / 553 行） |
| 迁移脚本失败 | migration down 触发 fail-closed 补偿模式（保留账本/数据，不 DROP）；负向守卫拒绝非测试库与 5432 端口 | 同上 §迁移回滚 |
| 应用版本异常 | 原生 Node 两版本预演：新版本启动失败不监听 → 自动/手动回退旧版本，库指纹不变 | 同上 §应用回滚（15814 实测） |
| 依赖/数据库不可达 | 连接失败 fail-closed（不存在库、拒连端口均不提供服务） | 同上 §故障恢复 |
| 秘密注入缺失/弱值 | 强制 JWT/Refresh/DB_PASSWORD；占位符/弱默认/<12 字符拒绝启动；不打印秘密值 | 同上 §秘密注入 |

## 6. 独立验收阅读顺序（给 ChatGPT）

1. 本文 `SPRINT11-RELEASE-READINESS.md` → `SPRINT11-PRODUCTION-BLOCKERS.md` → `SPRINT11-EXECUTIVE-SUMMARY.md`
2. `SPRINT11-GIT-TRACEABILITY.md`（坐标、补丁↔Tree 对应、Git Data API 重建说明）
3. `SPRINT11-ACCIDENT-E2E.md`、`SPRINT11-VIOLATION-E2E.md`
4. `SPRINT11-DB-AUTHORITY-COMPATIBILITY.md`
5. `SPRINT11-PC-INTEGRATION.md`（§10 补测）
6. `SPRINT11-DATA-ISOLATION.md`、`SPRINT11-MINIPROGRAM-READINESS.md`
7. `SPRINT11-BACKUP-RESTORE-ROLLBACK.md`
8. `SHA256SUMS`、`patches/sprint11-code.patch`、`evidence/`、`scripts/logs/`

关键可复核锚点：
- 远端分支 `ljt8825-hash/HSE` → `integration/hse-sprint11-production-candidate` = `14f7a4c6fc54cc1d67bf9cc3b1259b250f5fb919`
- 补丁：`git apply patches/sprint11-code.patch` 应用到 `32f581b8ad9e33f25ba941eea20cefd477b3868c` 后 `git write-tree` 应等于 `aff69807edd39e8b39105a4085055752ff08d93f`
- 全量 Jest：165 suites / 2766 tests PASS

## 7. 声明

- 本 Sprint 未连接生产数据库/腾讯云，未部署、未切流、未改生产配置；未修改 `main`、PR #7；未覆盖 Sprint-08/09/10 历史证据。
- 所有 PASS 均来自隔离库/隔离 Express/本地构建/真实浏览器（本地 dev 后端）实测；`EXTERNAL_BLOCKED`、`NOT_RUN` 不计 PASS。
- 上传公开仓库成功、自测通过均**不等于** ChatGPT 独立验收通过，更不等于生产 READY。
## 8. 交付包与公开仓库上传回读（最终）

| 项目 | 值 |
|---|---|
| 公开仓库 | `ljt8825-hash/HSE-R34-production-delivery-public`（只追加一条提交，未改写既有历史） |
| 远端目录 | `Sprint-11/HSE-SPRINT11-PRODUCTION-CANDIDATE/**`、`Sprint-11/HSE-SPRINT11-PRODUCTION-CANDIDATE.zip`、`Sprint-11/HSE-SPRINT11-PRODUCTION-CANDIDATE.zip.sha256` |
| 上传方式 | GitHub Git Data API（`base_tree` = 仓库 main 当前 tree；逐个创建 blob → 创建 tree → 创建 commit（parent=原 main）→ `PATCH refs/heads/main` `force=false`），因本机直连 github.com 443 的 git push 被网络阻断 |
| 远端文件总数 | **244**（发布目录 242 个文件，含 `SHA256SUMS`；另加 ZIP 与 `.zip.sha256`） |
| 上传结果 | 见 `F:\hse-sprint11\upload-result.json`（`new_commit`、`new_tree`、`base_commit`、`manifest` 244 项） |
| 逐文件回读 | 244/244 **match**（`F:\hse-sprint11\remote-verify.json`：`total=244, mismatch=0, all_match=true`）。其中 241 个文本/二进制证据文件与 `.zip.sha256` 经 contents API base64 解码后与本地逐字节比对大小与 SHA256；ZIP（约 2.45 MB，超过 contents API 1MB base64 返回上限）经 contents API 原始媒体类型（`Accept: application/vnd.github.raw`）回读完整字节并比对大小与 SHA256 一致（`upload-tmp/remote-zip-readback.zip`，`magic=PK`） |
| 脱敏 | 公开副本中 14 个文件已脱敏（13 个合成 JWT 响应文件 + `launch-express.ps1` 的合成测试密钥赋值）；7 个 `.pid` 与 1 个隔离库 `.dump` 未纳入公开包，均在 `REDACTION-NOTES.md` 列明原文件 SHA256 与原因 |
| 秘密扫描 | 对发布目录全量文本扫描 9 类模式：`hit_count=0`（`F:\hse-sprint11\release\secret-scan-result.txt`） |
| 包校验 | `SHA256SUMS` 241 行逐文件校验 `bad=0`；ZIP 的 SHA256 写在 `HSE-SPRINT11-PRODUCTION-CANDIDATE.zip.sha256`（格式 `<sha256>  <filename>`） |
| 边界 | 未触碰 `ljt8825-hash/HSE` 的 `main` 与 PR #7；未覆盖 Sprint-08/09/10 公开证据；上传成功 ≠ ChatGPT 独立验收通过 ≠ 生产 READY |

> 备注：本文件中的“公开仓库上传提交 SHA”未写死（避免文档内嵌自身 ZIP 的哈希循环依赖），以 `F:\hse-sprint11\upload-result.json` 的 `new_commit` / `F:\hse-sprint11\remote-verify.json` 的 `commit` 字段为准；两者在上传后由脚本自动写入并与远端 `gh api repos/ljt8825-hash/HSE-R34-production-delivery-public/git/ref/heads/main` 一致。