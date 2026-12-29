$env:PGPASSWORD=''
$bin='D:\PostgreSQL\17\bin'
$db='test_hse_sprint13_pc'
$q = @'
SELECT 'menus.is_deleted' AS k, EXISTS(SELECT 1 FROM information_schema.columns WHERE table_name='menus' AND column_name='is_deleted') AS v
UNION ALL SELECT 'employee.employment_relation', EXISTS(SELECT 1 FROM information_schema.columns WHERE table_name='employee' AND column_name='employment_relation')
UNION ALL SELECT 'hse_assessment_metric_rule', EXISTS(SELECT 1 FROM information_schema.tables WHERE table_name='hse_assessment_metric_rule')
UNION ALL SELECT 'hse_sanwei_score_monthly', EXISTS(SELECT 1 FROM information_schema.tables WHERE table_name='hse_sanwei_score_monthly')
UNION ALL SELECT 'accident_investigations', EXISTS(SELECT 1 FROM information_schema.tables WHERE table_name='accident_investigations')
UNION ALL SELECT 'accident_rectifications', EXISTS(SELECT 1 FROM information_schema.tables WHERE table_name='accident_rectifications')
UNION ALL SELECT 'accident_attachments', EXISTS(SELECT 1 FROM information_schema.tables WHERE table_name='accident_attachments')
UNION ALL SELECT 'accident_versions', EXISTS(SELECT 1 FROM information_schema.tables WHERE table_name='accident_versions')
UNION ALL SELECT 'hazards.review_result', EXISTS(SELECT 1 FROM information_schema.columns WHERE table_name='hazards' AND column_name='review_result');
SELECT id, username, role, department FROM users ORDER BY id LIMIT 10;
'@
$q | & "$bin\psql.exe" -h 127.0.0.1 -p 55432 -U postgres -d $db
