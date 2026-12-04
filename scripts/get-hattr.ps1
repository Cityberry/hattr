# HATTR: installs the latest Hattr release on Windows, no build needed
# (PowerShell, as yourself, not as administrator):
#
#   irm https://raw.githubusercontent.com/Cityberry/hattr/main/scripts/get-hattr.ps1 | iex
#
# Hattr goes to %LOCALAPPDATA%\Programs\hattr (next to Herdr's herdr-app folder,
# never over it), with a Start menu entry. Checked against the release's
# SHA256SUMS, then opened. From then on it updates itself (Settings > Updates).
# Setting up servers needs Git for Windows and Node (or WSL2): Hattr's welcome
# walks you through it.
# An existing install stays unless $env:HATTR_FORCE = "1".
$ErrorActionPreference = "Stop"
if ($env:OS -ne "Windows_NT") { throw "This installer is for Windows; on macOS and Linux use scripts/get-hattr." }
if ($env:PROCESSOR_ARCHITECTURE -ne "AMD64") { throw "Hattr for Windows is x86_64 only for now." }

$releases = if ($env:HATTR_RELEASES_URL) { $env:HATTR_RELEASES_URL } else { "https://github.com/Cityberry/hattr/releases/latest/download" }
$app = Join-Path $env:LOCALAPPDATA "Programs\hattr"
if ((Test-Path -LiteralPath $app) -and -not $env:HATTR_FORCE) {
    Write-Host "Hattr is already in ${app}: it updates itself (Settings > Updates)."
    Write-Host 'To install over it anyway: $env:HATTR_FORCE = "1" (keeps your settings and machines).'
    exit 1
}

$tmp = Join-Path ([IO.Path]::GetTempPath()) "hattr-$([guid]::NewGuid().ToString('N'))"
New-Item -ItemType Directory -Path $tmp | Out-Null
try {
    $file = "Hattr-windows-x86_64.tar.gz"
    Write-Host "Downloading Hattr..."
    $ProgressPreference = "SilentlyContinue"
    Invoke-WebRequest -UseBasicParsing -Uri "$releases/$file" -OutFile (Join-Path $tmp $file)
    Invoke-WebRequest -UseBasicParsing -Uri "$releases/SHA256SUMS" -OutFile (Join-Path $tmp "SHA256SUMS")
    $want = (Get-Content (Join-Path $tmp "SHA256SUMS") | Where-Object { ($_ -split '\s+')[1] -eq $file } | ForEach-Object { ($_ -split '\s+')[0] }) | Select-Object -First 1
    $got = (Get-FileHash -Algorithm SHA256 -LiteralPath (Join-Path $tmp $file)).Hash.ToLower()
    if (-not $want -or $want -ne $got) { throw "The download doesn't match SHA256SUMS: not installing it." }

    # Windows' own tar: Git's, often first on PATH, takes C:\ for a remote host.
    & (Join-Path $env:SystemRoot "System32\tar.exe") -xzf (Join-Path $tmp $file) -C $tmp
    if ($LASTEXITCODE) { throw "Couldn't unpack $file (tar exit $LASTEXITCODE)." }

    # Renaming the folder leaves an already running Hattr alive.
    New-Item -ItemType Directory -Path (Split-Path $app) -Force | Out-Null
    $old = "$app.old-$([guid]::NewGuid().ToString('N'))"
    if (Test-Path -LiteralPath $app) { Rename-Item -LiteralPath $app -NewName (Split-Path $old -Leaf) }
    Move-Item -LiteralPath (Join-Path $tmp "hattr") -Destination $app
    if (Test-Path -LiteralPath $old) {
        try { Remove-Item -LiteralPath $old -Recurse -Force } catch { Write-Warning "The previous Hattr remains at $old. Remove it after quitting Hattr." }
    }
} finally {
    Remove-Item -LiteralPath $tmp -Recurse -Force -ErrorAction SilentlyContinue
}

$exe = Join-Path $app "herdr-app.exe"
$menu = Join-Path ([Environment]::GetFolderPath("Programs")) "Hattr.lnk"
$link = (New-Object -ComObject WScript.Shell).CreateShortcut($menu)
$link.TargetPath = $exe
$link.WorkingDirectory = $env:USERPROFILE
$link.Description = "Terminals and coding agents, on this computer and your servers"
$link.Save()

$version = (& $exe --version) -replace '^herdr-app ', 'Hattr '
Write-Host "Installed $app ($version). Start menu: Hattr."
if ($env:HATTR_NO_OPEN) { exit 0 }
Start-Process -FilePath $exe -WorkingDirectory $env:USERPROFILE
