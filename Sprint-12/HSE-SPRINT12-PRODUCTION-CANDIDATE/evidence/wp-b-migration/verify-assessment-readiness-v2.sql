-- Sprint-12 WP-B 链 01/02 就绪性探测（全部事务内回滚，不留测试数据）
BEGIN;

-- 1) category_limit：按 category + target_role 查询（categoryCap.js 口径）
SELECT max_deduct, target_role FROM hse_assessment_category_limit
 WHERE category = '三违管理' AND target_role = 'manager' LIMIT 1;

-- 2) score：AUTO_TOTAL_SNAPSHOT 聚合快照行允许 metric_id 为 NULL
INSERT INTO hse_assessment_score
  (target_id, cycle_id, metric_id, metric_code, raw_value, raw_value_desc,
   deduction_total, original_score, final_score, is_auto, is_manual, review_status, calc_time, remark)
VALUES
  (999998, 999998, NULL, 'AUTO_TOTAL_SNAPSHOT', 0, 'v2 就绪性探测(回滚)',
   0, 100, 100, TRUE, FALSE, 'pending', NOW(), 'sprint12 wp-b v2 readiness probe');

-- 3) event_log：服务插入列可落库（事务回滚）
INSERT INTO hse_assessment_event_log (event_type, event_key, payload, status, related_cycle_id)
VALUES ('VIOLATION_CREATED:PROBE', 'PROBE-SPRINT12-V2-0001', '{"probe":true}'::jsonb, 'pending', 999998);

-- 4) metric_rule：规则层脚手架可写入一条临时规则（事务回滚）
INSERT INTO hse_assessment_metric_rule (rule_name, metric_code, object_type, scale_factor, priority, active)
VALUES ('v2-probe', 'VIOLATION_UNCHECKED', 'all', 1.00, 0, TRUE);

-- 5) sanwei_monthly：月度台账脚手架可写入一条临时记录（事务回滚）
INSERT INTO hse_sanwei_score_monthly (month, town, score, defect_count)
VALUES ('2026-12', 'v2-probe-town', 0, 0);

ROLLBACK;
