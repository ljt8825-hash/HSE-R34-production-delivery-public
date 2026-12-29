$env:PGPASSWORD=''
$bin='D:\PostgreSQL\17\bin'
$db='test_hse_sprint13_pc'
$exists = & "$bin\psql.exe" -h 127.0.0.1 -p 55432 -U postgres -tAc "SELECT 1 FROM pg_database WHERE datname='$db'"
if ($exists -ne '1') {
  & "$bin\createdb.exe" -h 127.0.0.1 -p 55432 -U postgres -T template0 $db
  Write-Output "createdb exit=$LASTEXITCODE"
} else {
  Write-Output "db already exists"
}
& "$bin\pg_restore.exe" -h 127.0.0.1 -p 55432 -U postgres -d $db --no-owner --no-privileges 'F:\hse-sprint12\evidence\wp-b-migration\test_hse_sprint12_mig_v2_after.dump'
Write-Output "restore exit=$LASTEXITCODE"
& "$bin\psql.exe" -h 127.0.0.1 -p 55432 -U postgres -d $db -tAc "SELECT count(*) FROM information_schema.tables WHERE table_schema='public'"
