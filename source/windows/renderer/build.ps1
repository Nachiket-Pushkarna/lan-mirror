param([switch] $InstallAtExistingPath)

$ErrorActionPreference = 'Stop'
$root = Join-Path $env:LOCALAPPDATA 'UxPlay'
$source = Join-Path $root 'source'
$worktree = Join-Path $root 'lan-mirror-renderer-source'
$build = Join-Path $root 'lan-mirror-renderer-build'
$shell = Join-Path $root 'msys64/usr/bin/bash.exe'
$bin = Join-Path $root 'msys64/ucrt64/bin'
$commit = '026f9ba0a59d41002958e32f594c50d4be12c687'

if (-not (Test-Path -LiteralPath $shell) -or -not (Test-Path -LiteralPath $source)) {
    throw 'Set up UxPlay and its UCRT64 build tools under LocalAppData first. See the README.'
}
if (-not (Test-Path -LiteralPath $worktree)) {
    git -C $source worktree add --detach $worktree $commit
    if ($LASTEXITCODE -ne 0) { throw 'Could not check out the pinned UxPlay revision.' }
}
$head = git -C $worktree rev-parse HEAD
if ($LASTEXITCODE -ne 0 -or $head -ne $commit) { throw 'Unexpected UxPlay build source revision.' }

# Generate the modified source from the pinned originals on each build.
$renderer = git -C $source show "$($commit):renderers/video_renderer.c" | Out-String
if ($LASTEXITCODE -ne 0) { throw 'Could not read the pinned video renderer.' }
$renderer = $renderer.Replace('#include <gst/video/videooverlay.h>', (@(
    '#include <gst/video/videooverlay.h>', '#include "lan_mirror_navigation.h"') -join [Environment]::NewLine))
$call = 'g_assert (renderer_type[i]->pipeline);'
$renderer = $renderer.Replace($call, (@(
    $call, '#ifdef _WIN32',
    '            attach_mirror_navigation(renderer_type[i]->pipeline, videosink, renderer_type[i]->codec);',
    '#endif') -join [Environment]::NewLine))
Set-Content -LiteralPath (Join-Path $worktree 'renderers/video_renderer.c') -Value $renderer
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'lan_mirror_navigation.h') -Destination (Join-Path $worktree 'renderers')
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'lan_mirror_touch.h') -Destination (Join-Path $worktree 'renderers')
$cmake = git -C $source show "$($commit):renderers/CMakeLists.txt" | Out-String
if ($LASTEXITCODE -ne 0) { throw 'Could not read the pinned renderer build file.' }
Set-Content -LiteralPath (Join-Path $worktree 'renderers/CMakeLists.txt') -Value $cmake

$env:MSYSTEM = 'UCRT64'
$env:CHERE_INVOKING = '1'
& $shell -l (Join-Path $PSScriptRoot 'build.sh') $worktree $build
if ($LASTEXITCODE -ne 0) { throw 'Could not build the Windows mirror renderer.' }
Copy-Item -LiteralPath (Join-Path $build 'uxplay.exe') -Destination (Join-Path $bin 'uxplay-lan-mirror.exe')
if ($InstallAtExistingPath) {
    $existing = Join-Path $bin 'uxplay.exe'
    $backup = Join-Path $bin 'uxplay-original.exe'
    if (-not (Test-Path -LiteralPath $backup)) {
        Copy-Item -LiteralPath $existing -Destination $backup
    }
    Copy-Item -LiteralPath (Join-Path $build 'uxplay.exe') -Destination $existing -Force
    Get-FileHash -LiteralPath $existing | Select-Object -ExpandProperty Hash |
        Set-Content -LiteralPath (Join-Path $bin 'uxplay-direct.sha256')
} else {
    Write-Output 'Direct-input UxPlay is installed next to the original receiver.'
}
