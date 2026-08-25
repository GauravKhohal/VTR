<#
.SYNOPSIS
    Launches the Trial Room in Edge kiosk mode and relaunches it if the
    browser exits (crash, forced close, update restart) — keeps the
    showroom tablet showing the try-on app with no staff intervention.

.PARAMETER Url
    The Trial Room URL to display. Must be https:// (or localhost) — the
    app's camera capture requires a secure context.
#>
param(
    [string]$Url = "https://YOUR-SHOP-DOMAIN/trial-room"
)

function Find-Edge {
    $candidates = @(
        "${Env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe",
        "${Env:ProgramFiles}\Microsoft\Edge\Application\msedge.exe"
    )
    foreach ($path in $candidates) {
        if (Test-Path $path) { return $path }
    }
    throw "Microsoft Edge not found in the usual install locations. Edit `$candidates in this script if it's installed elsewhere."
}

$edgePath = Find-Edge

Write-Host "Starting kiosk loop for $Url using $edgePath"

while ($true) {
    Start-Process -FilePath $edgePath -ArgumentList @(
        "--kiosk", $Url,
        "--edge-kiosk-type=fullscreen",
        "--no-first-run",
        "--noerrdialogs",
        "--disable-pinch",
        "--overscroll-history-navigation=0",
        "--autoplay-policy=no-user-interaction-required"
    ) -Wait

    # Edge exited (crash, closed, or an OS update restarted it) — brief pause
    # so a persistent failure (e.g. bad URL) doesn't spin the CPU relaunching
    # hundreds of times a second, then try again.
    Start-Sleep -Seconds 2
}
