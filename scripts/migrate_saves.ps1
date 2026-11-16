# 存档迁移工具：把旧版本发布目录里的 saves 复制到当前版本。
# 只复制、不删除；覆盖前会先备份当前 saves 里的同名文件。
# 用法：双击「迁移存档.bat」，或
#   powershell -NoProfile -ExecutionPolicy Bypass -File migrate-saves.ps1 [-Source <旧包目录>]
param(
  [string]$Source = "",
  [switch]$Portable
)

$ErrorActionPreference = "Stop"
try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch {}

$Root = Split-Path -Parent $PSCommandPath
$Target =
  if ($Portable) {
    Join-Path $Root "saves"
  } else {
    Join-Path ([Environment]::GetFolderPath("LocalApplicationData")) "SuiEnd\saves"
  }
if ([string]::IsNullOrWhiteSpace($Target)) {
  $Target = Join-Path $Root "saves"
}
New-Item -ItemType Directory -Force -Path $Target | Out-Null

Write-Host ""
Write-Host "隋末·天下 存档迁移（备用工具）"
Write-Host "--------------------"
Write-Host "目标：$Target"

$Candidates = @()
if ($Source -ne "") {
  $Resolved = Resolve-Path $Source -ErrorAction SilentlyContinue
  if ($null -eq $Resolved) {
    throw "找不到指定目录：$Source"
  }
  $Candidates = @(Get-Item $Resolved)
} else {
  $Parent = Split-Path -Parent $Root
  $Candidates = @(
    Get-ChildItem -Path $Parent -Directory -ErrorAction SilentlyContinue |
      Where-Object { $_.Name -like "sui-end-*-windows-x64" -and $_.FullName -ne $Root }
  )
}

$Found = @()
foreach ($Dir in $Candidates) {
  $Saves = Join-Path $Dir.FullName "saves"
  if (-not (Test-Path $Saves)) { continue }
  $Slots = @(Get-ChildItem -Path $Saves -File -Filter "slot*.json" -ErrorAction SilentlyContinue)
  if ($Slots.Count -eq 0) { continue }
  $Latest = ($Slots | Sort-Object LastWriteTime -Descending | Select-Object -First 1).LastWriteTime
  $Found += [pscustomobject]@{
    Dir    = $Dir.FullName
    Saves  = $Saves
    Slots  = $Slots.Count
    Latest = $Latest
  }
}

if ($Found.Count -eq 0) {
  Write-Host "没有找到可迁移的旧存档。"
  Write-Host "请确认旧版本与本版本解压在同一层目录下（都包含 sui-end-*-windows-x64）。"
  Write-Host "也可以手动把旧包的 saves 文件夹复制到本目录。"
  exit 1
}

foreach ($Item in $Found) {
  Write-Host ("发现：{0}（{1} 个文件，最后修改 {2:yyyy-MM-dd HH:mm}）" -f $Item.Dir, $Item.Slots, $Item.Latest)
}

$Best = $Found | Sort-Object Latest -Descending | Select-Object -First 1
$Stamp = Get-Date -Format "yyyyMMdd-HHmmss"
$Existing = @(Get-ChildItem -Path $Target -File -Filter "slot*" -ErrorAction SilentlyContinue)
if ($Existing.Count -gt 0) {
  $Backup = Join-Path $Target "backup-$Stamp"
  New-Item -ItemType Directory -Force -Path $Backup | Out-Null
  Copy-Item -Path (Join-Path $Target "slot*") -Destination $Backup -Force
  Write-Host "当前 saves 已有存档，覆盖前已备份到：$Backup"
}

Copy-Item -Path (Join-Path $Best.Saves "slot*") -Destination $Target -Force
$Copied = @(Get-ChildItem -Path $Target -File -Filter "slot*")
Write-Host ""
Write-Host ("完成：已从 {0} 复制存档，当前 saves 共 {1} 个文件。" -f $Best.Dir, $Copied.Count)
Write-Host "启动 sui-end-host.exe，即可在选槽界面看到旧存档。"
