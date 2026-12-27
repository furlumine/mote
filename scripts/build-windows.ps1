param(
    [switch]$SkipSelfTest,
    [switch]$NoZip
)

$ErrorActionPreference = "Stop"
$root = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$distRoot = Join-Path $root "dist"
$stage = Join-Path $distRoot "Mote-Windows-x64"
$appFolder = Join-Path $stage "Mote"
$zipPath = Join-Path $distRoot "Mote-Windows-x64.zip"

function Assert-UnderRoot([string]$PathToCheck, [string]$ExpectedRoot) {
    $full = [System.IO.Path]::GetFullPath($PathToCheck)
    $rootFull = [System.IO.Path]::GetFullPath($ExpectedRoot).TrimEnd('\') + '\'
    if (-not $full.StartsWith($rootFull, [System.StringComparison]::OrdinalIgnoreCase)) {
        throw "拒绝操作预期目录之外的路径：$full"
    }
}

$cscCandidates = @(
    "C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe",
    "C:\Windows\Microsoft.NET\Framework\v4.0.30319\csc.exe"
)
$csc = $cscCandidates | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $csc) {
    throw "找不到 Windows 自带的 C# 编译器 csc.exe。请在 Windows 10/11 上运行这个构建脚本。"
}

$nodeCommand = Get-Command node -CommandType Application -ErrorAction SilentlyContinue |
    Where-Object { $_.Source -like "*.exe" } |
    Select-Object -First 1
if (-not $nodeCommand) {
    throw "找不到 node.exe。请先安装 Node.js 22 或更新版本，再重新运行构建脚本。"
}
$nodeExe = $nodeCommand.Source

$package = Get-Content (Join-Path $root "package.json") -Raw -Encoding UTF8 | ConvertFrom-Json
$version = $package.version

$icon = Join-Path $root "packaging\mote.ico"
$launcherSource = Join-Path $root "packaging\launcher\MoteLauncher.cs"
$launcherManifest = Join-Path $root "packaging\launcher\MoteLauncher.manifest"
$usageText = Join-Path $root "packaging\使用说明.txt"
foreach ($required in @($icon, $launcherSource, $launcherManifest, $usageText)) {
    if (-not (Test-Path $required)) { throw "缺少打包所需文件：$required" }
}

New-Item -ItemType Directory -Force -Path $distRoot | Out-Null
if (Test-Path $stage) {
    Assert-UnderRoot $stage $distRoot
    Remove-Item -LiteralPath $stage -Recurse -Force
}
New-Item -ItemType Directory -Force -Path $appFolder | Out-Null

$runtimeDir = Join-Path $appFolder "runtime"
$assetsDir = Join-Path $appFolder "assets"
$resourcesApp = Join-Path $appFolder "resources\app"
New-Item -ItemType Directory -Force -Path $runtimeDir, $assetsDir, $resourcesApp | Out-Null

Write-Host "1/5 复制内置 Node.js 运行时…"
Copy-Item -LiteralPath $nodeExe -Destination (Join-Path $runtimeDir "node.exe")

Write-Host "2/5 复制 Mote 程序和文档…"
foreach ($name in @("server", "public", "sdk", "docs")) {
    Copy-Item -LiteralPath (Join-Path $root $name) -Destination $resourcesApp -Recurse -Force
}
foreach ($name in @("README.md", "package.json", ".env.example")) {
    Copy-Item -LiteralPath (Join-Path $root $name) -Destination $resourcesApp -Force
}
Copy-Item -LiteralPath $icon -Destination (Join-Path $assetsDir "mote.ico") -Force
Copy-Item -LiteralPath $usageText -Destination (Join-Path $appFolder "使用说明.txt") -Force

