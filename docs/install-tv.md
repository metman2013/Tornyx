# Tornyx on Fire TV, Android TV and other TVs

The weather full screen on a TV, readable from across the room:
- the big temperature, conditions, and today's high and low;
- tiles for wind, rain, pressure, humidity, and UV or indoor temperature;
- the forecast line and National Weather Service alerts;
- a panel on the right with the webcam picture, the radar map or the last 24
  hours, the same as the [Roku app](install-roku.md).

Behind it is the web dashboard's own animated sky: clouds, rain, snow, fog,
lightning, and the sun and moon where they really are.

It's one web page, **`tv.html`**, that every TV option below shows. It's
drawn for 1920 × 1080 and scaled to fit any screen. It refreshes every 30
seconds and shifts a few pixels now and then so a TV left on it doesn't burn
in.

| Your TV | What to use |
|---|---|
| **Fire TV** with Fire OS (most Fire TV Sticks, Cubes and Fire TV televisions) | the Tornyx Android app ([below](#fire-tv-fire-os-and-android-tv--google-tv)) |
| **Android TV / Google TV** (Chromecast with Google TV, Sony, TCL, Hisense, Philips, NVIDIA Shield…) | the Tornyx Android app (below) |
| **Fire TV with Vega OS** (newer models such as the Fire TV Stick 4K Select) | the Vega app ([below](#fire-tv-with-vega-os)), or its web browser |
| **Roku** | the [Roku app](install-roku.md) |
| **Any other smart TV** with a web browser (LG webOS, Samsung Tizen…) | open `tornyx.org/tv` ([below](#any-tv-with-a-web-browser)) |

To tell which Fire TV you have, go to Settings → My Fire TV → About. "Fire OS"
means Android-based; "Vega OS" means the new one.

## Fire TV (Fire OS) and Android TV / Google TV

It's the regular **Tornyx Android app** (`Tornyx-<version>-android.apk` on the
[Releases page](https://github.com/metman2013/Tornyx/releases/latest)). On a
TV it shows up in the TV's app row and opens the TV screen instead of the
phone dashboard.

### Install on a Fire TV

1. **Allow apps from outside the Appstore.**
   - Settings → My Fire TV → About → select the device name **7 times**
     ("You are now a developer").
   - Settings → My Fire TV → **Developer options** → **Install unknown apps**
     → turn on **Downloader** (install Amazon's free *Downloader* app from the
     Appstore first).
2. **Download Tornyx.** Open Downloader and enter the address of the APK.
   Copy it from the Releases page: right-click
   `Tornyx-<version>-android.apk` → Copy link. Or use a short link of your
   own.
3. **Install.** Downloader opens the installer; choose **Install**, then
   **Done**, then **Delete** (just the downloaded file; the app stays).
4. **Open Tornyx** from Your Apps & Channels. Move it to the front of the
   row if you like: highlight it, press ≡ (Menu) → Move.

### Install on Android TV / Google TV

Sideload the same APK. The easiest way is the *Send files to TV* app: install
it on your phone and on the TV, send the APK, then open it on the TV. Or use
*Downloader* as above. You may have to allow the app that opens the APK under
Settings → Apps → Security & restrictions → Unknown sources.

### Set it up

The first time, Tornyx opens its **settings**, the same as on a phone:
- **My Tornyx server or website** (recommended): enter your server's address,
  for example `http://192.168.1.20:8082`, or your public `https://` address.
- Or connect straight to your station's cloud service (Ambient Weather,
  Ecowitt…) with its keys, the same as on a phone.

Use the arrow keys and OK to move around the settings page; the TV's
on-screen keyboard comes up for each box. Choose **Save**, and the TV screen
appears.

### On the TV screen

- **OK** (or **≡ Menu**) opens the menu:
  - **Right-hand panel:** *Automatic* (the webcam if your server has one,
    otherwise the radar, taking turns with the 24-hour chart), *Webcam*,
    *Radar*, *24-hour chart*, or *Take turns: all of them*;
  - **Settings:** the server address, station and updates.
- **Back** closes the menu; from the weather it leaves the app.
- The TV stays on while Tornyx is showing. Its own sleep timer (Settings →
  Display & Sounds, or Energy) still turns it off.
- **Updates:** Settings → Check for updates, as on a phone. Updates ask before
  installing.

Fire TV doesn't let apps replace its screensaver, so Tornyx can't be the Fire
TV screensaver the way it can on a Roku. Leaving the app open does the same
job.

## Fire TV with Vega OS

Vega OS can't run Android apps. You have two choices:

- **The quick way:** open the Fire TV's web browser (Silk) and go to
  **`tornyx.org/tv`**. Enter your server's address once, then bookmark the
  page. See the next section.
- **The app:** build the small Vega app in [`vega/`](../vega/README.md) with
  Amazon's Vega SDK on a Mac or Ubuntu computer and install it in developer
  mode. It opens the same `tornyx.org/tv` page full screen, without the
  browser's address bar. It isn't on the Releases page because Amazon's SDK
  only downloads with a developer sign-in, and it hasn't been tested on a real
  Vega device yet.

## Any TV with a web browser

Open **`tornyx.org/tv`** in the TV's browser and enter your Tornyx server's
address. The page remembers it and goes straight to your weather from then on.
Use **Change the server** in the OK menu to change it.

You can also open the TV screen directly: `<your server>/tv.html`, for example
`http://192.168.1.20:8082/tv.html` at home, or `https://tornyx.example.com/tv.html`
if your dashboard is on GitHub Pages.

The TV screen needs Tornyx **1.7.3 or later** on the server (for `api/tv.json`).

## Troubleshooting

| What you see | What to do |
|---|---|
| "Can't reach …" | Check the server address, and that the TV is on the same network as a home server. Open `<server>/api/tv.json` on a computer: it should start with `{"station"`. |
| "… has no TV data" | Update the server to 1.7.3 or later. |
| The radar map stays blank | The TV can't reach the map or radar sites (server.arcgisonline.com, api.rainviewer.com), or radar is off in the server's settings. Choose *24-hour chart* in the menu. |
| Tornyx isn't in the Fire TV's app row | Look in Your Apps & Channels → See all. |
| The phone dashboard shows instead of the TV screen | The device didn't say it's a TV. Tell us its model in a GitHub issue. |
