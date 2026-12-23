# Tornyx on your phone (Android and iPhone)

The dashboard adapts to phone screens. There are two ways to keep it on your
home screen:

| | Home-screen web app | Android app (.apk) |
| --- | --- | --- |
| Phones | Android and iPhone | Android 7 or newer |
| Shows | your Tornyx site | your station, directly (its own settings, like the desktop app) |
| Needs | a Tornyx site (Pages, Docker, VM…) | your station's API keys |
| Install from | the browser | the repository's **Releases** page |
| Updates | automatic (it's your site) | install each release's new `.apk` |

## Option 1: add the site to your home screen

1. Open your Tornyx site (e.g. `https://tornyx.example.com`) in the phone's browser.
2. **Android (Chrome):** menu **⋮** → **Add to Home screen** → **Install**.
   **iPhone (Safari):** Share button → **Add to Home Screen** → **Add**.
3. Open **Tornyx** from the home screen. It runs full screen, without the
   browser's address bar.

## Option 2: the Android app

Each release attaches `Tornyx-<version>-android.apk` to the GitHub
Release. A Google Play listing is being set up ([google-play.md](google-play.md));
the Play version is the same app, updated by the store. Like the desktop app it is **self-contained**: the dashboard is built
into the app, and it can get your station's data three ways:

- **On this phone:** enter your station's keys and the phone fetches the data
  straight from your station's cloud service. No server or website needed.
- **From your Tornyx server or website:** enter its address, such as
  `https://weather.example.com` or `http://192.168.1.20:8080`. No keys on the
  phone.
- **No station:** just the weather where you are (below).

The **📍 Here** button switches to the weather where you are, from the
National Weather Service (US only).

### Install

1. On the phone, open the repository's **Releases** page and tap
   `Tornyx-…-android.apk` under **Assets**.
2. Open the download. Android asks you to allow installs from your browser
   (or file manager) the first time: allow it, go back, tap **Install**.
3. Google Play Protect may warn that it doesn't recognise the app, because it
   isn't from the Play Store. Choose **More details → Install anyway**.

### Set it up

The first time you open Tornyx it shows **Tornyx settings**:

1. **Get my station's data:** *On this phone* (steps 2–3), *From my Tornyx
   server or website* (enter its address; skip to step 5), or *No station*.
   - A website address, like `https://weather.example.com`, works anywhere. It
     shows the live data from your home server, or the site's last saved
     report (marked **Live data offline**) while that's down.
   - A home server address, like `http://192.168.1.20:8080`, works only on
     your home Wi-Fi (or over a VPN).
2. **Where your data comes from:** pick your station's service (Ambient
   Weather, Ecowitt, Weather Underground, Davis WeatherLink, Tempest), or
   *No station* for forecast-model data for a location. The same keys as the
   desktop app; the screen links to where to get them.
3. **Several Ambient stations?** Enter the one you want in **Station MAC**
   (as shown on ambientweather.net, e.g. `00:0E:C6:12:34:56`).
4. Optionally set the name, location, units, background and radar
   (*NOAA NEXRAD* for the US, *RainViewer* worldwide).
5. **Where I am:** tick **Use my phone's location**, or search for a place
   (a town, or `latitude, longitude`). See *Weather where you are* below.
6. Tap **Save**. The dashboard opens with your station's data.

Change settings later with the **⚙** button at the top of the dashboard, or
long-press the Tornyx icon → **Settings**. **Use demo data** shows generated
data for trying it out.

Good to know:

- Your keys are kept only on the phone, in Tornyx's private app storage.
- Tornyx fetches new readings while it's open (every minute or so, depending
  on the service) and keeps the last 48 hours of history on the phone, so the
  charts fill in over time. It also loads the service's recent history
  when it starts, where the service offers it.
- *Local uploads only* (your station sending straight to Tornyx on your
  network) needs the server or desktop app, so it isn't offered here.
- **Keep the screen on** in settings turns a spare phone or tablet into a
  wall display.

### Weather where you are

Tap **📍** at the top of the dashboard to switch between **My station** and
**Here**; Tornyx remembers your choice. *Here* shows:

- current conditions from the nearest National Weather Service station, with
  its name and distance under the place name;
- the last day of that station's readings in the charts;
- the NWS forecast, alerts and radar for where you are.

It uses your phone's approximate location (Android asks the first time; only
"approximate" is requested) or the place chosen in settings. If the location
isn't available, it uses the last one it had, or the chosen place.

NWS stations report about once an hour, so the status reads **NWS · 40 min
ago** and that's normal. They don't measure rain totals, UV or solar, so those
tiles are hidden. NWS covers the US and its territories only.

### Signing key (so updates install over the old version)

