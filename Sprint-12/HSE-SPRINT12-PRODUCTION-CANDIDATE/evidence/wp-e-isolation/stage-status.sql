-- 隔离库 staging：将待指派隐患置为待整改（移动 v1 状态守卫可接受的中文状态）。
-- 说明：PC 隐患状态机规范值为 discovered/processing/pending_review/closed；
-- 移动 legacy 服务按中文状态守卫，存在跨面状态词表差异（见报告 finding）。本 staging 仅为解锁正向指派复测。
UPDATE hazards SET status='待整改' WHERE id IN (2,3);
SELECT id, status, responsible_dept_id, assigned_to_employee_id, assigned_by_employee_id, fixer FROM hazards ORDER BY id;
