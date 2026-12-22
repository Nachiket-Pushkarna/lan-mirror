param([Parameter(Mandatory)][string] $RuntimeDirectory)

$ErrorActionPreference = 'Stop'
$archiveUrl = 'https://github.com/msys2/msys2-installer/releases/download/2026-12-16/msys2-base-x86_64-20261216.tar.xz'
$archiveHash = '4fc0648206189b7a97146dcd52ab305e26f64475910d7933f2e905d3d5c2b702'
$msys = Join-Path $RuntimeDirectory 'msys64'
$bash = Join-Path $msys 'usr/bin/bash.exe'
$bin = Join-Path $msys 'ucrt64/bin'
$packages = @(
    'mingw-w64-ucrt-x86_64-gcc-libs',
    'mingw-w64-ucrt-x86_64-gstreamer',
    'mingw-w64-ucrt-x86_64-gst-plugins-base',
    'mingw-w64-ucrt-x86_64-gst-plugins-good',
    'mingw-w64-ucrt-x86_64-gst-plugins-bad',
    'mingw-w64-ucrt-x86_64-gst-libav',
    'mingw-w64-ucrt-x86_64-libplist',
    'mingw-w64-ucrt-x86_64-openssl'
)

New-Item -ItemType Directory -Force -Path $RuntimeDirectory | Out-Null
$lock = [IO.File]::Open((Join-Path $RuntimeDirectory 'setup.lock'), 'OpenOrCreate', 'ReadWrite', 'None')
try {
    if (-not (Test-Path -LiteralPath $bash)) {
        $archive = Join-Path $RuntimeDirectory 'msys2-base-20261216.tar.xz'
        if (-not (Test-Path -LiteralPath $archive) -or (Get-FileHash -LiteralPath $archive).Hash -ne $archiveHash) {
            Write-Host 'Downloading the verified MSYS2 runtime archive.'
            Invoke-WebRequest -UseBasicParsing -Uri $archiveUrl -OutFile $archive
        }
        if ((Get-FileHash -LiteralPath $archive).Hash -ne $archiveHash) {
            throw 'The MSYS2 archive did not match the release checksum.'
        }
        & tar.exe -xf $archive -C $RuntimeDirectory
        if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath $bash)) {
            throw 'Could not extract the MSYS2 runtime.'
        }
    }

    $env:MSYSTEM = 'UCRT64'
    $env:CHERE_INVOKING = '1'
    # A core MSYS2 update can close its own shell, so finish in a separate invocation.
    foreach ($pass in 1, 2) {
        & $bash -lc 'pacman -Syu --noconfirm'
        if ($LASTEXITCODE -ne 0) { throw "The MSYS2 runtime update failed on pass $pass." }
    }
    & $bash -lc ('pacman -S --needed --noconfirm ' + ($packages -join ' '))
    if ($LASTEXITCODE -ne 0) { throw 'MSYS2 could not install the signed media packages.' }
    $inspect = Join-Path $bin 'gst-inspect-1.0.exe'
    foreach ($element in 'h264parse', 'd3d12videosink', 'avdec_h264', 'avdec_aac', 'wasapisink') {
        & $inspect $element | Out-Null
        if ($LASTEXITCODE -ne 0) { throw "The media runtime is missing $element." }
    }
    $versions = & $bash -lc ('pacman -Q ' + ($packages -join ' '))
    if ($LASTEXITCODE -ne 0) { throw 'Could not verify installed runtime package versions.' }
    $versions | Set-Content -LiteralPath (Join-Path $RuntimeDirectory 'installed-packages.txt')
} finally {
    $lock.Dispose()
}
