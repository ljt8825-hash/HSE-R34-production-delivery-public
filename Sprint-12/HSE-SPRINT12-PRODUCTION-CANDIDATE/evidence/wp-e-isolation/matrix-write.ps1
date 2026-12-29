. "$PSScriptRoot\e2e-helpers.ps1"
$tokens = Get-Content (Join-Path $Ev 'tokens.json') -Raw | ConvertFrom-Json
function T($u) { $tokens.$u.token }

$roles = 'wpd12_admin','wpd12_manager','wpd12_inspector','wpd12_orgA_admin','wpd12_orgA_emp','wpd12_orgB_admin','wpd12_orgB_emp','wpd12_nobind','wpd12_nobind_wx'

Write-Host '=== POST /api/hazards (create) per role ==='
foreach ($u in $roles) {
  $body = @{ description = "WPD12 matrix create $u"; measure = 'matrix measure'; checkDate = '2026-12-29' }
  $r = Invoke-Api -Method POST -Path '/api/hazards' -Token (T $u) -Body $body -Label "create-$u"
  Save-Json $r.body "matrix-write-create-$u.json"
  Write-Host "create $u HTTP=$($r.httpStatus) code=$($r.body.code) id=$($r.body.data.id) msg=$($r.body.message)"
}

Write-Host '=== PUT /api/hazards/2 update (record2=orgA) ==='
foreach ($u in 'wpd12_orgA_emp','wpd12_orgB_emp','wpd12_admin') {
  $body = @{ description = "WPD12 matrix update $u" }
  $r = Invoke-Api -Method PUT -Path '/api/hazards/2' -Token (T $u) -Body $body -Label "update-$u"
  Save-Json $r.body "matrix-write-update-$u.json"
  Write-Host "update record2 $u HTTP=$($r.httpStatus) code=$($r.body.code) msg=$($r.body.message)"
}

Write-Host '=== PUT /api/hazards/2/close and /review as unauthorized (record2 closed) ==='
foreach ($u in 'wpd12_orgB_emp','wpd12_orgA_emp') {
  $rc = Invoke-Api -Method PUT -Path '/api/hazards/2/close' -Token (T $u) -Body @{} -Label "close-$u"
  Save-Json $rc.body "matrix-write-close-$u.json"
  Write-Host "close record2 $u HTTP=$($rc.httpStatus) code=$($rc.body.code) msg=$($rc.body.message)"
  $rr = Invoke-Api -Method PUT -Path '/api/hazards/2/review' -Token (T $u) -Body @{ result='pass' } -Label "review-pc-$u"
  Save-Json $rr.body "matrix-write-review-$u.json"
  Write-Host "review record2 $u HTTP=$($rr.httpStatus) code=$($rr.body.code) msg=$($rr.body.message)"
}
