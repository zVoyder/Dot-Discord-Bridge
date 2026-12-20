param(
    [ValidatePattern('^[a-zA-Z0-9._-]+$')]
    [string]$Distribution = 'Ubuntu',
    [ValidatePattern('^\d{16,22}$')]
    [string]$ApplicationId = '1584224116704280661'
)
$ErrorActionPreference = 'Stop'
$wsl = Join-Path $env:SystemRoot 'System32\wsl.exe'
if (!(Test-Path -LiteralPath $wsl)) {
    throw 'Install WSL 2 first: https://learn.microsoft.com/windows/wsl/install'
}
& $wsl -d $Distribution --exec /bin/true
if ($LASTEXITCODE -ne 0) { throw 'Set up an Ubuntu WSL 2 distribution first, then run this installer again.' }
$root = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
if ($root -notmatch '^[A-Za-z]:\\[^\r\n"]+$') { throw 'Extract this repository to a local Windows drive first.' }
$linuxRoot = (& $wsl -d $Distribution --exec wslpath -a -u "$root").Trim()
if ($LASTEXITCODE -ne 0 -or $linuxRoot -notmatch '^/mnt/[a-z]/') {
    throw 'The downloaded source directory is not available in Ubuntu.'
}
Write-Host 'This setup will copy Dot Bridge to your Linux home and install its Linux dependencies.'
Write-Host 'It does not touch the Windows ChatGPT app, enable autostart, or change Windows audio.'
Write-Host 'Linux sudo, Discord authorization, and first ChatGPT sign-in still require you.'
if ((Read-Host 'Type INSTALL to continue') -cne 'INSTALL') { return }
$invite = "https://discord.com/oauth2/authorize?client_id=$ApplicationId&scope=bot%20applications.commands&permissions=3146752&integration_type=0"
Start-Process $invite
Write-Host 'In the browser, choose your private test server, authorize the bot, then return here.'
[void](Read-Host 'Press Enter after Discord confirms installation')
& $wsl -d $Distribution --exec /bin/bash "$linuxRoot/deploy/windows/install-local.sh" "$linuxRoot" "$ApplicationId"
if ($LASTEXITCODE -ne 0) { throw 'Local setup stopped. Read the message above before retrying.' }
$project = (& $wsl -d $Distribution --exec /bin/bash -c 'printf "%s" "$HOME/Dot-Discord-Bridge"').Trim()
if ($project -notmatch '^/[a-zA-Z0-9._/-]+$') { throw 'Setup is done. Start the bridge manually from WSL using the README.' }
Start-Process (Join-Path $PSHOME 'powershell.exe') -ArgumentList "-STA -NoProfile -File `"$PSScriptRoot\DotBridgeTray.ps1`" -Distribution $Distribution -ProjectPath $project"
Write-Host 'The tray companion is open. Right-click it and select Start Dot Bridge for the test.'
