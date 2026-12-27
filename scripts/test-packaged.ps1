param(
    [string]$PackageDir,
    [int]$Port = 0,
    [switch]$Silent
)

$ErrorActionPreference = "Stop"
$root = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
if (-not $PackageDir) {
    $PackageDir = Join-Path $root "dist\Mote-Windows-x64\Mote"
}
$packageDir = (Resolve-Path -LiteralPath $PackageDir).Path
$exe = Join-Path $packageDir "Mote.exe"
if (-not (Test-Path -LiteralPath $exe)) {
    throw "Mote.exe not found at $exe. Run scripts/build-windows.ps1 first."
}

if ($Port -eq 0) {
    $listener = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, 0)
    $listener.Start()
    $Port = ([System.Net.IPEndPoint]$listener.LocalEndpoint).Port
    $listener.Stop()
}

$testLeaf = if ($Silent) { "silent-smoke" } else { "packaged-smoke" }
$testRoot = Join-Path $root ".tmp\$testLeaf"
$tmpRootFull = [System.IO.Path]::GetFullPath((Join-Path $root ".tmp")).TrimEnd('\') + '\'
if (-not [System.IO.Path]::GetFullPath($testRoot).StartsWith($tmpRootFull, [System.StringComparison]::OrdinalIgnoreCase)) {
    throw "Refusing to use a test folder outside .tmp"
}
if (Test-Path -LiteralPath $testRoot) {
    Remove-Item -LiteralPath $testRoot -Recurse -Force
}
$dataDir = Join-Path $testRoot "data"
$logDir = Join-Path $testRoot "logs"
New-Item -ItemType Directory -Force -Path $dataDir, $logDir | Out-Null

$savedPort = $env:MOTE_PORT
$savedData = $env:MOTE_DATA_DIR
$savedLogDir = $env:MOTE_LOG_DIR
$launcher = $null
$passed = $false
try {
    $env:MOTE_PORT = [string]$Port
    $env:MOTE_DATA_DIR = $dataDir
    $env:MOTE_LOG_DIR = $logDir

    if ($Silent) {
        $launcher = Start-Process -FilePath $exe -ArgumentList "--silent" -PassThru
    }
    else {
        $launcher = Start-Process -FilePath $exe -ArgumentList "--no-browser", "--start-hidden" -PassThru
    }
    if (-not $launcher) { throw "The packaged launcher did not remain running." }

    $health = $null
    for ($attempt = 0; $attempt -lt 120; $attempt++) {
        try {
            $health = Invoke-RestMethod -Uri "http://127.0.0.1:$Port/api/v1/health" -TimeoutSec 1
            if ($health.ok -and $health.service -eq "Mote Render Service") { break }
        }
        catch { }
        Start-Sleep -Milliseconds 180
    }
    if (-not $health -or -not $health.ok) { throw "Packaged server did not become healthy." }

    $studio = (Invoke-WebRequest -Uri "http://127.0.0.1:$Port/studio" -UseBasicParsing -TimeoutSec 5).Content
    if ($studio -notmatch "Mote · 粒子工作台") { throw "Packaged studio page did not load correctly." }

    $body = @{
        title = "Packaged smoke test"
        source = @{ kind = "text"; text = "Packaged" }
        effect = @{ count = 800 }
    } | ConvertTo-Json -Depth 6
    $created = Invoke-RestMethod -Method Post -Uri "http://127.0.0.1:$Port/api/v1/scenes" `
        -ContentType "application/json" -Body $body -TimeoutSec 5
    if (-not $created.scene.embedUrl.StartsWith("http://127.0.0.1:$Port/embed/sc_")) {
        throw "Scene creation did not return the expected embed URL."
    }

    Start-Sleep -Milliseconds 700
    $second = Start-Process -FilePath $exe -ArgumentList "--no-browser" -PassThru -Wait
    if ($second.ExitCode -ne 0) { throw "Second launcher invocation returned $($second.ExitCode)." }
    Start-Sleep -Milliseconds 900

    $logPath = Join-Path $logDir "mote.log"
    if (-not (Test-Path -LiteralPath $logPath)) { throw "Launcher log was not created." }
    $logText = Get-Content -LiteralPath $logPath -Raw -Encoding UTF8
    if ($Silent) {
        if ($logText -notmatch "Silent start: tray, browser, and notifications suppressed\.") {
            throw "The --silent flag did not enter silent startup."
        }
        if ($logText -match "Tray icon hidden by the user") {
            throw "Silent startup should not create and hide a tray icon."
        }
    }
    else {
        if ($logText -notmatch "Tray icon hidden by the user\. Service remains running\.") {
            throw "The --start-hidden flag did not hide the tray icon."
        }
    }
    if ($logText -notmatch "Tray icon restored because Mote\.exe was opened again\.") {
        throw "A second Mote.exe launch did not restore the tray icon."
    }
    $starts = [regex]::Matches($logText, "Server process started\. pid=").Count
    if ($starts -ne 1) { throw "Expected exactly one server start, found $starts." }

    $healthAfter = Invoke-RestMethod -Uri "http://127.0.0.1:$Port/api/v1/health" -TimeoutSec 3
    if (-not $healthAfter.ok) { throw "Server was not healthy after restoring the tray icon." }

    $passed = $true
    Write-Host "Packaged smoke test passed on port $Port."
    if ($Silent) {
        Write-Host "Verified: silent startup, bundled server, API, scene creation, restore on second launch, single server."
    }
    else {
        Write-Host "Verified: bundled server, API, scene creation, hidden tray, restore, single server."
    }
}
finally {
    if ($launcher -and -not $launcher.HasExited) {
        & taskkill /PID $launcher.Id /T /F | Out-Null
    }
    Start-Sleep -Milliseconds 350
    $env:MOTE_PORT = $savedPort
    $env:MOTE_DATA_DIR = $savedData
    $env:MOTE_LOG_DIR = $savedLogDir
    if ($passed -and (Test-Path -LiteralPath $testRoot)) {
        Remove-Item -LiteralPath $testRoot -Recurse -Force
    }
}

$stillListening = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue
if ($stillListening) {
    throw "Port $Port was not released after the packaged smoke test."
}
