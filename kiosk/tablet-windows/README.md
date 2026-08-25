# Showroom tablet kiosk setup (Windows)

Turns a Windows tablet/mini-PC + touchscreen into the customer-facing Trial
Room station: boots straight into the app, fullscreen, no desktop, no
address bar, and relaunches itself if the browser ever closes or crashes.

## What's here

- `Start-Kiosk.ps1` — the watchdog loop. Launches Edge in kiosk mode pointed
  at your Trial Room URL; if Edge ever exits, relaunches it after 2s.
- `Install-Kiosk.ps1` — run once, as Administrator. Registers `Start-Kiosk.ps1`
  to run automatically at logon, and disables sleep/screen-lock so the
  tablet stays on and responsive during showroom hours.

## Setup (per tablet)

1. Get the app onto the tablet's default browser as `https://` — camera
   capture will not work over plain `http://` except on `localhost`. Use
   your real deployed domain (Railway/Vercel etc.), not a bare local IP.
2. Copy this `kiosk\tablet-windows\` folder onto the tablet.
3. Open PowerShell **as Administrator** and run:
   ```powershell
   .\Install-Kiosk.ps1 -Url "https://your-shop-domain/trial-room"
   ```
4. Test it immediately without rebooting:
   ```powershell
   Start-ScheduledTask -TaskName 'VirtualTrailKiosk'
   ```
   Edge should open fullscreen on the Trial Room. To exit while testing:
   `Alt+F4` closes the kiosk window — the watchdog will relaunch it within
   ~2 seconds, so to actually stop it, end the `msedge.exe` and
   `powershell.exe` processes in Task Manager, or `Stop-ScheduledTask
   -TaskName 'VirtualTrailKiosk'`.

## Making the tablet hands-free after a reboot (recommended)

By default, Windows sits at the lock screen after a reboot until someone
logs in — the scheduled task only fires *after* logon. For a showroom
device that needs to survive an overnight reboot or power cut with zero
staff interaction:

1. Create a dedicated **local, low-privilege** Windows account just for the
   kiosk (Settings → Accounts → Other users → Add account). Don't use an
   admin or personal account — if someone escapes the kiosk browser, they
   should land on an account with nothing sensitive on it.
2. Use Microsoft's [Sysinternals Autologon](https://learn.microsoft.com/sysinternals/downloads/autologon)
   tool to enable auto-logon for that account. It stores the password
   encrypted (via Windows LSA secrets) rather than in plaintext registry —
   don't hand-edit the `DefaultPassword` registry value yourself for the
   same reason.
3. Run `Install-Kiosk.ps1` while logged in *as that kiosk account*, so the
   scheduled task's `-AtLogOn` trigger fires for it.

Now: power on → auto-logon → kiosk task fires → Edge fullscreen on the
Trial Room, no keyboard touched.

## Locking it down further (optional)

The above stops the browser from closing, but a determined customer could
still `Alt+Tab`/`Win` key out to the desktop. For a fully locked showroom
device, layer on Windows's built-in **Assigned Access** (kiosk mode) on the
dedicated account instead of a plain scheduled task — Settings → Accounts →
Family & other users → Set up a kiosk, or `Set-AssignedAccess` in
PowerShell. This is a bigger step (it constrains the whole Windows session
to one app) so it's worth doing only once the basic setup above is working
and tested.

## Multiple cameras on one tablet

If the tablet has a built-in webcam *and* a USB webcam attached, the app
currently just requests the browser's default camera
(`facingMode: 'user'`), which may not always pick the USB one. If that
comes up, disable the built-in camera in Device Manager on kiosk tablets
that have both, rather than relying on browser default selection.
