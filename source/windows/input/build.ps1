param(
    [string] $OutputDirectory = (Join-Path $env:LOCALAPPDATA 'LanMirror/Input-absolute-v1'),
    [switch] $ReleasePackage
)

$ErrorActionPreference = 'Stop'
$env:DOTNET_CLI_TELEMETRY_OPTOUT = '1'
$env:DOTNET_GENERATE_ASPNET_CERTIFICATE = 'false'
$buildRoot = Join-Path $env:LOCALAPPDATA 'LanMirrorBuild'
$dependency = Join-Path $buildRoot 'references\iphone-dock-windows'
$commit = 'f74c0db21c8ae8be48b7908d47c26a0349a39544'
$dotnet = Join-Path $buildRoot 'dotnet\dotnet.exe'
if (-not (Test-Path -LiteralPath $dotnet)) { $dotnet = 'dotnet.exe' }

if (-not (Test-Path -LiteralPath $dependency)) {
    New-Item -ItemType Directory -Force -Path (Split-Path $dependency) | Out-Null
    git clone https://github.com/samuelraindrwn/iphone-dock-windows.git $dependency
    if ($LASTEXITCODE -ne 0) { throw 'Could not download the Bluetooth source dependency.' }
}
$head = git -C $dependency rev-parse HEAD
if ($LASTEXITCODE -ne 0 -or $head -ne $commit) {
    git -C $dependency fetch --depth 1 origin $commit
    if ($LASTEXITCODE -ne 0) { throw 'Could not fetch the pinned Bluetooth source revision.' }
    git -C $dependency checkout --detach $commit
    if ($LASTEXITCODE -ne 0) { throw 'Could not check out the pinned Bluetooth source revision.' }
}
$dependencyChanges = git -C $dependency status --porcelain --untracked-files=no
if ($LASTEXITCODE -ne 0 -or $dependencyChanges) { throw 'The pinned Bluetooth checkout has local changes.' }
$upstreamCore = Join-Path $dependency 'source\blehid-patched\src\BleHid.Core'
$absoluteCore = Join-Path $buildRoot 'absolute-input\BleHid.Core'
New-Item -ItemType Directory -Force -Path $absoluteCore | Out-Null
Get-ChildItem -LiteralPath $upstreamCore -File | Copy-Item -Destination $absoluteCore
$descriptorPath = Join-Path $absoluteCore 'HidDescriptors.cs'
$descriptor = Get-Content -LiteralPath $descriptorPath -Raw
# Keep the wire layout and wheel; advertise the two 16-bit axes as absolute.
$descriptor = $descriptor.Replace('0x16, 0x01, 0x80, //     Logical Minimum (-32767)',
    '0x16, 0x00, 0x00, //     Logical Minimum (0)')
$descriptor = $descriptor.Replace('0x81, 0x06,       //     Input (Data,Var,Rel) - dx, dy',
    '0x81, 0x02,       //     Input (Data,Var,Abs) - x, y')
if (!$descriptor.Contains('Input (Data,Var,Abs) - x, y') -or $descriptor.Contains('Logical Minimum (-32767)')) {
    throw 'Could not configure the HID report map for absolute pointer coordinates.'
}
Set-Content -LiteralPath $descriptorPath -Value $descriptor
$core = Join-Path $absoluteCore 'BleHid.Core.csproj'
$output = $OutputDirectory
$buildOptions = @()
if ($ReleasePackage) { $buildOptions += @('-p:DebugType=None', '-p:DebugSymbols=false') }
& $dotnet publish (Join-Path $PSScriptRoot 'LanMirrorInput.csproj') -c Release -r win-x64 --self-contained -o $output "-p:BleHidCoreProject=$core" @buildOptions
if ($LASTEXITCODE -ne 0) { throw 'Could not publish the Windows input helper. Check that the .NET 10 SDK is available.' }
Copy-Item -LiteralPath (Join-Path $dependency 'source\blehid-patched\LICENSE') -Destination (Join-Path $output 'BLE-HID-LICENSE.txt')
Write-Output "Windows Bluetooth input helper installed in $output"
