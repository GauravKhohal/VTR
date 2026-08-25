<#
.SYNOPSIS
    Remotely (re)configures a showroom TV running Fully Kiosk Browser: sets
    its Start URL and restarts the app so the change takes effect — no need
    to touch the TV or its remote.

.DESCRIPTION
    Uses Fully Kiosk Browser's documented Remote Administration HTTP API
    (Settings -> Other Settings -> Remote Administration on the device).
    Parameter names shown here are the commonly documented ones as of this
    writing — Fully Kiosk has changed these across versions before, so
    verify against your installed version's own Remote Admin docs (visible
    in-app) before relying on this for a multi-device rollout.

.PARAMETER DeviceIp
    Local network IP of the Android TV box / Fire TV Stick.

.PARAMETER Password
    The Remote Administration password set on the device.

.PARAMETER Url
    The showroom display URL to set (your app's /display route).

.PARAMETER Port
    Fully Kiosk's Remote Admin port. 2323 is the documented default.
#>
param(
    [Parameter(Mandatory = $true)][string]$DeviceIp,
    [Parameter(Mandatory = $true)][string]$Password,
    [Parameter(Mandatory = $true)][string]$Url,
    [int]$Port = 2323
)

function Invoke-FullyKioskCmd {
    param([string]$Cmd, [hashtable]$ExtraParams = @{})

    $params = @{ cmd = $Cmd; password = $Password; type = "json" } + $ExtraParams
    $query = ($params.GetEnumerator() | ForEach-Object { "$($_.Key)=$([uri]::EscapeDataString($_.Value.ToString()))" }) -join "&"
    $uri = "http://${DeviceIp}:${Port}/?$query"

    try {
        return Invoke-RestMethod -Uri $uri -TimeoutSec 10
    } catch {
        throw "Request to $DeviceIp failed: $($_.Exception.Message). Check the device is on, on the same network, and Remote Administration is enabled."
    }
}

Write-Host "Setting Start URL on $DeviceIp..."
Invoke-FullyKioskCmd -Cmd "setStringSetting" -ExtraParams @{ key = "webViewStartUrl"; value = $Url } | Out-Null

Write-Host "Restarting Fully Kiosk Browser on $DeviceIp to apply..."
Invoke-FullyKioskCmd -Cmd "restartApp" | Out-Null

Write-Host "Done. The TV should reload showing $Url."
