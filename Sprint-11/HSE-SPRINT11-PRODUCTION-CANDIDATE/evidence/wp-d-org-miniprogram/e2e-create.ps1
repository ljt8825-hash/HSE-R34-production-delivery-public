. "$PSScriptRoot\e2e-helpers.ps1"
$tok = (Get-Content (Join-Path $Ev 'tokens.json') -Raw | ConvertFrom-Json)

$bodyA = @{
  description = 'WPD11 townshipA hazard: road cleaning issue (synthetic isolated data)'
  measure     = 'WPD11 townshipA rectification measure (synthetic isolated data)'
  checkDate   = '2026-12-29'
  location    = 'WPD11-TOWNA area'
  checker     = 'wpd11_orgA'
}
$rA = Invoke-Api -Method POST -Path '/api/hazards' -Token $tok.wpd11_orgA.token -Body $bodyA -Label 'create:orgA'
Save-Json $rA.body 'create-orgA.json'
Write-Host "orgA create http=$($rA.httpStatus) code=$($rA.body.code) id=$($rA.body.data.id)"

$bodyB = @{
  description = 'WPD11 townshipB hazard: landscape facility issue (synthetic isolated data)'
  measure     = 'WPD11 townshipB rectification measure (synthetic isolated data)'
  checkDate   = '2026-12-29'
  location    = 'WPD11-TOWNB area'
  checker     = 'wpd11_orgB'
}
$rB = Invoke-Api -Method POST -Path '/api/hazards' -Token $tok.wpd11_orgB.token -Body $bodyB -Label 'create:orgB'
Save-Json $rB.body 'create-orgB.json'
Write-Host "orgB create http=$($rB.httpStatus) code=$($rB.body.code) id=$($rB.body.data.id)"
