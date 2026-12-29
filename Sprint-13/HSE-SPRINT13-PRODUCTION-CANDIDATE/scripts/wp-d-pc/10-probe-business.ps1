$base='http://127.0.0.1:15833'; $ev='F:\hse-sprint13\evidence\wp-d-pc\net'
$b=@{username='admin';password='admin123'}|ConvertTo-Json
$login=Invoke-RestMethod -Uri "$base/api/auth/login" -Method Post -ContentType 'application/json' -Body $b
$tok=$login.data.accessToken
function Call($path){
  try{ $r=Invoke-WebRequest -Uri "$base$path" -Headers @{Authorization="Bearer $tok"} -TimeoutSec 10 -SkipHttpErrorCheck
    $body=$r.Content; $cnt=$null
    try{ $j=$body|ConvertFrom-Json; if($j.data.items){$cnt=$j.data.items.Count}elseif($j.data -is [array]){$cnt=$j.data.Count}elseif($j.data.total){$cnt=$j.data.total}else{$cnt='n/a'} }catch{}
    [pscustomobject]@{path=$path;status=$r.StatusCode;count=$cnt}
  }catch{ [pscustomobject]@{path=$path;status=([int]$_.Exception.Response.StatusCode);count='ERR'} }
}
$out = @()
$out += Call '/api/hazards?page=1&pageSize=5'
$out += Call '/api/violations?page=1&pageSize=5'
$out += Call '/api/accidents?page=1&pageSize=5'
$out | Format-Table -AutoSize
$out | ConvertTo-Json | Set-Content "$ev\business-lists-admin.json" -Encoding UTF8
