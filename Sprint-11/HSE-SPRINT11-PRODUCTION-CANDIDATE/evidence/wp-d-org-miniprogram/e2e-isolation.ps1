. "$PSScriptRoot\e2e-helpers.ps1"
$tok = (Get-Content (Join-Path $Ev 'tokens.json') -Raw | ConvertFrom-Json)

function ListIds($r) {
  if ($r.body -and $r.body.data -and $r.body.data.list) { return ($r.body.data.list | ForEach-Object { $_.id }) -join ',' }
  return ''
}

# 1. orgA list (expect hazard 2 only)
$aList = Invoke-Api -Method GET -Path '/api/hazards?page=1&pageSize=50' -Token $tok.wpd11_orgA.token -Label 'orgA list'
Save-Json $aList.body 'iso-list-orgA.json'
Write-Host "orgA list http=$($aList.httpStatus) total=$($aList.body.data.total) ids=[$(ListIds $aList)]"

# 2. orgA detail on cross-org hazard 3
$aDetail3 = Invoke-Api -Method GET -Path '/api/hazards/3' -Token $tok.wpd11_orgA.token -Label 'orgA detail B'
Save-Json $aDetail3.body 'iso-detail-orgA-B.json'
Write-Host "orgA detail hazard3 http=$($aDetail3.httpStatus) code=$($aDetail3.body.code) msg=$($aDetail3.body.message)"

# 3. orgA update cross-org hazard 3
$aUpd3 = Invoke-Api -Method PUT -Path '/api/hazards/3' -Token $tok.wpd11_orgA.token -Body @{ measure = 'forbidden cross-org edit' } -Label 'orgA update B'
Save-Json $aUpd3.body 'iso-update-orgA-B.json'
Write-Host "orgA update hazard3 http=$($aUpd3.httpStatus) code=$($aUpd3.body.code) msg=$($aUpd3.body.message)"

# 4. orgA close cross-org hazard 3
$aClose3 = Invoke-Api -Method PUT -Path '/api/hazards/3/close' -Token $tok.wpd11_orgA.token -Body @{ remark = 'forbidden close' } -Label 'orgA close B'
Save-Json $aClose3.body 'iso-close-orgA-B.json'
Write-Host "orgA close hazard3 http=$($aClose3.httpStatus) code=$($aClose3.body.code) msg=$($aClose3.body.message)"

# 5. orgA positive detail on own hazard 2
$aDetail2 = Invoke-Api -Method GET -Path '/api/hazards/2' -Token $tok.wpd11_orgA.token -Label 'orgA detail A'
Save-Json $aDetail2.body 'iso-detail-orgA-A.json'
Write-Host "orgA detail hazard2 http=$($aDetail2.httpStatus) code=$($aDetail2.body.code)"

# 6. orgB list (expect hazard 3 only)
$bList = Invoke-Api -Method GET -Path '/api/hazards?page=1&pageSize=50' -Token $tok.wpd11_orgB.token -Label 'orgB list'
Save-Json $bList.body 'iso-list-orgB.json'
Write-Host "orgB list http=$($bList.httpStatus) total=$($bList.body.data.total) ids=[$(ListIds $bList)]"

# 7. orgB detail on cross-org hazard 2
$bDetail2 = Invoke-Api -Method GET -Path '/api/hazards/2' -Token $tok.wpd11_orgB.token -Label 'orgB detail A'
Save-Json $bDetail2.body 'iso-detail-orgB-A.json'
Write-Host "orgB detail hazard2 http=$($bDetail2.httpStatus) code=$($bDetail2.body.code) msg=$($bDetail2.body.message)"

# 8. orgB update cross-org hazard 2
$bUpd2 = Invoke-Api -Method PUT -Path '/api/hazards/2' -Token $tok.wpd11_orgB.token -Body @{ measure = 'forbidden cross-org edit' } -Label 'orgB update A'
Save-Json $bUpd2.body 'iso-update-orgB-A.json'
Write-Host "orgB update hazard2 http=$($bUpd2.httpStatus) code=$($bUpd2.body.code) msg=$($bUpd2.body.message)"

# 9. orgB positive detail on own hazard 3
$bDetail3 = Invoke-Api -Method GET -Path '/api/hazards/3' -Token $tok.wpd11_orgB.token -Label 'orgB detail B'
Save-Json $bDetail3.body 'iso-detail-orgB-B.json'
Write-Host "orgB detail hazard3 http=$($bDetail3.httpStatus) code=$($bDetail3.body.code)"

# 10. admin unrestricted list
$admList = Invoke-Api -Method GET -Path '/api/hazards?page=1&pageSize=50' -Token $tok.wpd11_admin.token -Label 'admin list'
Save-Json $admList.body 'iso-list-admin.json'
Write-Host "admin list http=$($admList.httpStatus) total=$($admList.body.data.total) ids=[$(ListIds $admList)]"

# 11. hse_manager unrestricted list
$mgrList = Invoke-Api -Method GET -Path '/api/hazards?page=1&pageSize=50' -Token $tok.wpd11_manager.token -Label 'manager list'
Save-Json $mgrList.body 'iso-list-manager.json'
Write-Host "manager list http=$($mgrList.httpStatus) total=$($mgrList.body.data.total) ids=[$(ListIds $mgrList)]"

# 12. stats scope: orgA / orgB
$aStats = Invoke-Api -Method GET -Path '/api/hazards/stats' -Token $tok.wpd11_orgA.token -Label 'orgA stats'
Save-Json $aStats.body 'iso-stats-orgA.json'
Write-Host "orgA stats http=$($aStats.httpStatus) code=$($aStats.body.code)"
$bStats = Invoke-Api -Method GET -Path '/api/hazards/stats' -Token $tok.wpd11_orgB.token -Label 'orgB stats'
Save-Json $bStats.body 'iso-stats-orgB.json'
Write-Host "orgB stats http=$($bStats.httpStatus) code=$($bStats.body.code)"
