. "$PSScriptRoot\e2e-helpers.ps1"
$tokens = Get-Content (Join-Path $Ev 'tokens.json') -Raw | ConvertFrom-Json

function Token($u) { $tokens.$u.token }

# orgA 员工创建 orgA 隐患
$bodyA = @{
  description = 'WPD12 乡镇A 隔离测试隐患（跨组织隔离用例）'
  measure     = '限期清理并更换防护设施'
  hazard_date = '2026-12-29'
  category    = '设备设施'
  level       = '一般'
  location    = '乡镇A 作业区 A-1'
}
$rA = Invoke-Api -Method POST -Path '/api/hazards' -Token (Token 'wpd12_orgA_emp') -Body $bodyA -Label 'create:orgA_emp->orgA'
Save-Json $rA.body 'create-orgA-hazard.json'
Write-Host "orgA create HTTP=$($rA.httpStatus) code=$($rA.body.code) id=$($rA.body.data.id) desc=$($rA.body.data.description)"

# orgB 员工创建 orgB 隐患
$bodyB = @{
  description = 'WPD12 乡镇B 隔离测试隐患（跨组织隔离用例）'
  measure     = '限期整改并复查'
  hazard_date = '2026-12-29'
  category    = '作业环境'
  level       = '一般'
  location    = '乡镇B 作业区 B-1'
}
$rB = Invoke-Api -Method POST -Path '/api/hazards' -Token (Token 'wpd12_orgB_emp') -Body $bodyB -Label 'create:orgB_emp->orgB'
Save-Json $rB.body 'create-orgB-hazard.json'
Write-Host "orgB create HTTP=$($rB.httpStatus) code=$($rB.body.code) id=$($rB.body.data.id) desc=$($rB.body.data.description)"
