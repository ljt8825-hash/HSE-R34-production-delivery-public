# 核心业务隔离 E2E 原始实测记录（脱敏）

环境：PostgreSQL 17.10 `127.0.0.1:55432/test_hse_sprint10`；Express `PORT=15810`。测试库已清理，生产库未连接。

## 修复前失败序列

```text
Post /api/hazards -> code=-1 msg=column "checker_id" of relation "hazards" does not exist
（应用既有 v68 后）
Post /api/hazards -> code=-1 msg=column "responsible_dept_id" of relation "hazards" does not exist
（应用 sprint10_hazard_core_columns 后）
Put /api/hazards/1/rectify -> code=-1 msg=column "user_id" of relation "sys_operation_log" does not exist
（应用 sprint10_sys_operation_log_columns 后）
```

## 修复后闭环实测

```text
Post /api/hazards -> code=0 success=True msg=创建成功 id=1 status=discovered
Put /api/hazards/1/rectify -> code=0 success=True msg=整改提交成功 id=1 status=processing
Put /api/hazards/1/submit-review -> code=0 success=True msg=提交复查成功 id=1 status=pending_review
Put /api/hazards/1/review -> code=0 success=True msg=复查合格，待正式关闭 id=1 status=pending_review review=pass
Put /api/hazards/1/close -> code=0 success=True msg=隐患正式关闭成功（复查合格后关闭） id=1 status=closed review=pass
Get /api/hazards/1 -> code=0 success=True msg=查询成功 id=1 status=closed review=pass
Get /api/hazards?status=closed -> code=0 success=True msg=查询成功 total=1
```

## 数据库落库与重启一致性

- `hazard_versions` 中 hazard_id=1 记录数：8
- `sys_operation_log` 中 module='hazards' 记录数：4
- `hazards` id=1：status=`closed`，review_result=`pass`，rectification=`已完成整改，附测试记录`
- 重启 Express 后重新登录并 `GET /api/hazards/1`：仍为 `status=closed, review=pass`，整改记录保留。

## 其他接口实测

```text
admin /api/core/roles -> 200 code=0
sprint10_hse_manager /api/core/roles -> 200 code=0
admin /api/core/users -> 200 code=0
sprint10_hse_manager /api/core/users -> 403 权限不足
admin /api/violations -> 200 code=0（修复前 HTTP 200 code=-1）
admin /api/personnel -> 200 code=0 空列表
admin /api/mobile/v1/todos -> 403 EMPLOYEE_NOT_BOUND（未绑定员工测试账号预期）
admin /api/accidents -> 503 SCHEMA_NOT_READY missing accident_attachments, accident_versions
```

## 三违接口诊断记录

```text
[violations] 请求处理异常 { code: '42703', message: 'column v.source_type does not exist' }
```

补齐 `violation_records.source_type`、`hse_assessment_deduction`、`v_employee_org_full`、`hse_assessment_rule.integration_status` 后列表恢复 `code=0`。