Android only installs an update if it is signed with the same key as the
installed app. Without a key of your own, the Android workflow signs with a
throw-away key each time, and you must uninstall the old version before
installing a new one.

Make a key once, on a computer with Java (for example the JDK from
[adoptium.net](https://adoptium.net/), or the one bundled with Android Studio):

```bash
keytool -genkeypair -v -keystore vortex-release.jks -alias tornyx -keyalg RSA -keysize 4096 -validity 36500 -storetype PKCS12
```

It asks for a password (use a long one) and for names, which can be anything.
Then turn the file into text for GitHub:

```bash
base64 -w0 vortex-release.jks > vortex-release.txt
```

(On a Mac: `base64 -i vortex-release.jks -o vortex-release.txt`. On Windows
PowerShell: `[Convert]::ToBase64String([IO.File]::ReadAllBytes("vortex-release.jks")) | Set-Content vortex-release.txt`.)

In the repository: **Settings → Secrets and variables → Actions → Secrets →
New repository secret**, and add:

| Secret | Value |
| --- | --- |
| `ANDROID_KEYSTORE_BASE64` | the contents of `vortex-release.txt` |
| `ANDROID_KEYSTORE_PASSWORD` | the password you chose |
| `ANDROID_KEY_ALIAS` | `tornyx` |

(`ANDROID_KEY_PASSWORD` too, if the key's password differs from the
keystore's.)

Keep `vortex-release.jks` and its password somewhere safe (a password
manager). If you lose them, the next version can only be installed after
uninstalling the app. Delete `vortex-release.txt` once the secret is saved.

The first release signed with your key also needs the old, debug-signed app
uninstalled once.

### Updates

From 1.3.1, when a new version is out, Tornyx shows **Tornyx 1.x is
available** at the bottom of the dashboard. From 1.5.1 it checks every time
the app opens or comes back to the screen, and every 3 hours while it stays
open (1.3.1 to 1.5.0 checked once a day). You can also check any time in
Settings → **App** → **Check for updates**.
Tap **Update**: Tornyx downloads it and Android asks you to confirm. The first
time, Android asks you to allow Tornyx to install apps: allow it, go back,
and tap **Update** again. Your settings are kept. **Later** hides the notice
until you next open the app.

**After 1.6.10 the app's id changed** from `io.github.metman2013.vortex` to
`org.tornyx.app` (the id Google Play will use). The update installs as a
second Tornyx next to the old one, and the settings don't carry over: set up
the new one, then uninstall the old one (long-press its icon → **App info →
Uninstall**; both are called Tornyx, the old one has your settings).

If it says the update was signed with a different key, the installed app
came from a build without your signing key: uninstall it and install the new
APK from the Releases page once.

### Build it

- **With a release:** **Actions → Release → Run workflow** builds the APK and
  attaches it to the release, along with the desktop installers and the
  Docker image.
- **On its own:** **Actions → Android app → Run workflow**. The APK is under
  the run's **Artifacts** (`tornyx-Android`), as a zip, with the Google Play
  bundle (`.aab`).

Locally, with Android Studio or the Android SDK installed:

```bash
cd android && ./gradlew assembleGithubRelease   # the .apk
cd android && ./gradlew bundlePlayRelease       # the .aab for Google Play
```

The build copies the dashboard (`web/`), the station providers
(`server/providers`, `server/lib`) and the shared settings files from
`desktop/` into the app, with the Android-only parts from `android/web/`.

The APK is written to `android/app/build/outputs/apk/github/release/` and the
bundle to `android/app/build/outputs/bundle/playRelease/`. The two builds
differ only in updates: the GitHub one checks GitHub Releases and installs new
versions itself; the Play one has no installer (Play doesn't allow it) and its
**Check for updates** button opens the Play Store page.

## Troubleshooting

| Problem | Fix |
| --- | --- |
| "App not installed" when updating | The new APK has a different signing key. Uninstall Tornyx, then install it again, and set up a signing key (above) so it doesn't happen again |
| Dashboard says it can't reach the data, or "access denied" | Open **⚙ Settings** and check the keys. The error is shown under the station name |
| Shows the wrong Ambient station | Settings → **Station MAC**, copied from ambientweather.net |
| Charts are short | History builds up while Tornyx is open, plus what your service provides when it starts |
| Server address: **Cannot load data** | Check the address in Settings. A home address (`http://192.168…`) works only on your home Wi-Fi |
| **Here** says the location is unavailable | Turn on Location in Android's quick settings, and allow it for Tornyx (Android Settings → Apps → Tornyx → Permissions), or choose a place in Tornyx settings |
| **Here** says NWS only covers the US | The National Weather Service has no data for that spot |
| Blank radar or map | Those load from the internet; check the connection. In the US, try Radar → *NOAA NEXRAD* |
