param(
    [switch] $Qr,
    [switch] $NoWindow,
    [string] $HostAddress,
    [string] $RuntimeDirectory = (Join-Path $env:LOCALAPPDATA 'LanMirrorRuntime')
)

$ErrorActionPreference = 'Stop'
try {
    if ($env:PROCESSOR_ARCHITECTURE -ne 'AMD64' -or [Environment]::OSVersion.Version.Build -lt 22000) {
        throw 'This LAN Mirror package requires x64 Windows 11.'
    }
    $runtime = Join-Path $RuntimeDirectory 'msys64/ucrt64'
    if (-not (Test-Path -LiteralPath (Join-Path $RuntimeDirectory 'installed-packages.txt'))) {
        Write-Host 'First run installs the media runtime and requires an internet connection.'
        & (Join-Path $PSScriptRoot 'Setup-Runtime.ps1') -RuntimeDirectory $RuntimeDirectory
    }

    $bin = Join-Path $runtime 'bin'
    $env:PATH = "$bin;$env:PATH"
    $env:GST_PLUGIN_SYSTEM_PATH_1_0 = Join-Path $runtime 'lib/gstreamer-1.0'
    $env:GST_PLUGIN_PATH_1_0 = ''
    $env:GST_PLUGIN_SCANNER_1_0 = Join-Path $runtime 'libexec/gstreamer-1.0/gst-plugin-scanner.exe'
    $env:GST_REGISTRY_1_0 = Join-Path $RuntimeDirectory 'gstreamer-registry.bin'
    if (!(Test-Path -LiteralPath $env:GST_REGISTRY_1_0)) {
        Write-Host 'Preparing the media runtime for the first AirPlay session.'
        & (Join-Path $bin 'gst-inspect-1.0.exe') d3d12videosink | Out-Null
        if ($LASTEXITCODE -ne 0) { throw 'Could not initialize the Direct3D media runtime.' }
    }
    $env:LAN_MIRROR_OPENSSL = Join-Path $bin 'openssl.exe'
    $env:LAN_MIRROR_UXPLAY = Join-Path $PSScriptRoot 'runtime/receiver/uxplay-lan-mirror.exe'
    $env:LAN_MIRROR_BLUETOOTH = Join-Path $PSScriptRoot 'runtime/input/LanMirrorInput.exe'
    $node = Join-Path $PSScriptRoot 'runtime/node/node.exe'

    $nodeArgs = @((Join-Path $PSScriptRoot 'app/src/server/start.js'))
    if (!$NoWindow) { $nodeArgs += '--open-viewer' }
    if (!$Qr) { $nodeArgs += '--no-qr' }
    if ($Qr -and !$HostAddress) {
        $addresses = @(Get-NetIPConfiguration | Where-Object IPv4DefaultGateway |
            ForEach-Object { $_.IPv4Address.IPAddress } | Sort-Object -Unique)
        if ($addresses.Count -eq 1) { $HostAddress = $addresses[0] }
        else {
            Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.IPAddress -notmatch '^(127\.|169\.254\.)' } |
                Format-Table InterfaceAlias, IPAddress | Out-Host
            $HostAddress = Read-Host 'Enter this PC''s Wi-Fi IPv4 address'
        }
    }
    if ($Qr) { $nodeArgs += @('--host', $HostAddress) }
    & $node @nodeArgs
    exit $LASTEXITCODE
} catch {
    Write-Error $_ -ErrorAction Continue
    exit 1
}
