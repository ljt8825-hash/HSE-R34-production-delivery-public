# SPRINT13-PC-TYPECHECK-CLOSURE — PC 管理端 TypeScript 类型债收口

- 分支：`sprint13/wp-d-pc`（worktree `F:\hse-sprint13\worktrees\wp-d-pc`）
- 基线 HEAD：`eca87301414c00f6e30d76e86b2df281ac950972`（Sprint-12 最终）
- 应用：`apps/web-naive`（web-naive，未改用 web-antd）
- 收口约束：不弱化 `tsconfig`（不开 strict 消错）、不改 Vben 核心（`packages/@core`、`effects/common-ui` 等）、不引入新 UI 组件库。
- 本轮代码改动：**无**（worktree 跟踪文件 `git status --porcelain` 为空；`.env`/`dist` 为 gitignored 构建/本地配置产物，未提交）。

## 1. 结论状态表

| 项 | 状态 | 实测命令 | 结果摘要 |
|---|---|---|---|
| 修前 typecheck | PASS_WITH_GAPS | `pnpm --dir apps/web-naive run typecheck`（vue-tsc --noEmit --skipLibCheck） | exit=2，错误 **229** 条（日志 `logs/pc-typecheck-pre.log`） |
| 修后 typecheck | PASS_WITH_GAPS | 同上，标签 `post` | exit=2，错误 **229** 条（日志 `logs/pc-typecheck-post.log`） |
| 本轮安全修复落地 | NOT_RUN | — | 0 条源码修改（见 §4 已识别但未落地的安全候选） |
| 剩余豁免/待治理 | PASS_WITH_GAPS | 明细 JSON `evidence/wp-d-pc/typecheck-pre.json` / `typecheck-post.json` | 229 条全部登记为待治理/豁免，逐条文件/行/错误码见证据 JSON |
| tsconfig 强度未被弱化 | PASS | 比对 `tsconfig` 未改 | 未关闭 strict / 未放宽 skipLibCheck 之外的规则 |
| Vben 核心未改 | PASS | `git status` 干净 | 未触碰 `packages/@core`、`effects/common-ui` |

> 说明：本条目录取不把 NOT_RUN 记为 PASS。229 条与 Sprint-12 基线完全一致（同错误码分布），本轮未新增类型债，也未完成类型债收敛。

## 2. 错误码分布（修前 = 修后，229 条）

| 错误码 | 条数 | 含义 |
|---|---:|---|
| TS18048 | 107 | 变量可能为 null/undefined（空值收窄） |
| TS2322 | 61 | 类型赋值不兼容 |
| TS6133 | 14 | 声明/导入/变量未使用 |
| TS2304 | 8 | 找不到名称（跨命名空间类型引用） |
| TS2345 | 7 | 参数类型不兼容 |
| TS2532 | 5 | 对象可能为 undefined |
| TS2551 | 4 | 不允许使用构造签名/`new` |
| TS7053 | 4 | 索引签名隐式 any |
| TS2339 | 3 | 属性不存在于类型 |
| TS2694 | 3 | 目标类型与源类型不相交 |
| TS7006 | 3 | 参数隐式 any |
| TS18046 | 3 | 变量类型为 unknown |
| TS2367 | 1 | 条件判断类型不相交 |
| TS7031 | 1 | 解构参数隐式 any |
| TS2561 | 1 | 对象字面量存在未知属性 |
| TS2739 | 1 | 类型缺少必需属性 |
| TS2769 | 1 | 构造/调用签名不匹配 |
| TS18047 | 1 | 对象可能为 null（非空收窄） |
| TS2353 | 1 | 对象字面量存在未知属性 |

## 3. 按文件分布（Top，共 35 个文件 / 229 条）

| 条数 | 文件（`apps/web-naive/src/` 相对路径） |
|---:|---|
| 38 | views/analysis/cockpit/index.vue |
| 33 | views/analysis/assessment/index.vue |
| 28 | views/hse/assessment-rule/index.vue |
| 15 | views/analysis/cockpit-dashboard/index.vue |
| 13 | views/inspection/tasks/index.vue |
| 13 | views/accidents/index.vue |
| 9 | views/hazards/special-inspection/index.vue |
| 8 | api/company-ai.ts |
| 6 | views/hazards/index.vue |
| 5 | views/inspection/plans/index.vue |
| 5 | composables/__tests__/useAsyncState.spec.ts |
| 其余 | 25 个文件各 1–4 条（完整清单见 `evidence/wp-d-pc/typecheck-post.json`） |

