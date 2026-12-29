. "$PSScriptRoot\e2e-helpers.ps1"
$tokens = Get-Content (Join-Path $Ev 'tokens.json') -Raw | ConvertFrom-Json
function T($u) { $tokens.$u.token }

Write-Host '=== Negative: cross-org / unauthorized review (expect 403) ==='
$neg = @(
  @{ who='wpd12_orgA_emp';  rec=3; path='/api/mobile/v1/hazard/review'; label='review-orgAemp->orgB-record3' },
  @{ who='wpd12_orgB_emp';  rec=2; path='/api/mobile/v1/hazard/review'; label='review-orgBemp->orgA-record2' },
  @{ who='wpd12_orgA_admin';rec=3; path='/api/mobile/v1/hazard/review'; label='review-orgAadmin->orgB-record3' },
  @{ who='wpd12_orgA_emp';  rec=3; path='/api/hazards/3/review';         label='review-pc-orgAemp->orgB-record3' }
)
foreach ($c in $neg) {
  $body = @{ record_id = $c.rec; action = 'pass'; note = "WPD12 neg $($c.label)" }
  $method = if ($c.path -like '/api/hazards/*') { 'PUT' } else { 'POST' }
  $r = Invoke-Api -Method $method -Path $c.path -Token (T $c.who) -Body $body -Label $c.label
  Save-Json $r.body "review-$($c.label).json"
  Write-Host "$($c.label) HTTP=$($r.httpStatus) code=$($r.body.code) msg=$($r.body.message)"
}

Write-Host '=== Positive flow: rectify record2 (orgA) then review as admin ==='
$rRect = Invoke-Api -Method POST -Path '/api/mobile/v1/hazard/rectify' -Token (T 'wpd12_orgA_emp') -Body @{ record_id=2; photo_tokens=@('wpd12-rectify-photo-1'); note='WPD12 rectify record2' } -Label 'rectify-orgAemp-record2'
Save-Json $rRect.body 'review-rectify-record2.json'
Write-Host "rectify record2 HTTP=$($rRect.httpStatus) code=$($rRect.body.code) msg=$($rRect.body.message)"

$rRev = Invoke-Api -Method POST -Path '/api/mobile/v1/hazard/review' -Token (T 'wpd12_admin') -Body @{ record_id=2; action='pass'; note='WPD12 admin review pass record2' } -Label 'review-admin-record2'
Save-Json $rRev.body 'review-admin-record2.json'
Write-Host "review record2 HTTP=$($rRev.httpStatus) code=$($rRev.body.code) msg=$($rRev.body.message)"
