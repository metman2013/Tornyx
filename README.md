# Vortex

An ambient, wall-display-friendly weather dashboard for your personal
weather station (Ambient Weather, Ecowitt, Davis, Tempest, or anything that
reports to Weather Underground, or no station at all), with a live animated
sky that matches the weather, free radar, and NWS alerts and forecast.

Run it however suits you. **Step-by-step guides are in [`docs/`](docs/README.md):**

| Option | Best for | Data freshness | Guide |
| --- | --- | --- | --- |
| Linux VM or server | Proxmox, Hyper-V, VirtualBox, LXC, Raspberry Pi | live (30 s) | [install-vm.md](docs/install-vm.md) |
| Docker / Portainer | home server, NAS, existing Docker host | live (30 s) | [install-docker.md](docs/install-docker.md) |
| GitHub Pages | free public site on your own domain | ~10 min snapshots, or live from your server | [install-github-pages.md](docs/install-github-pages.md) |
| Desktop app | Windows PC, Mac or Linux desktop; wall displays | live (30 s) | [install-desktop.md](docs/install-desktop.md) |
| Phone / Android app | home screen on Android or iPhone; the Android app works on its own like the desktop app | live (~1 min) | [install-android.md](docs/install-android.md) |

## What's on the screen

- **Big current temperature**, feels-like, today's high/low, 24 h sparkline, 1 h change
- **Wind compass** with an animated arrow, 10-minute average, gusts, max gust, Beaufort scale
- **Animated radar**: [RainViewer](https://www.rainviewer.com/) (worldwide) or NOAA NEXRAD via [IEM](https://mesonet.agron.iastate.edu/) (US)
- Humidity and dew-point comfort, pressure with 3 h trend, rain totals (rate, last hour, 24 h, today, event, week, month, year, last rain)
- Sun & UV with sunrise and sunset, indoor conditions, air quality (PM2.5 → AQI), lightning (shown only if your station reports them)
- Interactive 24 h charts: temperature/dew point, wind/gust, pressure, rain, solar/UV
- **Sun & Moon**: dawn, sunrise, sunset, dusk, day length and daylight (and how it changed since yesterday), the sun's place on its arc, moonrise, moonset, phase, illumination, next full and new moon
- **Today and Yesterday** views: highs and lows with their times, averages, wind, rain and sun for each day
- **Daily records**: a summary of every day, kept for good (`DATA_DIR/daily.json`), with **Month**, **Year**, **Records** (all time, per year, per calendar month) and **Trends** views. With Ambient Weather, past days are filled in from its archive in the background, as far back as it goes (`DAILY_BACKFILL=false` turns that off)
- **Settings page on the server** (`/admin/`): change the station, keys, display, camera and more from a browser, then it restarts itself to apply them. Home network only (never through the tunnel); password optional
- **Live camera** (optional, off by default): a YouTube live stream on the dashboard (`CAMERA_ENABLED`, `CAMERA_URL`)
- **NWS alerts banner and forecast** (US locations)
- **Weather background**: an animated sky matching what's happening now (sun and moon at
  their real position and phase, stars, drifting clouds, rain, snow, lightning, fog, wind),
  or your own photos per condition ([how](web/backgrounds/README.md)). Visitors can switch
  to a temperature-coloured or plain background.
- °F/°C toggle, full-screen button, `?kiosk` mode for wall displays ([kiosk notes](deploy/kiosk.md))

No accounts or keys are needed for radar, maps or forecasts.

## Supported stations

Set `DATA_SOURCE` (or just fill in one provider's keys and it's picked automatically):

