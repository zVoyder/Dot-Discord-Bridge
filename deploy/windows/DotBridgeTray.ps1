param(
    [Parameter(Mandatory=$true)]
    [ValidatePattern('^/[a-zA-Z0-9._/-]+$')]
    [string]$ProjectPath,
    [ValidatePattern('^[a-zA-Z0-9._-]+$')]
    [string]$Distribution = 'Ubuntu'
)
$ErrorActionPreference = 'Stop'
if ([Threading.Thread]::CurrentThread.ApartmentState -ne 'STA') {
    throw 'Launch this script with powershell.exe -STA.'
}
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
$wsl = Join-Path $env:SystemRoot 'System32\wsl.exe'
function Invoke-BridgeProcess([string]$Mode) {
    $psi = New-Object System.Diagnostics.ProcessStartInfo
    $psi.FileName = $wsl
    $psi.Arguments = "-d $Distribution --cd $ProjectPath --exec /bin/bash deploy/windows/wsl-local.sh $Mode"
    $psi.CreateNoWindow = $true
    $psi.UseShellExecute = $false
    $psi.RedirectStandardOutput = ($Mode -eq 'status')
    $psi.RedirectStandardError = ($Mode -eq 'status')
    return [Diagnostics.Process]::Start($psi)
}
$ctx = New-Object System.Windows.Forms.ApplicationContext
$menu = New-Object System.Windows.Forms.ContextMenuStrip
$start = $menu.Items.Add('Start Dot Bridge')
$stop = $menu.Items.Add('Stop Dot Bridge')
$quit = $menu.Items.Add('Stop and exit')
$icon = New-Object System.Windows.Forms.NotifyIcon
$icon.Icon = [Drawing.SystemIcons]::Information
$icon.Text = 'Dot Bridge: not started'
$icon.ContextMenuStrip = $menu
$icon.Visible = $true
$script:bridgeStartedHere = $false
$script:last = ''
$script:probe = $null
$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = 2000
$start.Add_Click({
    try {
        $p = Invoke-BridgeProcess 'start'
        $p.Dispose()
        $script:bridgeStartedHere = $true
        $icon.Text = 'Dot Bridge: starting'
    } catch { $icon.ShowBalloonTip(4500,'Dot Bridge','Could not launch WSL.',[Windows.Forms.ToolTipIcon]::Warning) }
})
$stop.Add_Click({
    try { $p = Invoke-BridgeProcess 'stop'; $p.Dispose() }
    catch { $icon.ShowBalloonTip(4500,'Dot Bridge','Could not send Stop to WSL.',[Windows.Forms.ToolTipIcon]::Warning) }
})
$quit.Add_Click({
    $timer.Stop()
    try { $p = Invoke-BridgeProcess 'stop'; $p.Dispose() } catch {}
    $icon.Visible = $false
    $icon.Dispose()
    $ctx.ExitThread()
})
$timer.Add_Tick({
    try {
        if ($script:probe -and !$script:probe.HasExited) { return }
        if ($script:probe) {
            $answer = $script:probe.StandardOutput.ReadToEnd().Trim()
            $result = $script:probe.ExitCode
            $script:probe.Dispose()
            $script:probe = $null
            $displayState = 'unavailable'
            if ($result -eq 0 -and $answer -match '^(stopped|starting|online|in-call)$') { $displayState = $answer }
            if ($displayState -ne $script:last) {
                $icon.Text = "Dot Bridge: $displayState"
                if ($displayState -eq 'in-call') {
                    $icon.ShowBalloonTip(5000, 'Dot Bridge', 'A Dot call is active in Discord. Use Stop to end the bridge.', [Windows.Forms.ToolTipIcon]::Info)
                } elseif ($displayState -eq 'online') {
                    $icon.ShowBalloonTip(4500, 'Dot Bridge', 'Bot is online. No voice call is active.', [Windows.Forms.ToolTipIcon]::Info)
                }
                $script:last = $displayState
            }
        }
        $script:probe = Invoke-BridgeProcess 'status'
    } catch {
        $icon.Text = 'Dot Bridge: WSL unavailable'
        if ($script:probe) { $script:probe.Dispose(); $script:probe = $null }
    }
})
$timer.Start()
try { [System.Windows.Forms.Application]::Run($ctx) }
finally { $timer.Dispose(); $icon.Dispose(); if ($script:probe) { $script:probe.Dispose() } }
