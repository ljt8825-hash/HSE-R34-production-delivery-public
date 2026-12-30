# SPRINT13FIX01-PERMISSIONS-RBAC-MATRIX — 角色 × 资源 × 动作 双核验矩阵

- 基线：`53933c1ccf3c1b41d53412fdce5140ee7f6cd225`；本轮提交 `d6c30cb41ae460964a95524e6b3257170c050b33`。
- 环境：隔离 PG `test_hse_fix01_perm @ 127.0.0.1:55432`；Express `http://127.0.0.1:15842`。
- 状态词：**PASS**（HTTP + DB 双验证通过）/ **PASS_WITH_GAPS**（角色门禁通过，行级口径待业务裁定）/ **NOT_RUN**（未实测或待裁定）/ **FAIL**。
- "DB 核验"：✔ 只读前后指纹一致 / ✔ 授权落库正确 / ✘ 越权拒绝且 DB 不变 / — 未做写路径断言。

## 1. 角色与夹具映射

| 账号 | 角色 | 员工 ID | 组织 | 微信绑定 | 备注 |
|---|---|---:|---|---|---|
| wpd01_admin | admin | 13 | 特权 | active | 全量监督 |
| wpd01_manager | hse_manager | 14 | 特权 | active | 全量监督 |
| wpd01_inspector | grid_inspector | 15 | 乡镇A（无网格负责人记录） | active | 网格巡查 |
| wpd01_orgA_admin | township_manager | 16 | 乡镇A | active | 乡镇负责人 |
| wpd01_orgA_emp | production | 17 | 乡镇A | active | 一线员工 |
| wpd01_orgB_admin | township_manager | 18 | 乡镇B | active | 乡镇负责人 |
| wpd01_orgB_emp | production | 19 | 乡镇B | active | 一线员工 |
| wpd01_nobind | production | NULL | — | — | 未绑定员工档案 |
| wpd01_noorg | production | 20 | 无 active 指派 | active | 无组织 |
| wpd01_resigned | production | 21 | 指派已终止 | active | 离职 |
| wpd01_disabled | production | 22 | 乡镇A | — | `is_active=false` |

## 2. 读端点矩阵（PC）

| 资源 / 端点 | admin | hse_manager | inspector | 乡镇A负责人 | 乡镇A员工 | 乡镇B负责人 | 乡镇B员工 | 未绑定 | 无组织 | 离职 |
|---|---|---|---|---|---|---|---|---|---|---|
| 隐患列表 `GET /api/hazards` | 200 ✔ | 200 ✔ | 403 ✔ | 200 ✔ | 200（空，本组织无）✔ | 200 ✔ | 200（空）✔ | 403 ✔ | 403 ✔ | 403 ✔ |
| 员工花名册 `GET /api/hse/employee/employees` | 200 ✔ | 200 ✔ | 200* | 200* | 200* | 200* | 200* | 403 ✔ | 403 ✔ | 403 ✔ |
| 台账列表 `GET /api/site-mgmt/grid-records` | 200 ✔ | 200 ✔ | 200（空，1=0）✔ | 200 ✔ | 200（仅记录 3）✔ | 200 ✔ | 200（仅记录 4）✔ | **403** EMPLOYEE_NOT_BOUND ✔ | **403** EMPLOYEE_NO_ACTIVE_ORG ✔ | **403** EMPLOYEE_NO_ACTIVE_ORG ✔ |
| 台账详情 `GET /api/site-mgmt/grid-records/:id` | 200 ✔ | 200 ✔ | -2 不可见 ✔ | 200 ✔ | 记录3 200 / 记录4 -2 ✔ | 200 ✔ | 记录4 200 / 记录3 -2 ✔ | **403** ✔ | **403** ✔ | **403** ✔ |
| 事故列表 `GET /api/accidents` | 200 ✔ | 200 ✔ | 403 ✔ | 403 ✔ | 403 ✔ | 403 ✔ | 403 ✔ | 403 ✔ | 403 ✔ | 403 ✔ |
| 三违列表 `GET /api/violations` | 200 ✔ | 200 ✔ | 403 ✔ | 403 ✔ | 403 ✔ | 403 ✔ | 403 ✔ | 403 ✔ | 403 ✔ | 403 ✔ |
| 培训台账 `GET /api/training/records` | 200 ✔ | 200 ✔ | 200* | 200* | 200* | 200* | 200* | 403 ✔ | 403 ✔ | 403 ✔ |

\* 该端点列表口径在本轮未做组织行级断言矩阵（见 G-1 / G-6 缺口）；观察为角色门禁通过，DB 只读。

### 台账列表/详情双验证明细（本轮 E2E，证据 `verify-grid-detail-matrix.json`）

