# Fixed-stage focused write verification: admin assign/review + cross-org negative, DB before/after captured separately.
. (Join-Path $PSScriptRoot 'e2e-helpers.ps1')
$tokens = Get-Content (Join-Path $Ev 'tokens.json') -Raw | ConvertFrom-Json

$admin = $tokens.wpd13_admin.token
$orgA  = $tokens.wpd13_orgA_emp.token
$orgB  = $tokens.wpd13_orgB_emp.token

$results = @()
# 1. admin assign record 4 (B1, discovered, org24) -> assignee 19 (orgB employee)
$results += Invoke-Api -Method POST -Path '/api/mobile/v1/hazard/assign' -Token $admin -Label 'admin-assign-B1-d4' -Body @{ record_id = 4; assignee_id = 19; note = 'WP-E fixed: admin assign own orgB' }
# 2. admin assign record 5 (B2, 待整改, org24) -> assignee 19
$results += Invoke-Api -Method POST -Path '/api/mobile/v1/hazard/assign' -Token $admin -Label 'admin-assign-B2-d5' -Body @{ record_id = 5; assignee_id = 19; note = 'WP-E fixed: admin assign B2' }
# 3. admin review record 3 (A2, pending_review, org23) -> pass
$results += Invoke-Api -Method POST -Path '/api/mobile/v1/hazard/review' -Token $admin -Label 'admin-review-A2-d3-pass' -Body @{ record_id = 3; action = '通过'; comment = 'WP-E fixed review pass' }
# 4. cross-org negative: orgA_emp assign record 4 (org24) -> 403
$results += Invoke-Api -Method POST -Path '/api/mobile/v1/hazard/assign' -Token $orgA -Label 'orgA-assign-B1-d4' -Body @{ record_id = 4; assignee_id = 19 }
# 5. cross-org negative: orgA_emp review record 4 -> 403
$results += Invoke-Api -Method POST -Path '/api/mobile/v1/hazard/review' -Token $orgA -Label 'orgA-review-B1-d4' -Body @{ record_id = 4; action = '通过' }
# 6. orgB_emp rectify record 4? assigned_to=19=orgB emp, but rectify role = assignee only; record 4 now 待整改. check actor employeeId mapping.
$results += Invoke-Api -Method POST -Path '/api/mobile/v1/hazard/rectify' -Token $orgB -Label 'orgB-rectify-B1-d4' -Body @{ record_id = 4; note = 'rectified'; photo_tokens = @('tok-x1') }

$results | ForEach-Object {
  $b = $_.body
  $code = if ($b) { $b.errorCode } else { '' }
  $msg = if ($b) { $b.message } else { '' }
  "{0,-28} HTTP={1} code={2} msg={3}" -f $_.label, $_.httpStatus, $code, $msg
}
Save-Json $results 'write-fixed-focused.json'
