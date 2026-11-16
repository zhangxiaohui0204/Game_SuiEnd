# P4-08：生成 Windows 发布包。
# 用法：pwsh scripts/package_windows.ps1 [-BuildDir build] [-OutDir dist] [-SkipSmoke]
param(
  [string]$BuildDir = "build",
  [string]$OutDir = "dist",
  [switch]$SkipSmoke,
  # 默认只分发一个 zip；需要发布页校验和时再加 -WithChecksum。
  [switch]$WithChecksum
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

# 发布目录常被玩家直接当运行目录使用（存档默认写在 exe 同级 saves/）。
# 旧存档先移到 stage 外，打包完成后再还原：发布包内必须保持干净的 saves/，
# 否则玩家的私人存档会被打进 zip 随包分发。
$PreservedSaves = $null
$ExistingSaves = Join-Path $Stage "saves"
if (Test-Path $ExistingSaves) {
  $PreservedSaves = Join-Path $OutPath (".preserve-saves-" + [guid]::NewGuid().ToString("N"))
  Copy-Item $ExistingSaves $PreservedSaves -Recurse -Force
  Write-Host "检测到已有发布目录：存档已暂存，打包后会还原到 $Stage\saves"
}

try {
  if (Test-Path $Stage) { Remove-Item -Recurse -Force $Stage }
  New-Item -ItemType Directory -Force -Path (Join-Path $Stage "web") | Out-Null
  New-Item -ItemType Directory -Force -Path (Join-Path $Stage "saves") | Out-Null

  Copy-Item $HostExe (Join-Path $Stage "sui-end-host.exe")
  Copy-Item (Join-Path $Web "*") (Join-Path $Stage "web") -Recurse -Force
  Copy-Item (Join-Path $Root "scripts/package_README.txt") (Join-Path $Stage "README.txt")
  # 升级迁移：玩家把新旧版本解压到同一层后，双击即可把旧 saves 复制过来。
  Copy-Item (Join-Path $Root "scripts/migrate_saves.ps1") (Join-Path $Stage "migrate-saves.ps1")
  Copy-Item (Join-Path $Root "scripts/migrate_saves.bat") (Join-Path $Stage "迁移存档.bat")
  # 玩家向文档（P5-05）：操作说明与故障排查随包分发
  New-Item -ItemType Directory -Force -Path (Join-Path $Stage "docs") | Out-Null
  Copy-Item (Join-Path $Root "docs/release/player-guide.md") (Join-Path $Stage "docs/player-guide.md")
  Copy-Item (Join-Path $Root "docs/release/troubleshooting.md") (Join-Path $Stage "docs/troubleshooting.md")
  Copy-Item (Join-Path $Root "docs/release/save-migration.md") (Join-Path $Stage "docs/save-migration.md")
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

  # 单文件分发：把版本与包内关键文件的校验和写进 BUILD_INFO.txt。
  $HostHash = (Get-FileHash -Algorithm SHA256 (Join-Path $Stage "sui-end-host.exe")).Hash.ToLowerInvariant()
  $IndexPath = Join-Path $Stage "web/index.html"
  $IndexHash =
    if (Test-Path $IndexPath) { (Get-FileHash -Algorithm SHA256 $IndexPath).Hash.ToLowerInvariant() } else { "" }
  $InfoLines = @(
    "project=sui-end",
    "version=$Version",
    "buildDate=$((Get-Date).ToUniversalTime().ToString('yyyy-MM-dd HH:mm:ss')) UTC",
    "hostSha256=$HostHash",
    "webIndexSha256=$IndexHash",
    "saveDir=Windows: %LOCALAPPDATA%\SuiEnd\saves; Linux: ~/.local/share/sui-end/saves; --portable/--saves override",
    "upgrade=stop game, extract package over old folder, start again; saves live outside the package and are kept"
  )
  $InfoLines | Set-Content -Encoding ascii (Join-Path $Stage "BUILD_INFO.txt")

  if (Test-Path $Archive) { Remove-Item -Force $Archive }
  # 不用 Compress-Archive：Windows PowerShell 5.1 写出的条目名是反斜杠（web\assets\x.js），
  # 不符合 ZIP 规范，Linux unzip 会解成一个名字里带反斜杠的文件。这里显式写正斜杠条目。
  Add-Type -AssemblyName System.IO.Compression
  Add-Type -AssemblyName System.IO.Compression.FileSystem
  $Zip = [System.IO.Compression.ZipFile]::Open($Archive, 'Create')
  try {
    Get-ChildItem -Path $Stage -Recurse -File | ForEach-Object {
      $Relative = $_.FullName.Substring($Stage.Length + 1).Replace('\', '/')
      [void][System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile(
        $Zip, $_.FullName, $Relative, 'Optimal')
    }
  } finally {
    $Zip.Dispose()
  }
  if ($WithChecksum) {
    $Hash = (Get-FileHash -Algorithm SHA256 $Archive).Hash.ToLowerInvariant()
    "$Hash  $StageName.zip" | Set-Content -Encoding ascii "$Archive.sha256"
  }
} finally {
  # 压缩后才还原：玩家存档只留在运行目录，不进发布包。
  # 放在 finally 里：打包中途失败时也要把存档放回，避免玩家启动游戏看到空槽。
  if ($null -ne $PreservedSaves -and (Test-Path $PreservedSaves)) {
    try {
      New-Item -ItemType Directory -Force -Path (Join-Path $Stage "saves") | Out-Null
      Copy-Item (Join-Path $PreservedSaves "*") (Join-Path $Stage "saves") -Recurse -Force
      Remove-Item -Recurse -Force $PreservedSaves
      Write-Host ("已还原玩家存档：" + (Join-Path $Stage "saves"))
    } catch {
      Write-Warning ("存档还原失败，暂存目录保留在：" + $PreservedSaves)
    }
  }
}

Write-Host "Windows 包：$Archive"
if ($WithChecksum) {
  Write-Host "校验和：$Archive.sha256"
} else {
  Write-Host "校验和：包内 BUILD_INFO.txt（未生成独立 .sha256）"
}
