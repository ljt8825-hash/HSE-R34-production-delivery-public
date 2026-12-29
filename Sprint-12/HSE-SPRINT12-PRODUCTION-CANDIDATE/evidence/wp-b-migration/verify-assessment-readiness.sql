-- Sprint-12 WP-B 考核支撑表就绪性探测（全部在事务内回滚，不留测试数据）
BEGIN;

-- 1) category_limit：按 category + target_role 查询（categoryCap.js 口径）
SELECT max_deduct FROM hse_assessment_category_limit
 WHERE category = '三违管理' AND target_role = 'manager' LIMIT 1;

-- 2) score：AUTO_TOTAL_SNAPSHOT 聚合行允许 metric_id 为 NULL（ensureTargetScoreRecord 口径）
--    仅校验列可空与插入路径，不依赖真实 metric；事务回滚。
INSERT INTO hse_assessment_score
  (target_id, cycle_id, metric_id, metric_code, raw_value, raw_value_desc,
   deduction_total, original_score, final_score, is_auto, is_manual, review_status, calc_time, remark)
VALUES
  (999999, 999999, NULL, 'AUTO_TOTAL_SNAPSHOT', 0, '就绪性探测(回滚)',
   0, 100, 100, TRUE, FALSE, 'pending', NOW(), 'sprint12 wp-b readiness probe');

-- 3) event_log：服务插入列 event_type/event_key/payload/status/related_cycle_id 可落库（事务回滚）
INSERT INTO hse_assessment_event_log (event_type, event_key, payload, status, related_cycle_id)
VALUES ('VIOLATION_CREATED:PROBE', 'PROBE-SPRINT12-0001', '{"probe":true}'::jsonb, 'pending', 999999);

ROLLBACK;
