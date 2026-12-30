param(
  [string]$Repo = 'ljt8825-hash/HSE-R34-production-delivery-public',
  [string]$Dir = 'F:\hse-sprint13-fix03\release\Sprint-13-FIX03',
  [string]$Prefix = 'Sprint-13-FIX03',
  [string]$Message = 'Add HSE-Sprint-13-FIX03 release candidate package: hazard Outbox PG tx fix, isolated PG replay/backup/fail-closed evidence, DB authority/DBA request, ops/mobile inventories, regression logs (NO-GO production)',
  [string]$ManifestPath = 'F:\hse-sprint13-fix03\release\upload-manifest.json'
)
$ErrorActionPreference = 'Stop'
$work = 'F:\hse-sprint13-fix03\release\upload-work'
if (Test-Path $work) { Remove-Item $work -Recurse -Force }
New-Item -ItemType Directory -Path $work -Force | Out-Null
$ref = gh api "repos/$Repo/git/ref/heads/main" | ConvertFrom-Json
$baseSha = $ref.object.sha
$commit = gh api "repos/$Repo/git/commits/$baseSha" | ConvertFrom-Json
$baseTree = $commit.tree.sha
Write-Output "base=$baseSha tree=$baseTree"

$root = (Resolve-Path $Dir).Path
$items = @()
foreach ($f in (Get-ChildItem -LiteralPath $root -Recurse -File | Sort-Object FullName)) {
  $rel = ($f.FullName.Substring($root.Length + 1) -replace '\\', '/')
  $items += [pscustomobject]@{ Local = $f.FullName; Rel = $rel; Sha = $null; Size = $f.Length; Sha256 = (Get-FileHash $f.FullName -Algorithm SHA256).Hash.ToLower() }
}
$entries = @()
$idx = 0
foreach ($it in $items) {
  $idx++
  $b64 = [Convert]::ToBase64String([IO.File]::ReadAllBytes($it.Local))
  $pf = Join-Path $work 'blob.json'
  [IO.File]::WriteAllText($pf, '{"content":"' + $b64 + '","encoding":"base64"}', (New-Object System.Text.UTF8Encoding($false)))
  $ok = $false
  for ($try = 1; $try -le 3 -and -not $ok; $try++) {
    $out = gh api --method POST "repos/$Repo/git/blobs" --input $pf 2>&1
    if ($LASTEXITCODE -eq 0) { $sha = ($out | ConvertFrom-Json).sha; $ok = $true } else { Start-Sleep -Seconds (2 * $try) }
  }
  if (-not $ok) { throw "blob upload failed for $($it.Rel): $out" }
  $it.Sha = $sha
  $entries += [ordered]@{ path = "$Prefix/$($it.Rel)"; mode = '100644'; type = 'blob'; sha = $sha }
  Write-Output ("[{0}/{1}] {2} ({3} bytes)" -f $idx, $items.Count, $it.Rel, $it.Size)
}
$treeObj = [ordered]@{ base_tree = $baseTree; tree = $entries }
$tf = Join-Path $work 'tree.json'
[IO.File]::WriteAllText($tf, ($treeObj | ConvertTo-Json -Depth 6 -Compress), (New-Object System.Text.UTF8Encoding($false)))
$treeRes = gh api --method POST "repos/$Repo/git/trees" --input $tf | ConvertFrom-Json
Write-Output "newTree=$($treeRes.sha)"
$cObj = [ordered]@{ message = $Message; tree = $treeRes.sha; parents = @($baseSha) }
$cf = Join-Path $work 'commit.json'
[IO.File]::WriteAllText($cf, ($cObj | ConvertTo-Json -Depth 4 -Compress), (New-Object System.Text.UTF8Encoding($false)))
$commitRes = gh api --method POST "repos/$Repo/git/commits" --input $cf | ConvertFrom-Json
if ($LASTEXITCODE -ne 0) { throw 'commit create failed' }
Write-Output "newCommit=$($commitRes.sha)"
$uObj = [ordered]@{ sha = $commitRes.sha; force = $false }
$uf = Join-Path $work 'ref.json'
[IO.File]::WriteAllText($uf, ($uObj | ConvertTo-Json -Compress), (New-Object System.Text.UTF8Encoding($false)))
$refRes = gh api --method PATCH "repos/$Repo/git/refs/heads/main" --input $uf | ConvertFrom-Json
Write-Output "refUpdated=$($refRes.object.sha)"
$manifest = [ordered]@{
  repo = $Repo; prefix = $Prefix; deliveryDir = $root
  baseCommit = $baseSha; baseTree = $baseTree; commit = $commitRes.sha; tree = $treeRes.sha; parent = $baseSha
  fileCount = $items.Count
  items = @($items | ForEach-Object { [ordered]@{ rel = $_.Rel; path = "$Prefix/$($_.Rel)"; local = $_.Local; size = $_.Size; sha256 = $_.Sha256; blob = $_.Sha } })
}
[IO.File]::WriteAllText($ManifestPath, ($manifest | ConvertTo-Json -Depth 6), (New-Object System.Text.UTF8Encoding($false)))
Write-Output "DONE commit=$($commitRes.sha) tree=$($treeRes.sha) files=$($items.Count)"