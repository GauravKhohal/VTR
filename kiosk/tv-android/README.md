# Showroom TV kiosk setup (Android TV box / Fire TV Stick)

Android TV/Fire OS can't be scripted from a PC the way Windows can — there's
no PowerShell equivalent running on the device. The standard way to turn an
Android TV box or Fire TV Stick into a locked-down signage display is a
dedicated **kiosk browser app** rather than a script: it launches on boot,
loads one URL fullscreen, hides all navigation, and has no way for a
customer to back out to the home screen.

This uses **Fully Kiosk Browser** (`de.ozerov.fully`) — it's the de-facto
standard for exactly this (digital signage / showroom displays), free for
single-device use, and — importantly for selling this as a multi-shop
product — has a **Remote Administration** HTTP API so you can push
config/restart the display without touching the device once it's deployed.

## 1. Install Fully Kiosk Browser on the device

- **Android TV box with Play Store / Google TV**: on the device itself,
  open the Play Store app, search "Fully Kiosk Browser", install.
- **Fire TV Stick (Fire OS, Amazon Appstore only)**: Fully Kiosk isn't on
  the Amazon Appstore, so it needs sideloading:
  1. On the Fire TV: Settings → My Fire TV → Developer Options → turn on
     "Apps from Unknown Sources" and "ADB Debugging".
  2. From the Fire TV's own Appstore, install **Downloader** (by AFTVnews) —
     this is the standard sideloading tool used across the whole Fire TV
     community, not something specific to this app.
  3. Open Downloader on the Fire TV and use it to find and install "Fully
     Kiosk Browser" — check Fully Kiosk's own site for the current
     recommended install method for Fire TV, since exact steps/URLs shift
     over time and I don't want to hand you a stale link.

## 2. First-run configuration (on the device, once)

Open Fully Kiosk Browser and, in its Settings:

- **Web Content Settings → Start URL**: `https://YOUR-SHOP-DOMAIN/display`
- **Motion Detection / Screensaver**: turn off any screensaver/screen-off
  behavior — this is a display, it should never blank.
- **Device Management → Start on Boot**: on. This is the whole point — the
  TV comes back up showing the app after a power cut with no remote needed.
- **Kiosk Mode → Enable Kiosk Lock**: on. Hides status/navigation bars and
  blocks the customer from leaving the app.
- **Other Settings → Set a Remote Administration password**, then enable
  **Remote Administration**. Note the device's local IP address (shown in
  Fully Kiosk's own info screen) — you'll need `<device-ip>` and the
  password for the script below.

At this point the TV box already does the job on its own — boots straight
into `/display`, shows the pairing code, and goes fullscreen the moment the
tablet pushes a result.

## 3. (Optional) Push-DisplaySettings.ps1 — reconfigure devices remotely

`Push-DisplaySettings.ps1` re-applies the Start URL and restarts the app
over Fully Kiosk's documented Remote Administration API, without touching
the device. Useful once you're deploying this to multiple shops and want to
repoint a TV or bounce a frozen display from your laptop.

```powershell
.\Push-DisplaySettings.ps1 -DeviceIp "192.168.1.50" -Password "your-remote-admin-password" -Url "https://your-shop-domain/display"
```

**Before relying on this**: Fully Kiosk's Remote Admin API parameter names
have changed across versions in the past — the script below uses the
commonly documented ones, but confirm them against Settings → Remote
Administration → the in-app "Show Info" / API doc link on your actual
installed version before scripting a fleet rollout, rather than trusting
this blind.
