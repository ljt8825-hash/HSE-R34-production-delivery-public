. "$PSScriptRoot\e2e-helpers.ps1"
$tokens = Get-Content (Join-Path $Ev 'tokens.json') -Raw | ConvertFrom-Json
function T($u) { $tokens.$u.token }

# 正向巡查：grid_inspector 提交一条网格巡查记录
$body = @{
  client_request_id = 'wpd12-patrol-0001'
  description = 'WPD12 inspector patrol positive case'
  grid = 'townshipA grid 1'
  problem_type = '环境卫生'
  is_violation = '否'
  photo_tokens = @()
  town = 'townshipA'
}
$r = Invoke-Api -Method POST -Path '/api/mobile/v1/patrol/submit' -Token (T 'wpd12_inspector') -Body $body -Label 'patrol-inspector-submit'
Save-Json $r.body 'patrol-inspector-submit.json'
Write-Host "patrol submit inspector HTTP=$($r.httpStatus) code=$($r.body.code) msg=$($r.body.message)"

# 对照：production 员工也可提交（RBAC 授予 inspection:record:create）
$body2 = @{ client_request_id='wpd12-patrol-0002'; description='WPD12 emp patrol'; grid='townshipB grid 1'; problem_type='其他'; is_violation='否'; photo_tokens=@(); town='townshipB' }
$r2 = Invoke-Api -Method POST -Path '/api/mobile/v1/patrol/submit' -Token (T 'wpd12_orgB_emp') -Body $body2 -Label 'patrol-orgBemp-submit'
Save-Json $r2.body 'patrol-orgBemp-submit.json'
Write-Host "patrol submit orgB_emp HTTP=$($r2.httpStatus) code=$($r2.body.code) msg=$($r2.body.message)"