| 账号 | 列表可见记录 | 详情 3（乡镇A） | 详情 4（乡镇B） | DB 变化 |
|---|---|---|---|---|
| admin | 3, 4 | 200 / 0 | 200 / 0 | 无 |
| hse_manager | 3, 4 | 200 / 0 | 200 / 0 | 无 |
| 乡镇A负责人 | 3, 4 | 200 / 0 | 200 / 0 | 无 |
| 乡镇B负责人 | 3, 4 | 200 / 0 | 200 / 0 | 无 |
| 乡镇A员工 | 3 | 200 / 0 | -2 不可见 | 无 |
| 乡镇B员工 | 4 | -2 不可见 | 200 / 0 | 无 |
| 未绑定 | — | 403 EMPLOYEE_NOT_BOUND | 403 | 无 |
| 无组织 | — | 403 EMPLOYEE_NO_ACTIVE_ORG | 403 | 无 |
| 离职 | — | 403 EMPLOYEE_NO_ACTIVE_ORG | 403 | 无 |

## 3. 移动端点矩阵（`/api/mobile/v1`，身份链 + 微信 active 绑定）

| 资源 / 端点 | admin | hse_manager | inspector | 乡镇A负责人 | 乡镇A员工 | 乡镇B员工 | 未绑定 | 无组织 | 离职 |
|---|---|---|---|---|---|---|---|---|---|
| 隐患待办 `GET /hazard/todos` | 200 ✔ | 200 ✔ | 200（空）✔ | 200（空）✔ | 200 ✔ | 200 ✔ | 403 ✔ | 401 WECHAT_BINDING_REVOKED ✔ | 200（空）⚠ |
| 巡查记录 `GET /patrol/records` | 200 ✔ | 200 ✔ | 200（空）✔ | 200（空）✔ | 200（记录3）✔ | 200（记录4）✔ | 403 ✔ | 401 ✔ | 200（空）⚠ |
| 已派发 `GET /dispatched` | 200 ✔ | 200 ✔ | 200（空）✔ | 200 ✔ | 200 ✔ | 200 ✔ | 403 ✔ | 401 ✔ | 200（空）⚠ |
| 收件箱 `GET /inbox` | 200 ✔ | 200 ✔ | 200（空）✔ | 200 ✔ | 200 ✔ | 200 ✔ | 403 ✔ | 401 ✔ | 200（空）⚠ |
| 培训检查候选 `POST /training/inspect/candidates` | — | **200** ✔ | — | — | — | — | 403 ✔ | — | — |
| 培训入职候选 `POST /training/onboard/candidates` | — | **200** ✔ | — | — | — | — | 403 ✔ | — | — |

⚠ 离职账号：身份链解析通过（档案未软删、微信 active 绑定），但无 active current 指派；移动待办/收件箱按其个人指派范围返回空。本轮已在 PC 台账侧对离职 403 收口；移动侧离职空列表语义沿用既有身份链（G-1/G-6 观察项，待统一口径）。

## 4. 写端点矩阵（HTTP + DB 双验证）

| 动作 / 端点 | 角色 | HTTP | DB 核验 | 状态 |
|---|---|---|---|---|
| 派发任务 `POST /mobile/v1/assign`（记录 3 → 乡镇A员工 17） | 乡镇A负责人 16 | 200 | ✔ task_id=1，assigner=16、assignee=17、status=pending | PASS |
| 越权完成 `POST /mobile/v1/assign/complete`（记录 3，乡镇B员工 19） | 乡镇B员工 19 | **403** TASK_FORBIDDEN | ✘ 任务状态未变、照片未合并 | PASS |
| 本人完成 `POST /mobile/v1/assign/complete`（记录 3，乡镇A员工 17） | 乡镇A员工 17 | 200 | ✔ task status=done，照片 token 落库 | PASS |
| 上报隐患 `POST /mobile/v1/hazard/submit` | 乡镇A员工 17 | 200 | ✔ DB `status=discovered`（规范态），submitter=17 | PASS（G-4） |
| 三违创建 `POST /api/violations` | admin / hse_manager | 角色门禁通过（E2E 未写库断言） | — | PASS_WITH_GAPS（G-2） |
| 三违检查人归属 | inspector | `inspector_id` 服务端绑定 actor 身份，前端 `inspector_id` 被覆盖 | ✔ 代码核验，无前端指定检查人通道 | PASS_WITH_GAPS |
| 事故创建 / 更新 | admin / hse_manager | 角色门禁 + 结构就绪闸（SCHEMA_NOT_READY 503 fail-closed） | — | PASS_WITH_GAPS（G-6） |
| 员工创建 / 编辑 / 调岗 | — | 本轮未展开 | — | NOT_RUN（G-6） |

## 5. 边界与未决口径

1. **特权宽读**：admin / hse_manager 在事故、三违、隐患、台账上跨组织可见全量，为既有设计口径；本轮未收窄、未扩大（G-2 PASS_WITH_GAPS）。
2. **inspector / township_manager 行级收敛**：未在本轮按组织 WHERE 收敛，待业务裁定（G-1 NOT_RUN）。
3. **跨组织三违当事人**：三违记录的 violator 跨组织归属未做 403 校验（G-2/G-6 剩余）。
4. **写侧存量中文词表**：非隐患域及存量 legacy 中文数据回填未迁移（G-4 剩余）。
5. 本矩阵所有 200 均为隔离合成数据；403/401 越权用例 DB 指纹前后一致，无越权落库。
