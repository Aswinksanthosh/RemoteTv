# Context: RemoteTv

Read this first in any new session. Update it with every change or idea (owner's rule). Never put personal data in this repo (names, real IP or MAC addresses, serial numbers, keys, e-mail).

## Goal

A small app on an always-on Windows laptop that talks to a shared living-room TV over ADB (Wi-Fi) and is controlled from the owner's phone through Tailscale. Minimal changes to the TV: same launcher, nothing that annoys the roommates. Owner only.

## First feature

Automatic brightness: day, evening, night (dim at night), following real sunrise/sunset for Toronto. Optional later: adjust by cloud cover from a free weather API (no account). The owner can pause the schedule from the phone (roommates).

## The TV

- TCL 55Q550F-CA, Fire TV Edition, Fire OS 8.1.8.5. Not Google TV. About 9.5 GB storage, about 5.7 GB free.
- ADB works on Fire TV. The home launcher cannot easily be replaced (and we do not want to). CleanYourTV (Android/Google TV tool) is probably NOT suitable: check before trying.
- Enable ADB: Settings > Device & Software > About, select the device name 7 times, then Developer Options > ADB debugging.

## Design (copy the pattern of the owner's RemotePc repo)

- Plain Node.js, no dependencies, tests with `node --test`.
- Tailscale for the phone link, nothing opened to the internet. QR pairing key in the link, optional PIN, fixed list of actions only.
- Windows scheduled task started at sign-in, hidden launcher that restarts the program. Phone page with an Update button.
- Installer downloads Google platform-tools (ADB) if missing (or `winget install Google.PlatformTools`).
- Phone page (draft): current mode and brightness, Day / Evening / Night buttons, Pause schedule, Update.
- The TV's IP can change: prefer a router DHCP reservation, else rediscover.

## Biggest risk (resolved: use key presses, see test results)

It is NOT known whether ADB can change the TCL picture backlight. Test on the TV:

```
adb connect <tv-ip>:5555
adb shell settings list system
adb shell settings list global
adb shell settings put system screen_brightness 50
```

Look for keys with `bright`, `backlight` or `picture` and see whether the picture changes. If nothing works, look for other routes (picture mode presets via TCL/Fire TV settings, an overlay dimmer app) before writing the schedule.

## Test results (2026-11-21)

- ADB over Wi-Fi works from Windows (winget `Google.PlatformTools`; if `adb` is not found, restart the shell or call the full path under `%LOCALAPPDATA%\Microsoft\WinGet\Packages`).
- The generic Android settings `screen_brightness` / `screen_brightness_float` exist but do NOT change the TV backlight.
- The picture menu (Picture - Apps & Videos - SDR: Picture Mode, Reset, Backlight, Contrast) is not visible to `uiautomator` or `dumpsys window`; assume a system overlay. Control it with key presses.
- Hardware is MediaTek. A broadcast `com.amazon.tv.pqsettings.action.SWITCH_PICTURE_MODE` exists; sent without extras it completes with result=0 and does nothing visible. Extras unknown.
- WORKS: press keys by ADB. Sequence: Home (3), Settings (176), Down x2 (20), OK (23) = Picture, Down x2 = Backlight, then Left (21) / Right (22) change the value. 5 Left then 5 Right moved the slider and restored it.
- Picture modes: Standard, Movie, Dynamic, Natural, Custom, plus PC and Game for HDMI. Backlight is stored per mode and per content type (Apps & Videos SDR, HDR, HDMI...), so dimming only one mode misses the others.

## Dead end: silent picture-mode switch (2026-11-21)

The broadcast `com.amazon.tv.pqsettings.action.SWITCH_PICTURE_MODE` is refused for ADB: logcat says `Permission Denial ... from uid=2000 requires com.amazon.tv.pqsettings.permission.SWITCH_PICTURE_MODE`. The permission cannot be given to the shell user, so mode switching without the menu is not possible over ADB. The phone page "Mode switch test" card is only for experiments and can be removed. Backlight stays on key presses (menu flashes). Ideas to make it less annoying: apply only at TV wake or when the Home screen is focused (`dumpsys window` mCurrentFocus shows the foreground app), run the whole key sequence in one on-device shell command to cut the time, and look for a native auto-brightness / eco option in the Picture menu.

## Decision (2026-11-21, owner): manual phone remote

No native auto-brightness on this TV and the silent mode switch is impossible, so the menu flash cannot be avoided. Owner chose: phone page as the remote (Day / Evening / Night buttons, level boxes), automatic schedule OFF by default (`autoSchedule` in config, toggle on the page), "Mode switch test" card removed, the key sequence sent as ONE on-device shell script (about 6 s instead of 15; timing keys `keyChunk` 25, `menuDelayMs` 1200, `navDelayMs` 250; old saved timings are dropped via `timingV`). Not verified on the real TV after this change: that 25 keys per call and the shorter waits do not drop presses (if the final value is wrong, raise `keyDelayMs` or lower `keyChunk` in config.json).

## Update (2026-11-21, owner): faster, and Day = Reset

Key sequence merged into 3 shell commands (each `input keyevent` costs the TV about 0.5 s to start; 15 commands took about 15 s). Owner's rule: **the Day profile is only the Reset button** in the Picture menu (Settings, Down x2, OK = Picture; Down, OK = Reset; Back x3), no slider. Reset restores that mode's picture settings to factory (owner accepts). Evening and Night still use the slider (Left x100 to the bottom, then Right to the level). `resetConfirm` (default true) presses OK once more in case a confirm box appears; if a box shows with a different default button, tell Claude. Not yet timed on the real TV after this change.

## Idea: run on the TV itself

Termux (sideloaded) on the Fire TV with `adb connect localhost:5555`, Termux:Boot to start, Tailscale Android TV app for the phone page. Keep the code portable (ADB path and host configurable) so it runs on the laptop first and can move later. Risks: Fire OS may kill background apps; the menu flashes about 8 seconds on screen, so apply changes at wake-up or quiet times; when the TV is off, catch up to the correct level on wake.

## Status (v0.1.0, 2026-11-21)

Decisions (owner): laptop version first, TV always on, menu flash is fine, owner only (phone key), Node.js.

Written and unit-tested (13 tests): sunrise/sunset, schedule, key-press sequence, controller (catch-up while asleep, manual override, pause), key auth, server rules, phone page rules. Files: `src/` (config, sun, schedule, adb, controller, auth, server, web/), `bin/` (remotetv, pair, set-backlight).

**NOT yet verified on the real TV:** the full automated sequence from a script (only a hand-typed version was tried), key press timing with 10 keys per call (may need larger `keyDelayMs`), that Back x3 returns to the previous app instead of Home, slider step really 1 per press and range 0..100, the `dumpsys power` awake check, running as a scheduled task, Tailscale on the laptop. Fix these first and write findings here.

## Added (same day, owner request: set everything up from the phone, one button)
`Install.cmd` -> `install.ps1` (self-elevates once, installs Node/Git/ADB via winget, `bin/setup.mjs` asks for the TV IP, connects, pairs by QR; firewall rule for Tailscale range 100.64.0.0/10 on port 8793; scheduled task `RemoteTv` at sign-in running hidden `start.ps1`, which restarts the app, exit code 75 = restart after update). Phone page has Apply now (test) and **Update** (`git pull --ff-only` in the app folder, restart if changed; works with a private repo because the laptop's git is already signed in). Laptop asleep more than 5 minutes: level is applied again. QR code generator is the MIT one from RemotePc (`src/vendor/qrcode.mjs`, THIRD-PARTY.md). 18 tests pass. Never run on real Windows yet (the PowerShell and the scheduled task are untested).

## Added (2026-12-27, moved from vibe-hub by Antigravity): HDMI auto-wake + volume + hourly weather brightness
- **Windows:** `Setup-TV-Wake.cmd` + `bin/tv-wake.mjs` + `src/tv-wake.mjs` (tested in `test/tv-wake-win.test.mjs`). Double-click `Setup-TV-Wake.cmd` to save TV IP, HDMI port (1–4), volume (0–100, default 40), and optional lat/lon privately in `~/.remotetv/tv-wake.json` (never in GitHub), register a `RemoteTv-Wake` ONLOGON scheduled task + a `RemoteTv-Weather` hourly task (`/SC HOURLY /MO 1`, `--brightness-only`), and run a test pass. On logon, checks WMI (`WmiMonitorConnectionParams` / `VideoOutputTechnology`) for an active HDMI monitor, wakes the TV (`keyevent 224`), switches HDMI (`243–246`), sets volume (`cmd media_session volume --stream 3 --set <0-100>`), and applies Open-Meteo weather + sunset backlight (Sunny = 100, Cloudy ≥50% = 60, Overcast ≥85% or Twilight 60m before to 35m after sunset = 50, Fully Dark Night = 30). Every 1 hour, `--brightness-only` checks HDMI + weather and compares against `~/.remotetv/tv-brightness.state`, so it only opens the TV Picture menu when brightness actually changes. Windows PowerShell WMI HDMI check and `schtasks` registration are tested only with mocked processes on Linux, not on a real Windows laptop yet.
- **Linux / Bazzite:** `linux/tv-wake.sh` + `linux/tv-wake-install.sh` (systemd user service `remotetv-wake.service` + hourly `remotetv-weather.timer` / `remotetv-weather.service`, private config in `~/.config/remotetv/tv-wake.env`, state in `tv-brightness.state`, tested in `test/tv-wake.test.mjs`). Checks `/sys/class/drm/card*-HDMI-*/status` for `connected` at boot and every 1 hour. ADB wake, HDMI 3, and volume 30% were verified live on the real TCL Fire TV; weather brightness, hourly timer, and full reboot still to be tested on the real TV.

## To do
- Run the steps in README on the real TV; tune `keyDelayMs`, `exitBacks`, `sliderMax`.
- Windows installer (`install.ps1`, scheduled task at sign-in, hidden launcher, Update button) like RemotePc; needs the repo public or a different install route.
- QR code for pairing. Weather (cloud cover) adjustment. Other picture modes (backlight is per mode). Option to run inside the TV (Termux).

## Open questions

- Keep this repo private (simple install by copying the folder) or public (one-line installer and Update button like RemotePc)?
- Night starts at sunset or a fixed time? How dim (about 20 to 30 percent)?
- PIN: same as RemotePc (QR key plus optional PIN)?
- DHCP reservation for the TV possible?
