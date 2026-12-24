# Installing Tornyx

Pick the way that fits how you want to use it. All of them show the same
dashboard and work with the same weather stations.

| Guide | Best for | Data | Needs |
| --- | --- | --- | --- |
| [Linux VM or server](install-vm.md) | Proxmox / Hyper-V / VirtualBox VMs, LXC, Raspberry Pi | live (every 30 s) | an always-on Linux machine |
| [Docker & Portainer](install-docker.md) | home servers, NAS, existing Docker hosts | live (every 30 s) | Docker |
| [GitHub Pages](install-github-pages.md) | a free public website on your own domain | snapshots (~10 min) | a GitHub account |
| [Desktop app](install-desktop.md) ([publishing to the Microsoft Store](msstore.md)) | a Windows PC, Mac or Linux desktop; wall displays | live (every 30 s) | nothing else |
| [Phone & Android app](install-android.md) | your phone: a home-screen link to your site, or the self-contained Android app | live (~1 min) in the app | an Android phone, or any phone + a Tornyx site |
| [Google Play](google-play.md) | publishing the Android app on Google Play: console steps, data safety answers, closed test | | a Google Play developer account |
| [Roku TV](install-roku.md) ([publishing to the Roku store](roku-store.md)) | the weather on a TV; the screensaver is a separate package | live (every 30 s) from your server | a Roku + a Tornyx server |
| [Fire TV, Android TV, TV browsers](install-tv.md) | the same TV screen on Fire TV (Fire OS or Vega OS), Android TV / Google TV, or any TV's browser | live (every 30 s) | a Tornyx server (or the Android app's own station connection) |

You can combine them, for example Docker at home receiving your station's
uploads, with GitHub Pages reading live data from it
([step by step with a Cloudflare Tunnel](live-data-cloudflare-tunnel.md)).

Before you start, have your station's details ready: see
[Supported stations](../README.md#supported-stations) for which keys each
brand needs and where to get them. Every setting is explained in
[`.env.example`](../.env.example).

Not sure yet? Every option can run with demo data first (`DATA_SOURCE=demo`).

## Releases: one step updates everything

Pushing to `main` only builds test versions. Publishing a **GitHub Release**
(a tag like `v1.0.0`) is what ships a new version everywhere at once:

| Install | What a release does |
| --- | --- |
| GitHub Pages | the site switches to the release's code within a couple of minutes |
| Docker / Portainer | `:latest` (and `:1.0.0`) are published; `docker compose pull && docker compose up -d` or *Re-pull image* in Portainer picks it up |
| Linux VM | re-running the installer installs the latest release |
| Desktop app | Windows, macOS and Linux installers are built and attached to the release |
| Android app | the `.apk` is built and attached to the release |

**To release:** repository page → **Releases** → **Draft a new release** →
**Choose a tag** → type the new version (e.g. `v1.0.0`) → **Create new tag** →
**Generate release notes** → **Publish release**. Use a higher number each
time (`v1.0.1` for fixes, `v1.1.0` for new features).

**Or in one click:** **Actions** → **Release** → **Run workflow** → enter the
version (e.g. `1.0.0`). It tags `main`, publishes the release with generated
notes and starts the Docker, desktop app and Pages builds. This also works
where you can't create releases yourself, such as a phone or an automated
session that may only start workflows.

Docker and VM installs update when *you* pull or re-run the installer; they
never update themselves behind your back.