$exePath = Join-Path $appFolder "Mote.exe"
Write-Host "3/5 编译 Windows 启动程序 Mote.exe…"
$cscArgs = @(
    "/nologo",
    "/target:winexe",
    "/optimize+",
    "/codepage:65001",
    "/win32icon:$icon",
    "/win32manifest:$launcherManifest",
    "/r:System.Windows.Forms.dll",
    "/r:System.Drawing.dll",
    "/out:$exePath",
    $launcherSource
)
& $csc @cscArgs
if ($LASTEXITCODE -ne 0 -or -not (Test-Path $exePath)) {
    throw "Mote.exe 编译失败（csc 退出码 $LASTEXITCODE）。"
}

if (-not $SkipSelfTest) {
    Write-Host "4/5 运行打包自检（真实启动内置服务并访问页面）…"
    $listener = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, 0)
    $listener.Start()
    $testPort = ([System.Net.IPEndPoint]$listener.LocalEndpoint).Port
    $listener.Stop()

    $testRoot = Join-Path $root ".tmp\package-selftest"
    if (Test-Path $testRoot) {
        Assert-UnderRoot $testRoot (Join-Path $root ".tmp")
        Remove-Item -LiteralPath $testRoot -Recurse -Force
    }
    $testData = Join-Path $testRoot "data"
    $testLogs = Join-Path $testRoot "logs"
    New-Item -ItemType Directory -Force -Path $testData, $testLogs | Out-Null

    $savedPort = $env:MOTE_PORT
    $savedData = $env:MOTE_DATA_DIR
    $savedLogDir = $env:MOTE_LOG_DIR
    try {
        $env:MOTE_PORT = [string]$testPort
        $env:MOTE_DATA_DIR = $testData
        $env:MOTE_LOG_DIR = $testLogs
        $process = Start-Process -FilePath $exePath -ArgumentList "--self-test" -PassThru -Wait
        if ($process.ExitCode -ne 0) {
            $logPath = Join-Path $testLogs "mote.log"
            if (Test-Path $logPath) {
                Write-Host "--- 自检日志 ---"
                Get-Content -LiteralPath $logPath -Tail 45
            }
            throw "打包自检失败（退出码 $($process.ExitCode)）。"
        }
    }
    finally {
        $env:MOTE_PORT = $savedPort
        $env:MOTE_DATA_DIR = $savedData
        $env:MOTE_LOG_DIR = $savedLogDir
        if (Test-Path $testRoot) {
            Assert-UnderRoot $testRoot (Join-Path $root ".tmp")
            Remove-Item -LiteralPath $testRoot -Recurse -Force -ErrorAction SilentlyContinue
        }
    }
}
else {
    Write-Host "4/5 已跳过打包自检。"
}

if (-not $NoZip) {
    Write-Host "5/5 压缩成便于复制和发送的 ZIP…"
    if (Test-Path $zipPath) {
        Assert-UnderRoot $zipPath $distRoot
        Remove-Item -LiteralPath $zipPath -Force
    }
    Compress-Archive -Path $appFolder -DestinationPath $zipPath -CompressionLevel Optimal
}
else {
    Write-Host "5/5 已跳过 ZIP 压缩。"
}

$exeInfo = Get-Item -LiteralPath $exePath
$nodeInfo = Get-Item -LiteralPath (Join-Path $runtimeDir "node.exe")
Write-Host ""
Write-Host "Mote $version Windows 便携版已生成。"
Write-Host "程序目录：$appFolder"
Write-Host "启动程序：$exePath（$([math]::Round($exeInfo.Length / 1KB)) KB）"
Write-Host "内置运行时：$($nodeInfo.VersionInfo.FileVersion)（$([math]::Round($nodeInfo.Length / 1MB)) MB）"
if (-not $NoZip) {
    $zipInfo = Get-Item -LiteralPath $zipPath
    Write-Host "压缩包：$zipPath（$([math]::Round($zipInfo.Length / 1MB, 1)) MB）"
    Write-Host "SHA256：$((Get-FileHash -LiteralPath $zipPath -Algorithm SHA256).Hash)"
}
