# Publishing Tornyx on the Microsoft Store

The Windows desktop app also comes as a Microsoft Store package,
`Tornyx-X.Y.Z-store.appx`, attached to every release. It isn't signed: the Store
signs it when you upload it, so it can't be installed by double-clicking. The
regular installer and portable `.exe` stay on GitHub as before.

The Store copy differs from the GitHub installer in only two ways:

- **Updates come from the Store.** Tornyx's own updater is turned off, and its
  Settings switch is hidden.
- **No "Start Tornyx when I sign in".** Windows doesn't let a Store app add
  itself to sign-in, so that switch is hidden too.

Partner Center identity (already in `desktop/package.json`, `build.appx`):

| | |
|---|---|
| Package/Identity/Name | `KoebleEffect.TornyxWeather` |
| Package/Identity/Publisher | `CN=B91A4D6C-087A-4954-86E2-2B5ECE9D9079` |
| Publisher display name | `KoebleEffect` |

## 1. Start a submission

In [Partner Center](https://partner.microsoft.com/dashboard): **Apps and games →
Tornyx Weather → Start your submission**.

## 2. Pricing and availability

- **Markets:** all markets is fine. (Weather alerts are US-only; everything
  else works anywhere.)
- **Visibility:** Public audience, discoverable.
- **Pricing:** Free. **Free trial:** No free trial.

## 3. Properties

- **Category:** News & weather (subcategory, if asked: Weather).
- **Privacy policy URL:** https://tornyx.org/privacy.html
- **Website:** https://tornyx.org
- **Support contact info:** https://github.com/metman2013/Tornyx/issues
- **Product declarations:** leave them all unchecked, except "This app has
  been tested to meet accessibility guidelines" if you want to claim it (the
  dashboard passes WCAG 2.1 AA checks; see https://tornyx.org/accessibility.html).
- **System requirements:** Windows 10 version 1809 or later, x64. Leave the
  hardware fields blank.

## 4. Age ratings

Answer the questionnaire (IARC) with **No** to everything, including violence,
language, user interaction and shared location. Category: **All other app
types**. Tornyx doesn't let users talk to each other, doesn't sell anything and
doesn't share the user's location; it shows the location of their own weather
station only on their own dashboard. The result should be "3+" / "Everyone".

## 5. Packages

Upload `Tornyx-X.Y.Z-store.appx` from the release. Partner Center checks that
the identity matches; if it says it doesn't, send the error over.

Device family: **Desktop** only.

## 6. Store listings (English (United States))

**Description:**

> Tornyx turns your personal weather station into a beautiful live dashboard on
> your PC: perfect on a second monitor, a wall display or full screen.
>
> It works with Ambient Weather, Ecowitt, Davis (WeatherLink and the serial
> logger), WeatherFlow Tempest, Weather Underground and more. Tornyx keeps your
> station's history on your own computer, so you get today's highs and lows,
> monthly and yearly charts, all-time records, trends and NOAA-style climate
> reports, built up from your own readings. You can import years of history
> from Cumulus.
>
> The background moves with the weather outside: clouds, rain, snow, fog and
> lightning, day and night. Live radar, National Weather Service alerts (US),
> your webcam or YouTube live stream, and a forecast line round it out.
>
> Tornyx can also share the dashboard with your phone, TV and other computers on
> your network, or on the internet through a free Cloudflare Tunnel, with no
> port forwarding.
>
> No account, no ads, no tracking. Your keys and readings stay on your computer.
> Tornyx is free and open source (MIT).
>
> No station yet? Tornyx starts with a demo station so you can look around.

**What's new in this version:** First release on the Microsoft Store.

**Product features** (one per line):

- Live dashboard for your own personal weather station
- Ambient Weather, Ecowitt, Davis, Tempest, Weather Underground and more
- Today, month, year, records and trends from your own history
- NOAA-style monthly and yearly climate reports
- A sky that moves with the weather outside
- Live radar and National Weather Service alerts (US)
- Webcam or YouTube live stream tile
- Share it on your network or online with a Cloudflare Tunnel
- Full-screen kiosk mode for wall displays
- No account, no ads, no tracking; free and open source

**Screenshots** (1366×768 or larger): the five in
[docs/msstore](msstore/) (year, month, records, trends, today). A screenshot of
the **Now** view on your own PC, with the radar showing, makes the best first
picture: press **Win+Shift+S** with Tornyx full screen (F11).

**Store logos:** the 1:1 box art (1080×1080 or 2160×2160) can be the app icon,
`desktop/build/icon.png`, scaled up, or skip it: the Store uses the package's
logo.

**Search terms:** weather station, weather dashboard, Ambient Weather, Ecowitt,
Davis, Tempest, wall display.

**Copyright:** © 2026 Tornyx contributors.

## 7. Submission options

Partner Center asks why the app needs the **runFullTrust** restricted
capability. Paste:

> Tornyx is a desktop app (Electron) packaged as MSIX. It runs a local web server
> for its dashboard, optionally serves it to other devices on the user's
> network, reads weather station hardware over USB/serial (Davis loggers) and
> can run Cloudflare's cloudflared to share the dashboard. These need a full
> trust desktop process.

**Notes for certification:**

> No account or hardware is needed to test. On first launch Tornyx shows a demo
> weather station and opens its Settings window; close Settings to see the
> dashboard. The tabs (Now, Today, Month, Year, Records, Trends) show the demo
> station's history. Windows Firewall may ask to allow Tornyx: it's optional
> (only needed to share the dashboard on the local network).

## 8. Submit

Click **Submit to the Store**. Microsoft's review usually takes a few days and
they email the result. If it fails, send the report over and we'll fix it.

## Updating later

Each release attaches a new `Tornyx-X.Y.Z-store.appx`. In Partner Center,
**Update** the submission, replace the package with the new one, fill in
"What's new", and submit. The Store version number must go up each time, which
releases already do. Store users get the update automatically.
