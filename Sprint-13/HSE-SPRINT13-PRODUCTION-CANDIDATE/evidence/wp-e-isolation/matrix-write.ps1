# Mobile write-path dual-evidence: cross-org deny (DB unchanged) + state-guard matrix. ASCII-only source.
# Stage: baseline (pre-fix, expect 409/403, DB unchanged) | fixed (post-fix, positive flows).
. (Join-Path $PSScriptRoot 'e2e-helpers.ps1')
$stage = $args[0]
$tokens = (Get-Content (Join-Path $Ev 'tokens.json') -Raw | ConvertFrom-Json)

function Call($actor, $method, $path, $body, $label) {
  $r = Invoke-Api -Method $method -Path $path -Token $tokens.$actor.token -Body $body -Label $label
  Save-Json $r ("write-$stage-$label.json")
  $code = if ($r.body -and $r.body.errorCode) { $r.body.errorCode } elseif ($r.body -and $r.body.code -ne $null) { $r.body.code } else { $null }
  Write-Host ("{0,-18} {1,-32} HTTP={2} code={3} msg={4}" -f $actor, $label, $r.httpStatus, $code, ($r.body.message))
  return $r
}

# 1) Cross-org deny: orgA_emp (org23) operates on B1=4 (org24) - must be 403, DB unchanged
Call 'wpd13_orgA_emp' 'POST' '/api/mobile/v1/hazard/assign'   @{ record_id = 4; assignee_code = 'WPD13-EMP05'; note = 'cross-org assign' } 'orgA_emp-assign-B1'
Call 'wpd13_orgA_emp' 'POST' '/api/mobile/v1/hazard/rectify' @{ record_id = 4; photo_tokens = @('tok-a'); note = 'cross-org rectify' } 'orgA_emp-rectify-B1'
Call 'wpd13_orgA_emp' 'POST' '/api/mobile/v1/hazard/review'  @{ record_id = 4; action = 'pass' } 'orgA_emp-review-B1'

# 2) State-guard matrix (admin = privileged) on PC canonical + legacy records
#    B1=4 discovered (PC), A2=3 pending_review (PC), B2=5 legacy-dai-zhenggai, B3=6 legacy-dai-yanshou
Call 'wpd13_admin' 'POST' '/api/mobile/v1/hazard/assign'  @{ record_id = 4; assignee_code = 'WPD13-EMP07'; note = 'admin assign B1 discovered' } 'admin-assign-B1-discovered'
Call 'wpd13_admin' 'POST' '/api/mobile/v1/hazard/review' @{ record_id = 4; action = 'pass' } 'admin-review-B1-discovered'
Call 'wpd13_admin' 'POST' '/api/mobile/v1/hazard/review'  @{ record_id = 3; action = 'pass' } 'admin-review-A2-pending_review'
Call 'wpd13_admin' 'POST' '/api/mobile/v1/hazard/assign' @{ record_id = 3; assignee_code = 'WPD13-EMP07'; note = 'admin assign A2 pending_review' } 'admin-assign-A2-pending_review'
Call 'wpd13_admin' 'POST' '/api/mobile/v1/hazard/assign'  @{ record_id = 5; assignee_code = 'WPD13-EMP07'; note = 'admin assign B2 legacy' } 'admin-assign-B2-legacy'
Call 'wpd13_admin' 'POST' '/api/mobile/v1/hazard/review'  @{ record_id = 6; action = 'pass' } 'admin-review-B3-legacy'
