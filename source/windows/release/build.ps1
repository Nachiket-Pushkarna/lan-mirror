$ErrorActionPreference = 'Stop'
$project = (Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
$package = Get-Content -LiteralPath (Join-Path $project 'package.json') -Raw | ConvertFrom-Json
$releaseName = "LAN-Mirror-$($package.version)-win-x64"
$dist = Join-Path $project 'dist'
$stage = Join-Path $env:TEMP ("LanMirrorRelease-" + [Guid]::NewGuid().ToString('N'))
$release = Join-Path $stage $releaseName
$app = Join-Path $release 'app'
$runtime = Join-Path $release 'runtime'
$source = Join-Path $release 'source'
$notices = Join-Path $release 'notices'
$node = (Get-Command node.exe).Source
$nodeVersion = & $node -p 'process.version'
if ((& $node -p 'process.arch') -ne 'x64') { throw 'Build the kit with official x64 Node.js.' }
$nodeChecksums = (Invoke-WebRequest -UseBasicParsing "https://nodejs.org/dist/$nodeVersion/SHASUMS256.txt").Content
$checksum = ($nodeChecksums -split '\r?\n') | Where-Object { $_ -match '^[0-9a-f]{64}\s+win-x64/node\.exe$' }
if (!$checksum -or (($checksum -split '\s+')[0] -ne (Get-FileHash -LiteralPath $node).Hash)) {
    throw 'The installed Node executable did not match the official x64 release.'
}

New-Item -ItemType Directory -Force -Path $dist,$app,$notices,(Join-Path $runtime 'node'),
    (Join-Path $runtime 'receiver'),(Join-Path $runtime 'input'),(Join-Path $source 'uxplay') | Out-Null
try {
    foreach ($file in 'Start LAN Mirror.cmd', 'Start LAN Mirror with QR.cmd', 'Start-LanMirror.ps1', 'Setup-Runtime.ps1') {
        Copy-Item -LiteralPath (Join-Path $PSScriptRoot $file) -Destination $release
    }
    Copy-Item -LiteralPath (Join-Path $project 'README.md') -Destination $release
    Copy-Item -LiteralPath (Join-Path $project 'src') -Destination $app -Recurse
    Copy-Item -LiteralPath (Join-Path $project 'package.json'),(Join-Path $project 'package-lock.json') -Destination $app
    & npm.cmd ci --omit=dev --ignore-scripts --prefix $app
    if ($LASTEXITCODE -ne 0) { throw 'Could not install the pinned production dependencies.' }
    Copy-Item -LiteralPath $node -Destination (Join-Path $runtime 'node')
    Copy-Item -LiteralPath (Join-Path (Split-Path $node) 'LICENSE') -Destination (Join-Path $notices 'Node-LICENSE.txt')

    $rendererBuild = Join-Path $project 'windows/renderer/build.ps1'
    & $rendererBuild
    $uxplay = Join-Path $env:LOCALAPPDATA 'UxPlay'
    Copy-Item -LiteralPath (Join-Path $uxplay 'msys64/ucrt64/bin/uxplay-lan-mirror.exe') -Destination (Join-Path $runtime 'receiver')
    $commit = git -C (Join-Path $uxplay 'lan-mirror-renderer-source') rev-parse HEAD
    if ($LASTEXITCODE -ne 0) { throw 'Could not resolve the UxPlay source revision.' }
    $archive = Join-Path $stage 'uxplay-source.tar'
    $uxSource = Join-Path $source 'uxplay'
    git -C (Join-Path $uxplay 'source') archive --format=tar -o $archive $commit
    if ($LASTEXITCODE -ne 0) { throw 'Could not archive the UxPlay source.' }
    & tar.exe -xf $archive -C $uxSource
    if ($LASTEXITCODE -ne 0) { throw 'Could not extract the UxPlay source.' }
    foreach ($file in 'video_renderer.c', 'lan_mirror_navigation.h', 'lan_mirror_touch.h') {
        Copy-Item -LiteralPath (Join-Path $uxplay "lan-mirror-renderer-source/renderers/$file") -Destination (Join-Path $uxSource 'renderers')
    }
    Copy-Item -LiteralPath (Join-Path $project 'windows/renderer/build.sh') -Destination (Join-Path $uxSource 'build-windows.sh')
    Copy-Item -LiteralPath (Join-Path $uxSource 'LICENSE') -Destination (Join-Path $notices 'UxPlay-GPL-3.0.txt')
    $commit | Set-Content -LiteralPath (Join-Path $uxSource 'UPSTREAM-REVISION.txt')

    & (Join-Path $project 'windows/input/build.ps1') -OutputDirectory (Join-Path $runtime 'input') -ReleasePackage
    $helperSource = Join-Path $source 'input'
    $bleSource = Join-Path $source 'BleHid.Core'
    New-Item -ItemType Directory -Force -Path $helperSource,$bleSource | Out-Null
    Get-ChildItem -LiteralPath (Join-Path $project 'windows/input') -File |
        Copy-Item -Destination $helperSource
    $sdkCache = Join-Path $env:LOCALAPPDATA 'LanMirrorBuild'
    Get-ChildItem -LiteralPath (Join-Path $sdkCache 'absolute-input/BleHid.Core') -File |
        Copy-Item -Destination $bleSource
    Copy-Item -LiteralPath (Join-Path $runtime 'input/BLE-HID-LICENSE.txt') -Destination $bleSource
    $dotnetRoot = Join-Path $sdkCache 'dotnet'
    if (!(Test-Path -LiteralPath (Join-Path $dotnetRoot 'LICENSE.txt'))) {
        $dotnetRoot = Split-Path (Get-Command dotnet.exe).Source
    }
    Copy-Item -LiteralPath (Join-Path $dotnetRoot 'LICENSE.txt') -Destination (Join-Path $notices 'Dotnet-LICENSE.txt')
    Copy-Item -LiteralPath (Join-Path $dotnetRoot 'ThirdPartyNotices.txt') -Destination (Join-Path $notices 'Dotnet-ThirdPartyNotices.txt')

    $zip = Join-Path $dist "$releaseName.zip"
    $zipStage = Join-Path $dist "$releaseName.pending.zip"
    & tar.exe -a -cf $zipStage -C $stage $releaseName
    if ($LASTEXITCODE -ne 0) { throw 'Could not create the release ZIP.' }
    Move-Item -LiteralPath $zipStage -Destination $zip -Force
    $hash = (Get-FileHash -LiteralPath $zip).Hash.ToLowerInvariant()
    "$hash  $releaseName.zip" | Set-Content -LiteralPath "$zip.sha256"
    Write-Host "Release kit created at $zip"
} finally {
    # The staging path is generated under TEMP and contains only this build.
    $base = [IO.Path]::GetFullPath($env:TEMP).TrimEnd('\', '/') + [IO.Path]::DirectorySeparatorChar
    if ([IO.Path]::GetFullPath($stage).StartsWith($base, [StringComparison]::OrdinalIgnoreCase) -and
        (Split-Path $stage -Leaf) -match '^LanMirrorRelease-[a-f0-9]{32}$' -and
        (Test-Path -LiteralPath $stage)) {
        Remove-Item -LiteralPath $stage -Force -Recurse
    }
}
