# Install with Docker (and Portainer)

Runs Tornyx as a container on any Docker host: a home server, a NAS
(Synology, Unraid, TrueNAS), a Raspberry Pi 4/5, or a VM. The image (Node.js on Alpine Linux) works on `amd64` and `arm64`.

**You'll end up with:** the dashboard at `http://<docker-host>:8080`,
restarting automatically, with history kept in a Docker volume.

- [Option A: Docker Compose](#option-a-docker-compose)
- [Option B: Portainer](#option-b-portainer)
- [Option C: plain `docker run`](#option-c-plain-docker-run)

## About the image

The Docker workflow publishes `ghcr.io/metman2013/tornyx` with these tags:

| Tag | Is |
| --- | --- |
| `latest` | the newest **release** (what the compose files use) |
| `1.2.3`, `1.2` | a specific release, if you want to pin one (`TORNYX_TAG=1.2.3` in Portainer) |
| `edge` | the newest commit on `main`, for testing; may be unfinished |

So `docker compose pull` only picks up something new after a release. While the repository is **private**, that image is private too,
so you have three choices:

1. **Build it yourself** from a clone (Option A does this automatically). Nothing else is needed.
2. **Log in to GitHub's registry** on the Docker host:
   `docker login ghcr.io` with your GitHub username and a classic token with the `read:packages` scope.
3. **Make the image public**: GitHub → your profile → *Packages* → `tornyx` →
   *Package settings* → *Change visibility* → Public. Anyone can then pull it, and
   none of your keys are in the image.

## Option A: Docker Compose

```bash
git clone https://github.com/metman2013/Tornyx.git   # sign in with a token while the repo is private
cd Tornyx
cp .env.example .env
nano .env        # choose DATA_SOURCE and add your station's keys (see below)
docker compose up -d --build
```

Open `http://<docker-host>:8080`.

Want to see it before setting up your station? Put `DATA_SOURCE=demo` in `.env`.

| Task | Command (in the `Tornyx` folder) |
| --- | --- |
| Logs | `docker compose logs -f` |
| Change settings | edit `.env`, then `docker compose up -d` |
| Update | `git pull && docker compose up -d --build` |
| Stop / remove | `docker compose down` (add `-v` to also delete history) |

Prefer a guided install? On a Debian/Ubuntu/Fedora host,
`sudo bash deploy/install.sh --docker` from the clone installs Docker if
needed, creates `/opt/tornyx/.env` and starts the container.

## Option B: Portainer

Uses [`deploy/portainer-stack.yml`](../deploy/portainer-stack.yml). Every
setting in it is an environment variable with a default, so you can fill it
in from Portainer's screen.

1. If the image is still private, add the registry first: **Registries → Add
   registry → Custom registry**, URL `ghcr.io`, your GitHub username, and a
   token with `read:packages` as the password.
2. **Stacks → Add stack**, name it `tornyx`.
3. Choose how Portainer gets the file:
   - **Web editor:** paste the contents of `deploy/portainer-stack.yml`, or
   - **Repository:** URL `https://github.com/metman2013/Tornyx`, reference
     `refs/heads/main`, compose path `deploy/portainer-stack.yml`. While the
     repo is private, turn on *Authentication* and enter your username and token.
     Turning on *GitOps updates* redeploys automatically when the repo changes.
4. Under **Environment variables**, click **Advanced mode** and paste your
   settings, for example:

   ```ini
   DATA_SOURCE=ambient
   AMBIENT_API_KEY=your-api-key
   AMBIENT_APPLICATION_KEY=your-application-key
   STATION_NAME=Backyard Weather
   TORNYX_PORT=8080
   ```

5. Click **Deploy the stack**, then open `http://<docker-host>:8080`.

To update: open the stack and click **Pull and redeploy** (tick *Re-pull image*).
To change a setting: edit the variable, then **Update the stack**.

**Custom background photos with Portainer:** create a folder on the Docker
host (for example `/opt/tornyx/backgrounds`), put your photos in it
([naming](../web/backgrounds/README.md)), and uncomment the matching
`volumes:` line in the stack.

## Option C: plain `docker run`

```bash
docker run -d --name tornyx --restart unless-stopped \
  -p 8080:8080 -v vortex-data:/data \
  -e DATA_SOURCE=ambient \
  -e AMBIENT_API_KEY=your-api-key \
  -e AMBIENT_APPLICATION_KEY=your-application-key \
  -e STATION_NAME="Backyard Weather" \
  ghcr.io/metman2013/tornyx:latest
```

## The settings page

Once the container is running, open **http://&lt;docker-host-ip&gt;:&lt;port&gt;/admin/**
from a computer or phone at home, or click the ⚙ button at the top of the
dashboard. The button only appears when you open the dashboard from your home
network; the website and anything reached through the tunnel never show it. You can change the station, its keys, the
display, the camera and the other settings there: **Save &amp; restart** stores
them in the data volume (`settings.json`) and restarts the container to apply
them. Docker starts it again by itself (`restart: unless-stopped`).

- **Home network only.** The page refuses anything that came through
  Cloudflare (your tunnel) or from a public address, and only answers to
  local addresses: an IP, a single-word name like `nas`, or a `.local`,
  `.lan`, `.home`, `.home.arpa` or `.internal` name. If you reach the server
  by another name at home, add it with `ADMIN_HOSTS`.
- **Password: optional.** Set one at the bottom of the page if other people
  use your network, or with `ADMIN_PASSWORD` in the container's settings.
- **What wins:** a setting saved on the page takes the place of the
  container's (Portainer / `.env`) value, and is marked *saved here*.
  **Use the container's settings** forgets everything saved on the page.
- `ADMIN_ENABLED=false` turns the page off.

## Choosing your station settings

Set `DATA_SOURCE` and the keys for your brand. The
[station table](../README.md#supported-stations) lists where to get each key,
and [`.env.example`](../.env.example) explains every setting.

| Station | Settings |
| --- | --- |
| Ambient Weather | `DATA_SOURCE=ambient`, `AMBIENT_API_KEY`, `AMBIENT_APPLICATION_KEY` |
| Ecowitt | `DATA_SOURCE=ecowitt`, `ECOWITT_APPLICATION_KEY`, `ECOWITT_API_KEY`, `ECOWITT_MAC` |
| Anything on Weather Underground | `DATA_SOURCE=wunderground`, `WU_API_KEY`, `WU_STATION_ID` |
| Davis Vantage with a USB/serial data logger | `DATA_SOURCE=vantage`, `VANTAGE_PORT=/dev/ttyUSB0`, plus `devices:` and `group_add:` in the stack ([how](../README.md#davis-vantage-pro2-and-vantage-vue)) |
| Davis WeatherLink Live, on your network | `DATA_SOURCE=wll`, `WLL_HOST` (the box's IP address) |
| Davis WeatherLink.com cloud | `DATA_SOURCE=weatherlink`, `WEATHERLINK_API_KEY`, `WEATHERLINK_API_SECRET`, `WEATHERLINK_STATION_ID` (only with several stations) |
| WeatherFlow Tempest | `DATA_SOURCE=tempest`, `TEMPEST_TOKEN`, `TEMPEST_STATION_ID` |
| No station | `DATA_SOURCE=openmeteo`, `LATITUDE`, `LONGITUDE` |
| Local uploads only | `DATA_SOURCE=local` (see below) |

### Station uploads straight to the container

Set `DATA_SOURCE=local` (or keep a cloud provider and add `LOCAL_INGEST=true`).
In your station's app choose *Customized* upload: Server = the Docker host's
IP, Port = `8080`, Path = `/data/report/?` (Ambient protocol) or
`/data/report/` (Ecowitt protocol), interval 16–60 s. More detail is in the
[VM guide](install-vm.md#station-uploads-straight-to-the-vm-no-cloud).

### NOAA reports: wview names, a NAS copy, uploads

The container writes NOAA monthly and yearly reports to `/data/reports`. On the
settings page (*NOAA reports*), or with these variables:

- `NOAA_NAMES=wview` for wview's names (`NOAA-2026-12.txt`, `NOAA-2026.txt`),
  `both` for both, or the default `cumulus` (`NOAAMO1226.txt`, `NOAAYR2026.txt`).
  `NOAA_INTERVAL` = minutes between rebuilds (10 by default).
- **A copy on your NAS:** mount the share into the container and point
  `NOAA_COPY_DIR` at it. In the Portainer stack, uncomment the
  `/mnt/nas/weather:/noaa-copy` line (use the folder where the share is mounted
  on the Docker host) and set `NOAA_COPY_DIR=/noaa-copy`. The container runs as
  user 1000, so that user must be able to write there.
- **Upload to a web site:** `NOAA_UPLOAD_URL=ftps://ftp.example.com/public_html/weather`
  (or `ftp://`, `sftp://`), `NOAA_UPLOAD_USER`, `NOAA_UPLOAD_PASSWORD`. For SFTP
  with a key instead of a password, put the private key (no passphrase) in the
  data volume, owned by user 1000 and readable only by it
  (`chown 1000 id_ed25519 && chmod 600 id_ed25519`), and set
  `NOAA_UPLOAD_KEY=/data/id_ed25519`.
- `NOAA_UPLOAD_INTERVAL` = minutes between copies and uploads (5 by default).
  Only reports that changed are sent.

The settings page's *Status* shows how the last copy and upload went, and the
container log has a line for each.

### Webcam picture

Set `WEBCAM_ENABLED=true` and `WEBCAM_URL` (or use the settings page). The
picture can be:

- **a public `https://` address**: the dashboard loads it straight from there;
- **a camera on your network**, like `http://192.168.1.50/snapshot.jpg`: the
  container fetches it and passes it on at `/api/webcam.jpg`;
- **a file your camera software saves**: mount its folder into the container
  (see the commented `/data/webcam` line in the Portainer stack) and set
  `WEBCAM_URL=/data/webcam/webcam.jpg`. The container re-reads it whenever it
  changes.

The last two also show through the tunnel and on the website, without opening
anything else to the internet. `WEBCAM_REFRESH` sets how often the dashboard
reloads it (seconds, 60 by default). It can be on together with the YouTube
camera.

## Checking it works

```bash
curl -s http://localhost:8080/healthz
```

`dataAgeSeconds` should stay under a few minutes, and `lastError` should be
`null`. An error such as *access denied - check your keys* means the keys for
your provider are wrong.
