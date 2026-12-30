-- 失败注入：在 event 模式插入两条同业务键生效扣分行（source_id 非空）
-- 用于验证 sprint13 dedup up 预检 fail-closed：存在重复时 RAISE，整体回滚，不产生半套结构。
INSERT INTO hse_assessment_deduction
  (score_id, target_id, cycle_id, metric_id, metric_code, deduction_item,
   deduction_type, deduction_source, source_table, source_id, source_detail,
   suggested_score, review_status, is_deleted)
VALUES
  (1, 2001, 1001, 1, 'HSE-KPI-SAF-003', '注入重复行A',
   'auto_deduction', 'auto', 'violation_records', 9001, '{"kind":"violation","deductKey":"k-x"}',
   1, 'pending', FALSE),
  (1, 2001, 1001, 1, 'HSE-KPI-SAF-003', '注入重复行B',
   'auto_deduction', 'auto', 'violation_records', 9001, '{"kind":"violation","deductKey":"k-y"}',
   1, 'pending', FALSE);
