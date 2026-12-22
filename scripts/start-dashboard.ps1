$ErrorActionPreference = 'Stop'
$ProjectRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
Set-Location $ProjectRoot

$port = 3000
if (-not [string]::IsNullOrWhiteSpace($env:PORT)) {
  $parsedPort = 0
  if ([int]::TryParse($env:PORT, [ref]$parsedPort) -and $parsedPort -ge 1 -and $parsedPort -le 65535) { $port = $parsedPort }
} elseif (Test-Path '.env') {
  foreach ($line in Get-Content '.env') {
    if ($line -match '^\s*PORT\s*=\s*([0-9]+)\s*$') { $port = [int]$matches[1]; break }
  }
}

$baseUrl = "http://127.0.0.1:$port"
$dashboardUrl = "$baseUrl/dashboard"
$healthUrl = "$baseUrl/api/health"
$healthy = $false
try {
  $response = Invoke-WebRequest -Uri $healthUrl -TimeoutSec 3 -UseBasicParsing
  $healthy = $response.StatusCode -eq 200
} catch {}

if (-not $healthy) {
  $serverBuild = 'dist/src/server.js'
  $needsBuild = -not (Test-Path $serverBuild)
  if (-not $needsBuild) {
    $buildTime = (Get-Item $serverBuild).LastWriteTimeUtc
    $sourceTimes = @(Get-ChildItem 'src' -Recurse -File -Include '*.ts','*.js' | ForEach-Object { $_.LastWriteTimeUtc })
    foreach ($inputFile in @('prisma/schema.prisma','package.json','tsconfig.json')) {
      if (Test-Path $inputFile) { $sourceTimes += (Get-Item $inputFile).LastWriteTimeUtc }
    }
    if ($sourceTimes.Count -gt 0 -and ($sourceTimes | Measure-Object -Maximum).Maximum -gt $buildTime) { $needsBuild = $true }
  }
  if ($needsBuild) {
    npm run build
    if ($LASTEXITCODE -ne 0) { throw 'Build falhou; dashboard não iniciado.' }
  }
  $logs = Join-Path $ProjectRoot 'logs'
  New-Item -ItemType Directory -Force -Path $logs | Out-Null
  $logSuffix = Get-Date -Format 'yyyyMMdd-HHmmss-fff'
  $serverOut = Join-Path $logs "dashboard-server.$logSuffix.out.log"
  $serverErr = Join-Path $logs "dashboard-server.$logSuffix.err.log"
  $npm = (Get-Command npm.cmd -ErrorAction Stop).Source
  Start-Process -FilePath $npm -ArgumentList @('run', 'start') -WorkingDirectory $ProjectRoot -WindowStyle Hidden -RedirectStandardOutput $serverOut -RedirectStandardError $serverErr | Out-Null

  for ($attempt = 0; $attempt -lt 40; $attempt++) {
    Start-Sleep -Milliseconds 750
    try {
      $response = Invoke-WebRequest -Uri $healthUrl -TimeoutSec 2 -UseBasicParsing
      if ($response.StatusCode -eq 200) { $healthy = $true; break }
    } catch {}
  }
}

if (-not $healthy) { throw "Backend não respondeu ao health check em $healthUrl. Consulte o log de erro mais recente em logs/." }
Start-Process $dashboardUrl
Write-Host "Dashboard aberto: $dashboardUrl"
