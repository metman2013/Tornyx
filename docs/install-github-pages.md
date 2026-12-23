# Publish on GitHub Pages (with your own domain)

Puts your dashboard on the web for free, for example at
**https://weather.example.com**, with no server of your own. A GitHub Actions
job fetches your station's data about every 10 minutes and publishes it with
the site. Your API keys stay in GitHub's encrypted secrets; visitors only
ever get the weather readings.

**Good to know first**

- **Free GitHub accounts can only use Pages on public repositories.** A
  private repository needs GitHub Pro, Team or Enterprise. Making Tornyx public
  is safe: no keys are stored in the code.
- **Actions minutes:** public repositories get unlimited free minutes. On a
  private one, every run is billed (about 2 minutes per refresh), so a 10-minute
  refresh would use roughly 8,600 minutes a month, more than the included
  2,000 (Free) or 3,000 (Pro). For a private repository, refresh hourly instead
  (see [Change how often it refreshes](#change-how-often-it-refreshes)).
- Pages shows **snapshots**, not live data. GitHub runs scheduled jobs on a
  best-effort basis, so gaps of 10–30 minutes happen. For live data, see
  [Live data from your own server](#live-data-from-your-own-server).
- Local station uploads need a running server, so on Pages use a cloud
  provider (Ambient, Ecowitt, Weather Underground, WeatherLink, Tempest) or
  `openmeteo`.

## 1. Turn on Pages

In the repository on GitHub: **Settings → Pages → Build and deployment →
Source: GitHub Actions**.

(Using Tornyx for your own station? **Fork** the repository first and do all
of this in your fork.)

## 2. Add your station's keys as secrets

**Settings → Secrets and variables → Actions → Secrets tab → New repository secret.**
Add the ones for your station (names must match exactly):

| Station | Secrets |
| --- | --- |
| Ambient Weather | `AMBIENT_API_KEY`, `AMBIENT_APPLICATION_KEY` (and `AMBIENT_MAC_ADDRESS` if you have several stations) |
| Ecowitt | `ECOWITT_APPLICATION_KEY`, `ECOWITT_API_KEY`, `ECOWITT_MAC` |
| Weather Underground | `WU_API_KEY`, `WU_STATION_ID` |
| Davis WeatherLink.com | `WEATHERLINK_API_KEY`, `WEATHERLINK_API_SECRET` (and `WEATHERLINK_STATION_ID` if you have several). A WeatherLink Live read on your own network (`wll`) can't be reached from GitHub: run a home server and make the site live from it with the [tunnel guide](live-data-cloudflare-tunnel.md) |
| WeatherFlow Tempest | `TEMPEST_TOKEN`, `TEMPEST_STATION_ID` |
| No station | none: set the `DATA_SOURCE`, `LATITUDE` and `LONGITUDE` variables below |

Where each key comes from: see the [station table](../README.md#supported-stations).

## 3. Optional: settings as variables

Same page, **Variables tab → New repository variable**. All optional:

| Variable | Example | Purpose |
| --- | --- | --- |
| `DATA_SOURCE` | `ambient` | which provider to use (otherwise picked from the secrets present) |
| `STATION_NAME` | `Backyard Weather` | title at the top |
| `STATION_TAGLINE` | `Somewhere, NJ` | subtitle |
| `LATITUDE`, `LONGITUDE` | `40.71`, `-74.00` | only needed if your provider doesn't supply them |
| `TIMEZONE` | `America/New_York` | normally automatic |
| `UNITS` | `imperial` or `metric` | default units (visitors can switch) |
| `BACKGROUND` | `weather`, `temperature`, `minimal` | default background |
| `RADAR_PROVIDER` | `rainviewer` or `nexrad` | radar source |
| `FOOTER_LINKS` | `My blog\|https://example.com/blog` | extra footer links, comma-separated `Label\|URL` |
| `CAMERA_ENABLED` | `true` | show the live camera card (off by default) |
| `CAMERA_URL` | `https://www.youtube.com/channel/UC…` | YouTube channel link (shows its current live stream) or live video link |
| `CAMERA_TITLE` | `Backyard` | camera card title (optional) |
| `WEBCAM_ENABLED` | `true` | show the webcam picture card (off by default; can be on with the camera) |
| `WEBCAM_URL` | `https://example.com/webcam.jpg` | the picture. A public https address loads straight from there; anything else (a local camera, a file) is fetched through your server's `/api/webcam.jpg`, so it needs `REMOTE_API_URL` |
| `WEBCAM_TITLE` | `Back yard` | webcam card title (optional) |
| `WEBCAM_REFRESH` | `60` | seconds between reloads (10–3600) |
| `PAGES_CNAME` | `weather.example.com` | your custom domain (see step 5) |

## 4. Publish

**Actions tab → Pages → Run workflow → Run workflow** (on `main`). After about
a minute the run shows the site address. With no keys set it publishes demo
data, which is a good first test.

From then on the weather data refreshes every ~10 minutes by itself.

### Releases control what's live

The site runs the code of your **latest GitHub Release**, so work in progress
on `main` never changes the public site by accident:

| What happens | What the site shows |
| --- | --- |
| You publish a Release (e.g. `v1.1.0`) | that release's code, within a couple of minutes |
| Every ~10 minutes | fresh weather data, still on the latest release's code |
| You push to `main` | nothing changes on the site |
| No release exists yet | the code on `main` (so a new site works straight away) |

**To publish a release:** repository page → **Releases** (right-hand side) →
**Draft a new release** → **Choose a tag** → type a new version such as
`v1.0.0` → **Create new tag** → target `main` → **Generate release notes** →
**Publish release**. The same tag also builds the desktop app installers and
attaches them to the release. Or: **Actions → Release → Run workflow** with
the version, which does all of this in one step.

To try a branch or tag on the live site without releasing it: **Actions →
Pages → Run workflow** and enter it in *Branch or tag to publish*. The next
scheduled refresh switches back to the latest release.

## 5. Use your own domain (weather.example.com)

1. **DNS:** at the DNS provider for `example.com`, add a record:

   | Type | Name / Host | Value / Target |
   | --- | --- | --- |
   | `CNAME` | `tornyx` | `metman2013.github.io` |

   If the domain is on Cloudflare, set the record to **DNS only** (grey cloud)
   so GitHub can issue the HTTPS certificate.
2. **GitHub:** Settings → Pages → **Custom domain** → `weather.example.com` → Save.
   Wait for the DNS check to pass (minutes to an hour).
3. Tick **Enforce HTTPS** once it's offered.
4. Recommended: verify the domain for your account (your profile **Settings →
   Pages → Add a domain**, enter `example.com`) so nobody else can claim subdomains of `example.com` on GitHub.
5. Optionally set the `PAGES_CNAME` variable to `weather.example.com`.

### Moving the site to a new address

For example from `old-weather.example.com` to `weather.example.com`. GitHub serves a
Pages site on one custom domain only, so the old address stops working unless
you forward it (step 5).

1. **DNS:** add the new `CNAME` record (`tornyx` → `metman2013.github.io`,
   DNS only), as above.
2. **Your server first** (if the site shows live data from it): let both
   addresses read it, then restart it:
   `CORS_ORIGIN=https://weather.example.com,https://old-weather.example.com`
   (in Portainer: the stack's environment variables → *Update the stack*; or
   the server's settings page).
3. **GitHub:** Settings → Pages → **Custom domain** → the new address → Save.
   When the certificate is ready, tick **Enforce HTTPS**. If you set the
   `PAGES_CNAME` variable, change it to the new address too.
4. **Apps:** in the desktop and Android apps' settings, change the website
   address if one of them shows the site.
5. **Forward the old address** (Cloudflare): set the old record (`vortex`) to
   **Proxied** (orange cloud), then **Rules → Redirect Rules → Create rule**:
   *Hostname equals* `old-weather.example.com` → *Dynamic* redirect to
   `concat("https://weather.example.com", http.request.uri.path)`, status `301`,
   *Preserve query string* on. Old links and bookmarks then land on the new site.
6. Once everything uses the new address, `CORS_ORIGIN` can go back to just
   `https://weather.example.com`.

The API address the page reads (`REMOTE_API_URL`, e.g. `weather-api.example.com`)
is separate and visitors never see it, so it can stay as it is. To rename it
too: add the new public hostname to the Cloudflare tunnel (same service),
change `REMOTE_API_URL`, run the Pages workflow, then remove the old hostname.

## 6. Custom background photos (optional)

Commit photos named after a weather scene (`rain.jpg`, `clear-night.jpg`,
`storm.webp`, …) to `web/backgrounds/`. See the
[naming guide](../web/backgrounds/README.md). They're published on the next run.

## Change how often it refreshes

The schedule is read from `main`, so commit this change to `main` (no release needed).

Edit `.github/workflows/pages.yml`:

```yaml
  schedule:
    - cron: "*/10 * * * *"   # every 10 minutes (public repos)
    # - cron: "0 * * * *"    # hourly (private repos, to save Actions minutes)
```

GitHub pauses scheduled workflows in public repositories after 60 days with
no commits; re-enable it from the Actions tab if that happens.

## Live data from your own server

If Tornyx also runs at home ([Docker](install-docker.md) or
[VM](install-vm.md)), the Pages site can read live data from it instead of
snapshots. **Step-by-step with a Cloudflare Tunnel (no router changes):
[live-data-cloudflare-tunnel.md](live-data-cloudflare-tunnel.md)**, using
[`deploy/docker-compose.tunnel.yml`](../deploy/docker-compose.tunnel.yml). In short:

1. Expose your server over **HTTPS**, e.g. a Cloudflare Tunnel or a reverse
   proxy such as Caddy or Nginx Proxy Manager, at something like
   `https://weather-api.example.com`.
2. On the server set `CORS_ORIGIN=https://weather.example.com` and restart it.
3. Add the repository variable `REMOTE_API_URL` = `https://weather-api.example.com/api/`.
4. Run the Pages workflow again.

The Month, Year, Records and Trends views read the server's daily records
live. Each Pages run also copies them into the snapshot, so they still show
(as of that run) while the server is offline.

## Troubleshooting

| Symptom | Fix |
| --- | --- |
| Site shows "Demo data" | Secrets missing or misnamed. Check the run log of the *Station snapshot* step |
| Run fails with *access denied - check your keys* | The key values are wrong or were revoked |
| Run fails with *rate limited (429)* | Another app is using the same keys heavily; it recovers on the next run |
| Custom domain stuck on "DNS check in progress" | Check the CNAME record; on Cloudflare turn the proxy off |
| "Station report · hours ago" | GitHub runs scheduled workflows late or rarely, especially on quiet repositories. For live data, serve it from home: [live-data-cloudflare-tunnel.md](live-data-cloudflare-tunnel.md) |
