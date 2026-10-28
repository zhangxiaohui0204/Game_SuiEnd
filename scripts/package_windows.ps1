# P4-08：生成 Windows 发布包。
# 用法：pwsh scripts/package_windows.ps1 [-BuildDir build] [-OutDir dist] [-SkipSmoke]
param(
  [string]$BuildDir = "build",
  [string]$OutDir = "dist",
  [switch]$SkipSmoke
)

$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
$BuildPath = [System.IO.Path]::GetFullPath((Join-Path (Get-Location) $BuildDir))
$OutPath = [System.IO.Path]::GetFullPath((Join-Path (Get-Location) $OutDir))
$Version = (Select-String -Path (Join-Path $Root "CMakeLists.txt") `
    -Pattern '^project\(sui_end VERSION ([0-9][0-9.]*)' | Select-Object -First 1).Matches.Groups[1].Value
if ([string]::IsNullOrWhiteSpace($Version)) {
  throw "无法从 CMakeLists.txt 读取版本号"
}

$HostCandidates = @(
  (Join-Path $BuildPath "host/Release/sui-end-host.exe"),
  (Join-Path $BuildPath "host/sui-end-host.exe")
)
$HostExe = $HostCandidates | Where-Object { Test-Path $_ } | Select-Object -First 1
if ([string]::IsNullOrWhiteSpace($HostExe)) {
  throw "找不到 sui-end-host.exe；请先运行 cmake --build build --config Release"
}
$Web = Join-Path $Root "web/dist"
if (-not (Test-Path (Join-Path $Web "index.html"))) {
  throw "缺少 web/dist/index.html；请先运行 cd web && npm ci && npm run build"
}

$StageName = "sui-end-$Version-windows-x64"
$Stage = Join-Path $OutPath $StageName
$Archive = Join-Path $OutPath "$StageName.zip"
New-Item -ItemType Directory -Force -Path $OutPath | Out-Null
if (Test-Path $Stage) { Remove-Item -Recurse -Force $Stage }
New-Item -ItemType Directory -Force -Path (Join-Path $Stage "web") | Out-Null
New-Item -ItemType Directory -Force -Path (Join-Path $Stage "saves") | Out-Null

Copy-Item $HostExe (Join-Path $Stage "sui-end-host.exe")
Copy-Item (Join-Path $Web "*") (Join-Path $Stage "web") -Recurse -Force
Copy-Item (Join-Path $Root "scripts/package_README.txt") (Join-Path $Stage "README.txt")
New-Item -ItemType File -Force -Path (Join-Path $Stage "saves/.keep") | Out-Null

if (-not $SkipSmoke) {
  Write-Host "运行 Windows 发布包冒烟测试 ..."
  $Port = 18082
  $TempSaves = Join-Path ([System.IO.Path]::GetTempPath()) ("sui-end-saves-" + [guid]::NewGuid())
  New-Item -ItemType Directory -Force -Path $TempSaves | Out-Null
  $Process = Start-Process -FilePath (Join-Path $Stage "sui-end-host.exe") `
    -ArgumentList '--no-browser', '--port', "$Port", '--saves', $TempSaves -PassThru
  try {
    $ok = $false
    for ($i = 0; $i -lt 30; $i++) {
      try {
        $health = Invoke-RestMethod -Uri "http://127.0.0.1:$Port/api/health" -TimeoutSec 1
        if ($health.app -eq 'sui-end' -and $health.status -eq 'ok') { $ok = $true; break }
      } catch {
        Start-Sleep -Milliseconds 200
      }
    }
    if (-not $ok) { throw "发布包 /api/health 未通过" }
    $index = Invoke-WebRequest -Uri "http://127.0.0.1:$Port/" -UseBasicParsing -TimeoutSec 2
    if ($index.Content -notmatch 'id="root"') { throw "发布包首页未加载" }
  } finally {
    Stop-Process -Id $Process.Id -ErrorAction SilentlyContinue
    Remove-Item -Recurse -Force $TempSaves -ErrorAction SilentlyContinue
    Remove-Item -Recurse -Force (Join-Path $Stage "logs") -ErrorAction SilentlyContinue
  }
}

if (Test-Path $Archive) { Remove-Item -Force $Archive }
Compress-Archive -Path (Join-Path $Stage "*") -DestinationPath $Archive -CompressionLevel Optimal
$Hash = (Get-FileHash -Algorithm SHA256 $Archive).Hash.ToLowerInvariant()
"$Hash  $StageName.zip" | Set-Content -Encoding ascii "$Archive.sha256"

Write-Host "Windows 包：$Archive"
Write-Host "校验和：$Archive.sha256"
