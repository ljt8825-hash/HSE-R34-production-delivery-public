#Requires -Version 7.0
# 可重复执行测试：全量单元 Jest、定向 PG 集成、Worker PG 运行时专项、前端构建（可选）。
param([switch]$SkipFrontend)
. "$PSScriptRoot\_common.ps1"
Assert-IsolatedTarget
Start-IsolatedPg
Set-PgEnv
$env:NODE_ENV='test'; $env:ALLOW_INTEGRATION_TESTS='true'
Push-Location $Paths.Server
try {
  $log1=Join-Path $Paths.Logs 'jest-full.log'
  & npm.cmd test -- --runInBand *> $log1; if($LASTEXITCODE -ne 0){ throw "Jest 全量失败 exit=$LASTEXITCODE 见 $log1" }
  $log2=Join-Path $Paths.Logs 'pg-integration-targeted.log'
  & npx.cmd jest --config jest.integration.config.js --runInBand --runTestsByPath __tests__/sprint05-pg-outbox-chain.test.js __tests__/external-record-map-concurrency.integration.test.js *> $log2; if($LASTEXITCODE -ne 0){ throw "定向 PG 集成失败 exit=$LASTEXITCODE 见 $log2" }
  $log3=Join-Path $Paths.Logs 'worker-runtime-pg-test.log'
  & npx.cmd jest --config jest.r03-pg.config.js --runInBand --runTestsByPath __tests__/r03-pg/r04-t0b-pkg2-outbox-runtime.test.js *> $log3; if($LASTEXITCODE -ne 0){ throw "Worker PG 运行时专项失败 exit=$LASTEXITCODE 见 $log3" }
  "OK: server test logs => $log1 ; $log2 ; $log3"
} finally { Pop-Location }
if(-not $SkipFrontend){
  Push-Location $Paths.Frontend
  try {
    $log4=Join-Path $Paths.Logs 'frontend-build.log'
    & pnpm.cmd --filter @vben/web-naive build *> $log4; if($LASTEXITCODE -ne 0){ throw "前端构建失败 exit=$LASTEXITCODE 见 $log4" }
    "OK: frontend build log => $log4"
  } finally { Pop-Location }
}