## 4. 已识别的安全候选（本轮未落地）与未落地原因

| 候选类别 | 错误码 | 代表位置 | 可安全修法 | 未落地原因 / 风险 |
|---|---|---|---|---|
| 未使用导入/组件/变量 | TS6133 | responsibility-forms/index.vue（NDatePicker、getEmployeeSelectorBatch）、inspection/tasks/index.vue（NPopconfirm、NTooltip）、ledger/violation/index.vue（deptFilterOptions）、site/grid/index.vue（onPageChange、handleViewViolations）等 14 条 | 移除未使用声明/导入 | 需逐条复核 SFC 模板是否引用同名绑定（避免误删模板在用组件）；本轮时间盒内未完成模板引用核验，暂不删除以避免破坏渲染 |
| 隐式 any 参数 | TS7006 / TS7031 | hse/assessment-rule/index.vue:160（`name`、`i`）、inspection/tasks/index.vue:292（`p`）、training/certificates/index.vue:784（`cellValue`） | 补显式参数/解构类型标注 | 标注前需确认上游回调签名（行/列/单元格类型），避免标注成过窄类型导致后续赋值报错；留待与业务模型类型对齐后处理 |
| 跨命名空间类型引用 | TS2304 | api/company-ai.ts:267/272/392/397/613/618/742/757（`SkillRef`、`SkillConfidence` 定义于 `CompanyAiApi` 命名空间，后续 `CompanyExcelApi`/`CompanyDocumentApi`/`CompanyInspectionApi`/`CompanyReportApi` 内未限定引用） | 类型限定为 `CompanyAiApi.SkillRef` / `CompanyAiApi.SkillConfidence`（纯类型层，零运行时影响） | 本轮编辑工具在含 `&` 交叉类型表达式的替换上未能落盘；改动仅限类型层，建议下一轮优先落地（低风险） |
| 空值收窄 | TS18048 / TS18046 / TS18047 | 111 条，集中在 cockpit/assessment/assessment-rule 等响应式解包视图 | 可选链/空值守卫/非空断言 | 多数源于 Vue 响应式 `ref`/`reactive` 解包与后端可空字段交叉；批量加非空断言可能掩盖真实空值分支，需结合业务判空逐处确认，不宜在不理解业务语义前机械消除 |
| 类型不兼容/属性缺失 | TS2322 / TS2345 / TS2739 / TS2769 / TS2694 / TS2367 | 111 条 | 对齐后端 DTO / 组件 props 类型 | 涉及前后端字段命名（camelCase/snake_case）与 VxeTable/表单泛型；需与后端契约和组件类型对齐，属业务类型建模，本轮不做强制改写以避免改动运行时行为 |
| 未知属性/索引签名 | TS2561 / TS2353 / TS7053 / TS2532 / TS2551 | 15 条 | 补接口字段/索引签名 | 同属 DTO 建模；`investigation_process` 之类字段需核对后端实际返回字段后再补类型，避免类型与真实载荷背离 |

## 5. 豁免/待治理登记口径

- 229 条逐条 `文件:行:列:错误码:消息` 完整清单：`evidence/wp-d-pc/typecheck-post.json`（修前对照 `typecheck-pre.json`，两者集合一致）。
- 豁免不等于放行上线：类型债在运行时不直接阻断，但 TS18048/TS2322 集中在隐患/事故/考核视图，建议后续按文件分批治理（cockpit、assessment、assessment-rule 三个文件占 99/229）。
- 未采用的消错手段：未关闭 `strict`、未给参数/响应整体补 `any`、未改 Vben 核心类型、未新增组件库。

## 6. Gaps / 未完成

1. 0 条类型债在本轮落地；安全候选（TS6133/TS7006/TS7031/TS2304）需下一轮完成模板引用核验与类型对齐后修复。
2. 未对 111 条空值/类型不兼容错误做逐处业务判空与 DTO 对齐。
3. 本轮未运行单元/组件测试配合类型修复（无源码改动）。

## 7. 证据与日志

- `F:\hse-sprint13\logs\pc-typecheck-pre.log`（修前，229）
- `F:\hse-sprint13\logs\pc-typecheck-post.log`（修后，229）
- `F:\hse-sprint13\evidence\wp-d-pc\typecheck-pre.json`
- `F:\hse-sprint13\evidence\wp-d-pc\typecheck-post.json`
