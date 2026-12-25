[CmdletBinding()]
param(
  [ValidateRange(1, 65535)]
  [int]$Port = 3000,
  [switch]$SkipBuild
)

$ErrorActionPreference = 'Stop'
$ProjectRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
Set-Location $ProjectRoot

function Stop-ChildProcess($Process) {
  if ($null -ne $Process -and -not $Process.HasExited) {
    Stop-Process -Id $Process.Id -Force -ErrorAction SilentlyContinue
  }
}

$serverProcess = $null
$tunnelProcess = $null
$oldNodeEnv = $env:NODE_ENV
$oldHost = $env:HOST
$oldPort = $env:PORT
$oldTunnelToken = $env:TUNNEL_TOKEN
$tunnelToken = $env:CLOUDFLARE_TUNNEL_TOKEN

try {
  if (-not (Test-Path '.env')) {
    throw 'Arquivo .env não encontrado. Configure as variáveis localmente antes de iniciar.'
  }
  if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    throw 'Node.js não encontrado no PATH.'
  }
  if (-not (Get-Command npm -ErrorAction SilentlyContinue)) {
    throw 'npm não encontrado no PATH.'
  }
  $cloudflared = Get-Command cloudflared -ErrorAction SilentlyContinue
  if (-not $cloudflared) {
    throw 'cloudflared não encontrado no PATH. Instale o cliente Cloudflare Tunnel antes de iniciar.'
  }
  if ([string]::IsNullOrWhiteSpace($tunnelToken)) {
    foreach ($line in Get-Content '.env') {
      if ($line -match '^\s*CLOUDFLARE_TUNNEL_TOKEN\s*=\s*(.*?)\s*$') {
        $tunnelToken = $matches[1].Trim().Trim('"').Trim("'")
      }
    }
  }
  if ([string]::IsNullOrWhiteSpace($tunnelToken)) {
    throw 'Defina CLOUDFLARE_TUNNEL_TOKEN no ambiente local usando o token de um Named Tunnel.'
  }
  if (-not (Test-Path 'node_modules')) {
    throw 'node_modules não existe. Execute npm ci primeiro.'
  }

  if (-not $SkipBuild) {
    Write-Host '[RB FACTORY] Gerando build de produção...' -ForegroundColor Cyan
    npm run build
    if ($LASTEXITCODE -ne 0) { throw 'Build falhou; servidor não será iniciado.' }
  }
  if (-not (Test-Path 'dist/src/server.js')) {
    throw 'dist/src/server.js não encontrado. O build precisa gerar o servidor.'
  }

  $env:NODE_ENV = 'production'
  $env:HOST = '127.0.0.1'
  $env:PORT = [string]$Port

  $logDir = Join-Path $ProjectRoot 'logs'
  New-Item -ItemType Directory -Force -Path $logDir | Out-Null
  $serverOut = Join-Path $logDir 'rb-factory-server.out.log'
  $serverErr = Join-Path $logDir 'rb-factory-server.err.log'
  $tunnelOut = Join-Path $logDir 'cloudflared.out.log'
  $tunnelErr = Join-Path $logDir 'cloudflared.err.log'

  Write-Host '[RB FACTORY] Iniciando backend em loopback...' -ForegroundColor Cyan
  $serverProcess = Start-Process -FilePath (Get-Command node).Source `
    -ArgumentList 'dist/src/server.js' -WorkingDirectory $ProjectRoot -PassThru -WindowStyle Hidden `
    -RedirectStandardOutput $serverOut -RedirectStandardError $serverErr

  $healthy = $false
  for ($attempt = 0; $attempt -lt 30; $attempt++) {
    Start-Sleep -Seconds 2
    if ($serverProcess.HasExited) {
      throw "Backend encerrou inesperadamente. Consulte $serverErr"
    }
    try {
      $response = Invoke-WebRequest -Uri "http://127.0.0.1:$Port/api/health" -TimeoutSec 3 -UseBasicParsing
      if ($response.StatusCode -eq 200) { $healthy = $true; break }
    } catch {}
  }
  if (-not $healthy) { throw "Health check local falhou na porta $Port. Consulte $serverErr" }

  Write-Host '[RB FACTORY] Health check local aprovado; iniciando Named Tunnel...' -ForegroundColor Green
  $env:TUNNEL_TOKEN = $tunnelToken
  $tunnelProcess = Start-Process -FilePath $cloudflared.Source `
    -ArgumentList @('tunnel', 'run', '--no-autoupdate') `
    -WorkingDirectory $ProjectRoot -PassThru -WindowStyle Hidden `
    -RedirectStandardOutput $tunnelOut -RedirectStandardError $tunnelErr

  Start-Sleep -Seconds 5
  if ($tunnelProcess.HasExited) {
    throw "Cloudflare Tunnel encerrou. Consulte $tunnelErr e valide o Named Tunnel no painel Cloudflare."
  }

  Write-Host '[RB FACTORY] Backend e processo do túnel iniciados.' -ForegroundColor Green
  Write-Host "Health local: http://127.0.0.1:$Port/api/health"
  Write-Host 'A URL pública depende do hostname configurado na rota do Named Tunnel.'
  Write-Host "Logs: $logDir"
  Write-Host 'Mantenha esta janela aberta. Pressione Ctrl+C para encerrar backend e túnel.'

  while (-not $serverProcess.HasExited -and -not $tunnelProcess.HasExited) {
    Start-Sleep -Seconds 3
  }
  if ($serverProcess.HasExited) { throw "Backend encerrou. Consulte $serverErr" }
  if ($tunnelProcess.HasExited) { throw "Cloudflare Tunnel encerrou. Consulte $tunnelErr" }
}
finally {
  Stop-ChildProcess $tunnelProcess
  Stop-ChildProcess $serverProcess
  $env:NODE_ENV = $oldNodeEnv
  $env:HOST = $oldHost
  $env:PORT = $oldPort
  $env:TUNNEL_TOKEN = $oldTunnelToken
}
