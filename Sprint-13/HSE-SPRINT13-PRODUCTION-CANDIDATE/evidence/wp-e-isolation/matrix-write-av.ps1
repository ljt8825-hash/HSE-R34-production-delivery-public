# Accident / violation write-path role-deny matrix + DB unchanged check. ASCII-only payloads.
. (Join-Path $PSScriptRoot 'e2e-helpers.ps1')
$t = (Get-Content (Join-Path $Ev 'tokens.json') -Raw | ConvertFrom-Json)
$res = @()
function Call($actor, $method, $path, $body, $label) {
  $r = Invoke-Api -Method $method -Path $path -Token $t.$actor.token -Body $body -Label $label
  $script:res += $r
  "{0,-32} {1} {2} HTTP={3} code={4}" -f $label, $method, $path, $r.httpStatus, ($r.body.errorCode)
}
Call 'wpd13_orgA_emp' 'POST' '/api/accidents' @{ accident_title = 'wp-x'; accident_type = 'traffic'; level = 'minor'; accident_date = '2026-12-29' } 'orgA-post-accident'
Call 'wpd13_orgA_emp' 'PUT'  '/api/accidents/2' @{ accident_title = 'wp-x' } 'orgA-put-accident-2'
Call 'wpd13_orgB_emp' 'POST' '/api/accidents' @{ accident_title = 'wp-x' } 'orgB-post-accident'
Call 'wpd13_orgA_emp' 'POST' '/api/violations' @{ violation_type = 'rule-break'; violation_date = '2026-12-29' } 'orgA-post-violation'
Call 'wpd13_orgA_emp' 'PUT'  '/api/violations/2' @{ } 'orgA-put-violation-2'
Call 'wpd13_orgB_emp' 'PUT'  '/api/violations/3' @{ } 'orgB-put-violation-3'
Call 'wpd13_inspector' 'POST' '/api/violations' @{ violation_type = 'rule-break'; violation_date = '2026-12-29' } 'inspector-post-violation'
Save-Json $res 'matrix-write-accident-violation.json'
