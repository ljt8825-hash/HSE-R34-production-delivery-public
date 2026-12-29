# DB snapshot helper: dump hazards/accidents/violations/grid-records/tasks relevant rows to evidence JSON/CSV
$env:PATH = "D:\PostgreSQL\17\bin;$env:PATH"
$db = 'test_hse_sprint13_iso'
$Ev = 'F:\hse-sprint13\evidence\wp-e-isolation'
$suffix = $args[0]

function Q($sql) {
  psql -h 127.0.0.1 -p 55432 -U postgres -d $db -tAc $sql
}

$haz = Q "SELECT id,client_request_id,status,responsible_dept_id,submitter_employee_id,assigned_to_employee_id,assigned_by_employee_id,reviewer_employee_id,rectified_at,reviewed_at,review_result,updated_at FROM hazards ORDER BY id;"
$haz | Out-File -Encoding utf8 (Join-Path $Ev "snapshot-hazards-$suffix.txt")

$acc = Q "SELECT id,accident_no,status,party_dept_id,reporter_id FROM accidents ORDER BY id;"
$acc | Out-File -Encoding utf8 (Join-Path $Ev "snapshot-accidents-$suffix.txt")

$vio = Q "SELECT id,remark,status,area_team,inspector_id,violator_id FROM violation_records ORDER BY id;"
$vio | Out-File -Encoding utf8 (Join-Path $Ev "snapshot-violations-$suffix.txt")

$pat = Q "SELECT id,client_request_id,grid_id,submitter_employee_id,town,status,deleted_at FROM grid_inspection_records ORDER BY id;"
$pat | Out-File -Encoding utf8 (Join-Path $Ev "snapshot-patrol-$suffix.txt")

$tsk = Q "SELECT id,record_type,record_id,assigner_employee_id,assignee_employee_id,status,note FROM mobile_dispatch_tasks ORDER BY id;"
$tsk | Out-File -Encoding utf8 (Join-Path $Ev "snapshot-tasks-$suffix.txt")

Write-Host "Snapshot $suffix written"
