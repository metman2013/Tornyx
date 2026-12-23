# Publishing Tornyx on the Roku Channel Store

These are the steps to put Tornyx in the Roku Channel Store. Roku doesn't allow
one channel to be both an app and a screensaver, so Tornyx is **two store
listings**, built from the same code and signed with the same key:

- **Tornyx Weather**, the app: `Tornyx-X.Y.Z-roku.zip`. Do this one first.
- **Tornyx Weather Screensaver**: `Tornyx-X.Y.Z-roku-screensaver.zip`. Same
  steps, once the app is in; see [The screensaver](#the-screensaver) below.

You'll need:

- your Roku in developer mode (you already have this from
  [install-roku.md](install-roku.md));
- the release's `Tornyx-X.Y.Z-roku.zip`;
- about an hour, then Roku's review, which usually takes from a few days to a
  couple of weeks.

Roku changes its dashboard's wording now and then. If a button has a slightly
different name, look for the nearest match.

## 1. Make a Roku developer account

1. Go to **developer.roku.com** and sign in with the Roku account your TV uses.
2. Enroll in the developer program. It's free. You'll be asked for the
   developer name the store shows ("Offered by"): use **Tornyx** or your own
   name.

## 2. Make a signing key on your Roku (once)

Roku only accepts apps signed with a key that lives on a Roku. You make it once,
then use it for every update.

1. Find the Roku's IP address: **Settings → Network → About** (yours is shown
   under System info).
2. Open a telnet connection to port 8080 on the Roku:
   - **Windows:** turn on *Telnet Client* (Control Panel → Programs → Turn
     Windows features on or off), then in Command Prompt run
     `telnet ROKU-IP 8080`. Or use PuTTY: connection type *Telnet*, port 8080.
   - **Mac or Linux:** `nc ROKU-IP 8080` in Terminal.
3. Type `genkey` and press Enter. After a few seconds it prints a **Password**
   and a **DevID**.
4. **Save both somewhere safe**, for example a password manager. Every future
   update must be signed with this same key, and Roku has no way to recover it.

## 3. Package the app (each release)

1. Open `http://ROKU-IP` in a browser and sign in with the developer password you
   chose when you turned on developer mode.
2. Upload and **Install** the release's `Tornyx-X.Y.Z-roku.zip` (or **Replace**
   the one already there).
3. Click **Packager** (or **Utilities → Packager**).
4. Enter the app name and version, such as `Tornyx Weather` and `1.7.7`, and the
   **Password** from `genkey`. Click **Package**.
5. Download the **.pkg** file it makes. Keep every `.pkg` with the key's password.
   If the Roku is ever reset, the key can be put back from an old `.pkg` with
   **Rekey** on the same page.

## 4. Create the channel in the dashboard

On **developer.roku.com**, open the dashboard and add a new **public** channel
(app) named **Tornyx Weather**. Then fill in its sections.

### Store listing

| Field | What to enter |
|---|---|
| Name | Tornyx Weather |
| Category | Weather (under News & Weather) |
| Short description | Your own weather station, live on your TV. |
| Language | English |
| Classification | General audience. No ads, no in-app purchases, no video or audio. |
| Privacy policy | https://tornyx.org/privacy.html |
| Website | https://tornyx.org |
| Support | https://github.com/metman2013/Tornyx/issues. If an email is required, use an address you're happy to have public (not your personal one), such as a forwarding address on tornyx.org. |

**Long description:**

> Tornyx Weather puts your home weather station on the big screen. Connect it to
> your free Tornyx server (the desktop app, Docker or a Linux server) and see the
> temperature, feels-like, today's high and low, wind with direction, rain,
> pressure and its trend, humidity, UV, and a one-line forecast worked out from
> your station's readings.
>
> The background moves with the weather outside: clouds drift with the wind, and
> rain, snow, fog and lightning appear when they're happening. A panel shows your
> webcam, the live radar map, or the last 24 hours of temperature. National
> Weather Service alerts appear as a banner (US).
>
> Works with Ambient Weather, Ecowitt, Davis WeatherLink, Tempest, Weather
> Underground and more, through Tornyx (free and open source, tornyx.org). No
> station yet? Try the demo station.

### Artwork

| Item | File |
|---|---|
| Channel poster (FHD, 540×405) | `roku/images/icon_focus_fhd.png` |
| Channel poster (HD, 290×218) | `roku/images/icon_focus_hd.png` |
| Screenshots (1920×1080) | `docs/roku-store/screenshot-1.jpg` to `screenshot-4.jpg` |

If the dashboard asks for a different size, open the file in any image editor
and resize it (keep the same shape).

### Package

Upload the `.pkg` from step 3.

### Notes for Roku's reviewers

Roku's testers don't have a weather station, so tell them how to see the app
working. Paste this into the test or certification notes:

> Tornyx shows data from the user's own weather station server. To test without
> one: launch the app, press OK, and choose "Try the demo station". It shows
> a demo station with sample data that updates through the day. Press * at any time for settings (server address,
> right-hand panel).

## 5. Submit

Check the preview, then **Submit for certification** (or **Publish**). Roku tests
the app and emails you. If it's rejected, the email says why: send the reason
over and we'll fix it.

## After it's approved

1. On your Roku, install **Tornyx Weather** from the Channel Store.
2. Remove the developer copy: open `http://ROKU-IP` and click **Delete**, or
   turn developer mode off.
3. Open the store app and enter your server address again. The store copy
   doesn't share settings with the developer copy.


## Updating later

For each new release: package the new `.zip` with the same key (step 3), upload
the new `.pkg` to the channel in the dashboard, and submit it. Updates go
through Roku's review too. Once approved, Rokus update the app by themselves.

## The screensaver

Once the app is approved, publish the screensaver the same way, as a second
public channel:

1. Install `Tornyx-X.Y.Z-roku-screensaver.zip` on the Roku in developer mode
   and package it (step 3) with the **same** `genkey` password. Name it
   `Tornyx Weather Screensaver`.
2. In the dashboard, add another public channel, **Tornyx Weather
   Screensaver**, in the **Screensavers** category. Use the same privacy,
   terms and support links and the same poster art. Upload its `.pkg`.
3. Store text:
   - Short description: *Your own weather station as your Roku screensaver.*
   - Long description: *Show your home weather station whenever your TV sits
     idle: the temperature, wind, rain, pressure and the day's high and low over
     a sky that moves with the weather outside. Choose your Tornyx server in the
     screensaver's settings, or watch the demo station.*
4. Reviewer notes:

   > Select it in Settings → Theme → Screensavers → Tornyx Weather. With no
   > server set, it shows a demo station with sample data. Custom settings opens
   > the setup, where "Try the demo station" or a Tornyx server address can be
   > chosen; Back closes it.

To use it once it's approved: **Settings → Theme → Screensavers → Tornyx
Weather**. To point it at your own server, open **Custom settings** there and
enter your server's address.
