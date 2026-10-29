<#
  清理编译与发布产物，把工作区还原成"只有源码"的状态。

  默认删除（编译/发布产物）：
    build/           CMake 构建树（含解包的 CivetWeb）
    web/dist/        前端构建产物
    dist/            发布包 zip/tar.gz 与校验和
    web/sim-output/  平衡模拟的 metrics.json / games.csv

  可选：
    -All            连 web/node_modules 一起删（重新构建前需 npm ci，需要联网）
    -IncludeGraph   连 graphify-out 一起删（图谱与抽取缓存，重建会变慢）
    -DryRun         只列出将要删除的内容与体积，不实际删除

  永不删除：lib/*.tar.gz（第三方源码包，受版本控制）、.git、docs、src

  用法：
    powershell -ExecutionPolicy Bypass -File scripts\clean.ps1 -DryRun
    powershell -ExecutionPolicy Bypass -File scripts\clean.ps1
    powershell -ExecutionPolicy Bypass -File scripts\clean.ps1 -All -IncludeGraph
#>
[CmdletBinding()]
param(
  [switch]$All,
  [switch]$IncludeGraph,
  [switch]$DryRun
)

$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $PSScriptRoot
if (-not (Test-Path (Join-Path $Root 'CMakeLists.txt'))) {
  throw "未找到工程根目录（$Root），请在仓库内的 scripts/ 下运行本脚本"
}

$Targets = @('build', 'web\dist', 'dist', 'web\sim-output')
if ($All) { $Targets += 'web\node_modules' }
if ($IncludeGraph) { $Targets += 'graphify-out' }

Write-Host ''
Write-Host "工程根目录：$Root" -ForegroundColor Cyan
if ($DryRun) { Write-Host '模式：预演（不会真的删除）' -ForegroundColor Yellow }
Write-Host ''

$FreedBytes = 0.0
foreach ($Rel in $Targets) {
  $Full = Join-Path $Root $Rel
  if (-not (Test-Path -LiteralPath $Full)) {
    Write-Host ('  跳过（不存在）：{0}' -f $Rel) -ForegroundColor DarkGray
    continue
  }

  # 安全闸：只允许删除仓库根目录内部的路径
  $Resolved = (Resolve-Path -LiteralPath $Full).Path
  if (-not $Resolved.StartsWith($Root, [System.StringComparison]::OrdinalIgnoreCase)) {
    throw "拒绝删除仓库外的路径：$Resolved"
  }

  $Sum = (Get-ChildItem -LiteralPath $Full -Recurse -File -ErrorAction SilentlyContinue |
          Measure-Object -Property Length -Sum).Sum
  if ($null -eq $Sum) { $Sum = 0 }

  if ($DryRun) {
    Write-Host ('  将删除：{0}（{1:N1} MB）' -f $Rel, ($Sum / 1MB)) -ForegroundColor Yellow
  } else {
    Remove-Item -LiteralPath $Full -Recurse -Force
    Write-Host ('  已删除：{0}（{1:N1} MB）' -f $Rel, ($Sum / 1MB)) -ForegroundColor Green
  }
  $FreedBytes += $Sum
}

Write-Host ''
$Verb = if ($DryRun) { '可释放' } else { '已释放' }
Write-Host ('{0} {1:N1} MB' -f $Verb, ($FreedBytes / 1MB)) -ForegroundColor Cyan

$RemainBytes = (Get-ChildItem -LiteralPath $Root -Recurse -File -ErrorAction SilentlyContinue |
                Measure-Object -Property Length -Sum).Sum
if ($null -eq $RemainBytes) { $RemainBytes = 0 }
Write-Host ('当前占用：{0:N1} MB' -f ($RemainBytes / 1MB)) -ForegroundColor Cyan

Write-Host ''
if (-not $DryRun) {
  Write-Host '恢复构建：' -ForegroundColor Cyan
  if (Test-Path (Join-Path $Root 'web\node_modules')) {
    Write-Host '  cd web; npm run build; cd ..'
  } else {
    Write-Host '  cd web; npm ci; npm run build; cd ..'
  }
  Write-Host '  $env:Path = "$env:LOCALAPPDATA\mingw64\bin;$env:APPDATA\Python\Python313\Scripts;" + $env:Path'
  Write-Host '  python -m cmake -S . -B build -G Ninja -DCMAKE_BUILD_TYPE=Release'
  Write-Host '  python -m cmake --build build'
}

exit 0
