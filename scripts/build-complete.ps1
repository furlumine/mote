param(
    [switch]$NoZip
)

$ErrorActionPreference = "Stop"
$root = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$dist = Join-Path $root "dist"
$packageInfo = Get-Content -LiteralPath (Join-Path $root "package.json") -Raw | ConvertFrom-Json
$version = [string]$packageInfo.version
if ([string]::IsNullOrWhiteSpace($version)) {
    throw "package.json is missing a version."
}
$complete = Join-Path $dist "Mote-$version"
$zipPath = Join-Path $dist "Mote-$version.zip"
$appSource = Join-Path $dist "Mote-Windows-x64\Mote"
$distFull = [System.IO.Path]::GetFullPath($dist).TrimEnd('\') + '\'

function Assert-InDist([string]$PathToCheck) {
    $full = [System.IO.Path]::GetFullPath($PathToCheck)
    if (-not $full.StartsWith($distFull, [System.StringComparison]::OrdinalIgnoreCase)) {
        throw "Refusing to operate outside dist: $full"
    }
}

if (-not (Test-Path -LiteralPath (Join-Path $appSource "Mote.exe"))) {
    throw "The Windows app build is missing. Run scripts/build-windows.ps1 first."
}
if (-not (Test-Path -LiteralPath (Join-Path $root "sdk\embed\mote-embed.js"))) {
    throw "The embeddable bundle is missing. Run npm run build:embed first."
}
if (-not (Test-Path -LiteralPath (Join-Path $root "packaging\START-HERE.md"))) {
    throw "packaging/START-HERE.md is missing."
}

if (Test-Path -LiteralPath $complete) {
    Assert-InDist $complete
    Remove-Item -LiteralPath $complete -Recurse -Force
}
New-Item -ItemType Directory -Force -Path $complete | Out-Null

Write-Host "1/4 Copying the ready-to-run Windows app..."
Copy-Item -LiteralPath $appSource -Destination (Join-Path $complete "App-Windows") -Recurse -Force

Write-Host "2/4 Copying the embeddable renderer and examples..."
Copy-Item -LiteralPath (Join-Path $root "sdk") -Destination (Join-Path $complete "Embed") -Recurse -Force

Write-Host "3/4 Copying the source repository (without personal data or caches)..."
$sourceDir = Join-Path $complete "Source"
New-Item -ItemType Directory -Force -Path $sourceDir | Out-Null
foreach ($name in @("server", "public", "sdk", "scripts", "tests", "packaging", "docs")) {
    Copy-Item -LiteralPath (Join-Path $root $name) -Destination (Join-Path $sourceDir $name) -Recurse -Force
}
foreach ($name in @("README.md", "package.json", "package-lock.json", ".env.example", ".gitignore")) {
    Copy-Item -LiteralPath (Join-Path $root $name) -Destination (Join-Path $sourceDir $name) -Force
}
Copy-Item -LiteralPath (Join-Path $root "packaging\START-HERE.md") -Destination (Join-Path $complete "START-HERE.md") -Force

if (-not $NoZip) {
    Write-Host "4/4 Creating Mote-$version.zip..."
    if (Test-Path -LiteralPath $zipPath) {
        Assert-InDist $zipPath
        Remove-Item -LiteralPath $zipPath -Force
    }
    Compress-Archive -Path $complete -DestinationPath $zipPath -CompressionLevel Optimal
} else {
    Write-Host "4/4 Skipped ZIP creation."
}

$folderInfo = Get-ChildItem -LiteralPath $complete -Recurse -File | Measure-Object -Property Length -Sum
Write-Host ""
Write-Host "Complete package created:"
Write-Host "  Folder: $complete"
Write-Host "  Files:  $($folderInfo.Count) files, $([math]::Round($folderInfo.Sum / 1MB, 1)) MB"
if (-not $NoZip) {
    $zipInfo = Get-Item -LiteralPath $zipPath
    Write-Host "  ZIP:    $zipPath ($([math]::Round($zipInfo.Length / 1MB, 1)) MB)"
}
