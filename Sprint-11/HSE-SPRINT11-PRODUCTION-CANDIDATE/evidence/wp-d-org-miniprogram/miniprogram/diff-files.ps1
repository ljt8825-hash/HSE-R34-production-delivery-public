$d = "D:\WeChatProjects\miniprogram-1\miniprogram"
$r = "F:\hse-sprint11\worktrees\wp-d-org-miniprogram\miniprogram\miniprogram"
$out = "F:\hse-sprint11\evidence\wp-d-org-miniprogram\miniprogram\diff-files.txt"
$df = Get-ChildItem $d -Recurse -File | ForEach-Object { $_.FullName.Substring($d.Length) }
$rf = Get-ChildItem $r -Recurse -File | ForEach-Object { $_.FullName.Substring($r.Length) }
$cmp = Compare-Object $df $rf
"=== Only in D (old production copy) ===" | Out-File -Encoding utf8 $out
$cmp | Where-Object { $_.SideIndicator -eq '<=' } | ForEach-Object { $_.InputObject } | Out-File -Append -Encoding utf8 $out
"=== Only in repo (v1 baseline) ===" | Out-File -Append -Encoding utf8 $out
$cmp | Where-Object { $_.SideIndicator -eq '=>' } | ForEach-Object { $_.InputObject } | Out-File -Append -Encoding utf8 $out
"=== SHA256 differs (shared files) ===" | Out-File -Append -Encoding utf8 $out
$diffed = foreach ($rfRel in $rf) {
  $dp = Join-Path $d $rfRel
  if (Test-Path $dp) {
    $h1 = (Get-FileHash (Join-Path $r $rfRel) -Algorithm SHA256).Hash
    $h2 = (Get-FileHash $dp -Algorithm SHA256).Hash
    if ($h1 -ne $h2) { $rfRel }
  }
}
$diffed | Out-File -Append -Encoding utf8 $out
Get-Content $out
