# Sprint-13 WP-E 事实底稿（只读，供两份报告引用）

## 环境
- 隔离 PG: 127.0.0.1:55432, PG17, user postgres/trust, 库 `test_hse_sprint13_iso`（由 `F:\hse-sprint12\evidence\wp-b-migration\test_hse_sprint12_mig_v2_after.dump` 176 表 pg_restore 恢复）。
- Express: http://127.0.0.1:15834，`server/app.js`；OUTBOX/FEISHU/WPS 调度均关闭（合成配置）。
- 基线分支 `integration/hse-sprint13-production-candidate` @ `eca87301414c00f6e30d76e86b2df281ac950972`（tree 81c47403078dc2438a7f88f2940c3a055962fa8a）。
- 修复分支 `sprint13/wp-e-isolation`，worktree `F:\hse-sprint13\worktrees\wp-e-isolation`。

## 合成账号（口令 IsoTest#2026）
| user.id | username | role | employee_id | org_unit | org_name | 状态 |
|---|---|---|---|---|---|---|
| 16 | wpd13_admin | admin | 13 | - | - | active |
| 17 | wpd13_manager | hse_manager | 14 | - | - | active |
| 18 | wpd13_inspector | grid_inspector | 15 | 23 | WPD13 乡镇A | active |
| 19 | wpd13_orgA_admin | township_manager | 16 | 23 | WPD13 乡镇A | active |
| 20 | wpd13_orgA_emp | production | 17 | 23 | WPD13 乡镇A | active |
| 21 | wpd13_orgB_admin | township_manager | 18 | 24 | WPD13 乡镇B | active |
| 22 | wpd13_orgB_emp | production | 19 | 24 | WPD13 乡镇B | active |
| 23 | wpd13_nobind | production | NULL | - | - | users.employee_id 空 |
| 24 | wpd13_noorg | production | 20 | NULL | - | 无 active assignment |
| 25 | wpd13_resigned | production | 21 | - | - | assignment terminated/离职 |
| 26 | wpd13_disabled | production | 22 | - | - | is_active=false（登录 403 账户已被禁用） |

## 组织
- org23 = WPD13 乡镇A；org24 = WPD13 乡镇B；互不相交，父 WPD13-COMPANY。

## 业务记录归属
### 隐患 hazards（归属列 responsible_dept_id；submitter_employee_id）
| id | client_no | status(DB 原值) | dept | submitter | 说明 |
|---|---|---|---|---|---|
| 1 | - | closed | - | - | 历史 closed |
| 2 | WPD13-HAZ-A1 | discovered | 23 | 17 | orgA 规范态 discovered |
| 3 | WPD13-HAZ-A2 | pending_review→已闭环(复核通过) | 23 | 17 | orgA 规范态 pending_review |
| 4 | WPD13-HAZ-B1 | 待验收(rectify 后) | 24 | 19 | orgB 规范态 discovered |
| 5 | WPD13-HAZ-B2 | 待整改 | 24 | 19 | orgB legacy 待整改 |
| 6 | WPD13-HAZ-B3 | 已闭环 | 24 | 19 | orgB legacy 已闭环 |
| 7 | WPD13-HAZ-X | discovered | NULL | NULL | 空归属 fail-closed |

### 事故 accidents
| id | accident_no | status | party_dept_id | reporter |
|---|---|---|---|---|
| 1 | SG-2026-001 | 处理中 | NULL | - |
| 2 | WPD13-AC-A | 处理中 | 23 | 16 |
| 3 | WPD13-AC-B | 处理中 | 24 | 18 |

### 三违 violation_records
| id | remark | status | area_team | inspector_id | violator_id |
|---|---|---|---|---|---|
| 1 | SPRINT10 E2E | 待处理 | - | 1 | - |
| 2 | WPD13-V-A | 待整改 | 乡镇A | 17 | 17 |
| 3 | WPD13-V-B | 待整改 | 乡镇B | 19 | 19 |

### 巡查 grid_inspection_records
| id | client_no | grid_id | submitter_employee_id | town | status |
|---|---|---|---|---|---|
| 1 | WPD13-PATROL-0001 | 3 | 17 | 乡镇A | submitted |
| 2 | WPD13-PATROL-0002 | 4 | 19 | 乡镇B | submitted |

## 身份/范围口径（hazardScope.js / orgScope.js 同一身份链）
req.user.id → users.employee_id → employee_assignment(is_current=TRUE, status='active', 未删) → org_unit_id → hse_org_unit 子树递归。
- 仅 `production` 角色被行级收敛；admin/system_admin/hse_manager/grid_inspector/township_manager 等 `restricted=false`，不追加组织条件（既有验收口径，观察项）。
- 归属列空（NULL）对 production 一律不可见/不可操作（fail-closed）。
