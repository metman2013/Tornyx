# Tornyx on a Roku TV

The Roku app shows your station's weather on the TV, full screen, and can be
the Roku's **screensaver**, so the TV shows your weather whenever it sits idle.

![Tornyx on a Roku: current conditions, a weather alert, the webcam and tiles](images/roku-dashboard.jpg)

It shows:

- the temperature, feels-like, conditions, and today's high and low with times;
- wind (with a direction arrow), today's rain, pressure and its trend,
  humidity, and UV or the indoor temperature;
- the station's one-line forecast;
- National Weather Service alerts (US) as a red, orange or yellow banner;
- a panel on the right: the webcam picture, the radar map (the dashboard's
  radar source, playing the latest frames and holding on the newest) and the
  last 24 hours of temperature. By default it shows the webcam if your server
  has one set up, otherwise the radar, taking turns with the chart every 15
  seconds. Press **\*** to choose (below).
- a moving sky behind it all, like the web dashboard's: clouds drifting with
  the wind, rain or snow falling, fog, and lightning in a storm, over the sky
  for the time of day.

The YouTube live camera can't be shown: Roku apps can only play direct video
streams.

**It needs a Tornyx server** (1.7.1 or later) to read from. The Roku doesn't
talk to your station itself. Any of these works:

| Server | Address to enter on the Roku |
|---|---|
| Docker / Portainer, a Linux server or VM | `http://<server's IP>:<port>`, e.g. `http://192.168.1.20:8082` |
| The desktop app (Windows, Mac, Linux) | `http://<computer's IP>:<port>` (Settings shows the port) |
| Through your Cloudflare tunnel | your tunnel's address, e.g. `https://tornyx-api.example.com` |
| Your GitHub Pages site | the site's address, e.g. `https://weather.example.com` (updates every ~10 minutes, like the site) |

## 1. Turn on developer mode (once)

Roku only installs apps that aren't in its store when developer mode is on.

1. On the Roku remote press **Home** three times, **Up** twice, then
   **Right, Left, Right, Left, Right**.
2. The *Developer Settings* screen opens. Note the address it shows, such as
   `http://192.168.1.45`. That's the Roku's address.
3. Choose **Enable installer and restart**, accept the agreement, and set a
   **web server password**. The Roku restarts.

You can find the Roku's address later in **Settings → Network → About**.

## 2. Install the app

1. Download `Tornyx-<version>-roku.zip` from the
   [latest release](https://github.com/metman2013/Tornyx/releases/latest) on
   a computer on the same network. Don't unzip it.
2. On that computer, open the Roku's address (`http://192.168.1.45`) in a
   browser. Sign in with the user **rokudev** and the password from step 1.
3. Under **Development Application Installer**, choose the `.zip` and click
   **Install** (or **Replace**, when updating). Tornyx opens on the TV.

## 3. Connect it to your server

1. The first time, press **OK** and choose **Enter my Tornyx server's
   address**. Type it with the on-screen keyboard (see the table above) and
   choose **Connect**. (**Try the demo station** shows sample weather
   instead, to try the app.)
2. Tornyx checks the address and shows the dashboard. It remembers it, also
   after a restart.

## Settings (the \* button)

Press **\*** (the options button) on the remote:

- **Change the server address**, or **Show the demo station**.
- **Change the right-hand panel:**
  - **Automatic** (the default): the webcam if the server has one set up,
    otherwise the radar, either one taking turns with the 24-hour chart.
  - **Webcam**, **Radar** or **24-hour chart**: just that one.
  - **Take turns: all of them**: the webcam, radar and chart in turn.

  The radar follows the server's radar settings (on or off, RainViewer or
  NEXRAD, zoom). If the server has no webcam or radar, the chart shows
  instead.

## 4. Use it as the screensaver (optional)

On recent Roku OS versions (for example Roku OS 16), an app installed in
developer mode **isn't listed** as a screensaver: only apps from the Roku
Channel Store are. Until Tornyx is in the store ([roku-store.md](roku-store.md)),
leave the app open instead and turn off Roku's screensaver (**Change wait
time → Disable screensaver**). Tornyx moves its layout a little every few
minutes, so it's safe to leave on screen.

The screensaver is a separate download, **Tornyx Weather Screensaver**
(`Tornyx-X.Y.Z-roku-screensaver.zip`), because Roku doesn't allow one channel
to be both. Once it's installed from the Channel Store:

1. On the Roku: **Settings → Theme → Screensaver** (on some models
   **Screensavers**).
2. Choose **Tornyx Weather**. **Change wait time** sets how soon it starts.
3. To show your own station, open **Custom settings** there and enter your
   server's address. Until then it shows the demo station.

**To change it or turn it off:** go back to **Settings → Theme → Screensaver**
and pick another one, such as one of Roku's own. Some models also list
**Disabled**, which turns the screensaver off. Tornyx is only the screensaver
if you chose it there; installing the app doesn't change it.

## Updates

The developer-mode app doesn't update by itself. To update, download the new
release's `.zip` and **Replace** it in the Roku's installer page (step 2).
Your server address is kept.

## Good to know

- **One app at a time:** developer mode holds one sideloaded app. Installing
  another one replaces Tornyx.
- **Burn-in:** everything shifts by a few pixels every few minutes, so a TV
  that shows Tornyx all day doesn't keep a ghost of it.
- **Home network:** a server address like `http://192.168.…` only works while
  the Roku is on that network. Use the tunnel address for a Roku elsewhere.
- **Units:** the Roku uses the server's units (imperial or metric). The clock
  uses the Roku's own time zone.

## Troubleshooting

| What you see | What to do |
|---|---|
| "Couldn't connect … couldn't connect" | Check the address and port, and that the server is running. Open `http://<server>:<port>/api/tv.json` in a browser on the same network: it should show text starting with `{"station"`. |
| "… has no TV data. Update Tornyx on the server" | The server is older than 1.7.1. Update it (Docker: pull the new image and redeploy). |
| "Last reading … is the station online?" | The server is fine but hasn't had a reading from the station for 15 minutes or more. Check the server's dashboard. |
| No alert banner during a warning | Alerts come from the National Weather Service for the station's location (US only), checked every 5 minutes. They're off if NWS alerts are turned off on the server. |
| The webcam doesn't show | The Roku loads the picture through the server (`/api/webcam.jpg`) or from its internet address. Check that it shows on the web dashboard. |

## Build it yourself

```bash
scripts/build-roku.sh 1.7.1 dist   # writes dist/Tornyx-1.7.1-roku.zip
```

The app is in `roku/`: BrightScript and SceneGraph, with the Inter font
(SIL Open Font License, `roku/fonts/OFL.txt`). It reads `<server>/api/tv.json`,
which the server works out from the dashboard's own code
(`server/lib/tv.js`), so the TV and the web page say the same thing.
