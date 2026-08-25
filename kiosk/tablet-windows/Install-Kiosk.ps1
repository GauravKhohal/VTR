<#
.SYNOPSIS
    Run ONCE, as Administrator, on the showroom tablet. Registers a
    Scheduled Task that runs Start-Kiosk.ps1 at user logon, and tunes power
    settings so the tablet never sleeps/locks mid-showroom.

    Pair this with Windows auto-logon (see README.md in this folder) so the
    tablet goes from "power on" to "showing the Trial Room" with nobody
    touching a keyboard — important after a power cut or overnight reboot.

.PARAMETER Url
    The Trial Room URL to display. Must be https:// (or localhost) — the
    app's camera capture requires a secure context.
#>
param(
    [string]$Url = "https://YOUR-SHOP-DOMAIN/trial-room"
)

if (-not ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    throw "Run this script as Administrator (right-click PowerShell -> Run as administrator)."
}

$scriptPath = Join-Path $PSScriptRoot "Start-Kiosk.ps1"
if (-not (Test-Path $scriptPath)) {
    throw "Start-Kiosk.ps1 not found next to this script at $scriptPath"
}

$taskName = "VirtualTrailKiosk"
$action = New-ScheduledTaskAction -Execute "powershell.exe" `
    -Argument "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$scriptPath`" -Url `"$Url`""
$trigger = New-ScheduledTaskTrigger -AtLogOn
$settings = New-ScheduledTaskSettingsSet `
    -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
    -ExecutionTimeLimit ([TimeSpan]::Zero) `
    -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1)

Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Settings $settings -RunLevel Highest -Force | Out-Null
Write-Host "Registered scheduled task '$taskName' - it will launch at next logon."

# Prevent the tablet from sleeping, dimming, or locking during showroom hours.
powercfg /change standby-timeout-ac 0
powercfg /change monitor-timeout-ac 0
powercfg /change hibernate-timeout-ac 0

Write-Host ""
Write-Host "Done. To test right now without rebooting:"
Write-Host "  Start-ScheduledTask -TaskName '$taskName'"
Write-Host ""
Write-Host "Next step: set up Windows auto-logon for a dedicated kiosk account (see README.md) so the tablet needs zero interaction after a power cycle."