| `DATA_SOURCE` | Stations | What you need | History on start-up |
| --- | --- | --- | --- |
| `ambient` | Ambient Weather | API key + application key from [ambientweather.net/account](https://ambientweather.net/account) | 24 h |
| `ecowitt` | Ecowitt and Fine Offset rebrands (Froggit, Sainlogic, Misol…) | Application key, API key and MAC from [ecowitt.net](https://www.ecowitt.net) | 24 h |
| `wunderground` | **Any brand that uploads to Weather Underground** (AcuRite, La Crosse, Davis, WeeWX, Meteobridge…) | Free PWS API key from [wunderground.com/member/api-keys](https://www.wunderground.com/member/api-keys) + station ID | 24 h |
| `weatherlink` | Davis Vantage Pro2 / Vue via WeatherLink Live, Console or EnviroMonitor | v2 API key + secret and station ID from [weatherlink.com](https://www.weatherlink.com/account) | 24 h with WeatherLink Pro |
| `tempest` | WeatherFlow Tempest | Personal access token from [tempestwx.com/settings/tokens](https://tempestwx.com/settings/tokens) + station ID | 24 h |
| `openmeteo` | **No station needed**: model data for any location | `LATITUDE` and `LONGITUDE` | 24 h |
| `local` | Anything that can upload to a custom server (see below) | Nothing: no cloud, no keys | builds up as it runs |
| `demo` | Generated data | Nothing | 24 h |

### Local uploads (no cloud)

Many consoles and gateways can send readings straight to Vortex on your LAN.
Use `DATA_SOURCE=local`, or `LOCAL_INGEST=true` to combine with a cloud provider.

| Station / software | Setting | Value |
| --- | --- | --- |
| Ambient Weather (awnet app → *Customized*) | Protocol Ambient Weather, Path | `/data/report/?` |
| Ecowitt / Fine Offset (WS View Plus → *Customized*) | Protocol Ecowitt, Path | `/data/report/` |
| Anything that speaks the Weather Underground upload protocol (WeeWX, Cumulus, Meteobridge, many consoles) | Upload URL | `http://<vortex-host>:8080/weatherstation/updateweatherstation.php` |

Server/IP is the machine running Vortex, port `8080`, interval 16–60 s.
Set `INGEST_PASSKEY` to only accept uploads with that PASSKEY / station ID.

Adding another provider is one file in [`server/providers/`](server/providers/):
export `current()` and `history()` returning readings with Ambient-style field
names (`tempf`, `humidity`, `windspeedmph`, …) and register it in `index.js`.

All settings are in [`.env.example`](.env.example). Blank station name and
location fall back to what your provider has on file for the station. Published
coordinates are rounded to about 1 km (`COORD_PRECISION`).

## Quick start

Full details, updating and troubleshooting are in the [install guides](docs/README.md).

**Docker** ([guide](docs/install-docker.md), including Portainer):

```bash
git clone https://github.com/metman2013/Vortex && cd Vortex
cp .env.example .env        # choose DATA_SOURCE and add your keys
docker compose up -d --build
```

**Portainer:** add a stack from [`deploy/portainer-stack.yml`](deploy/portainer-stack.yml)
and set your settings as environment variables ([guide](docs/install-docker.md#option-b-portainer)).

**Linux VM / server** ([guide](docs/install-vm.md)): Ubuntu 24.04, Debian 12 or Fedora:

```bash
curl -fsSL https://raw.githubusercontent.com/metman2013/Vortex/main/deploy/install.sh | sudo bash
# while the repository is private: clone it, then  sudo bash deploy/install.sh
```

**GitHub Pages** ([guide](docs/install-github-pages.md)): Settings → Pages → Source
*GitHub Actions*, add your station's keys as Actions secrets, run the **Pages**
workflow, then point a `CNAME` (e.g. `vortex` → `<user>.github.io`) at it.
The site runs your latest GitHub **Release**; the data refreshes every ~10 minutes.

**Desktop app** ([guide](docs/install-desktop.md)): run the **Desktop app**
workflow (or download a Release) and install `Vortex-Weather-…-win-x64.exe`.

**Phone** ([guide](docs/install-android.md)): the dashboard fits phone screens and
can be added to the home screen from the browser. Or install the Android app,
`Vortex-Weather-…-android.apk` from a Release: enter your station's keys in its
settings and it works on its own, like the desktop app.

## Development

```bash
npm run demo   # http://localhost:8080 with generated data
npm test
```

No npm dependencies: the server uses only Node's standard library and the
front end is plain ES modules (Leaflet is vendored in `web/vendor`).

### API

| Endpoint | |
| --- | --- |
| `GET /api/config.json` | station name, location, display options |
| `GET /api/current.json` | latest reading (Ambient field names, imperial units) |
| `GET /api/history.json?hours=24` | readings at ≥1-minute spacing |
| `GET /healthz` | health and data age |
| `GET/POST /data/report/`, `/weatherstation/updateweatherstation.php` | station uploads (Ambient / Ecowitt / WU protocols) |

## Credits

Sky conditions and the no-station option use [Open-Meteo](https://open-meteo.com/)
(free for non-commercial use). Radar © [RainViewer](https://www.rainviewer.com/) or NOAA NEXRAD via Iowa
Environmental Mesonet. Maps © [Esri](https://www.esri.com/), HERE, Garmin,
[OpenStreetMap](https://www.openstreetmap.org/copyright) contributors. Forecasts and alerts
from the [National Weather Service](https://www.weather.gov/). Map rendering by
[Leaflet](https://leafletjs.com/).

MIT licensed.
