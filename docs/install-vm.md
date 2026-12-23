# Install on a Linux VM or server

This runs Tornyx as a normal Linux service (no Docker needed). It suits a
Proxmox / Hyper-V / VirtualBox / VMware VM, an LXC container, a Raspberry Pi,
or any always-on Linux box.

**You'll end up with:** the dashboard at `http://<vm-address>:8080`, starting
automatically on boot, ready to receive uploads straight from your station.

## 1. Make the VM

Any of these works; Tornyx is tiny (1 CPU, 512 MB RAM, 2 GB disk is plenty).

| Distribution | Notes |
| --- | --- |
| **Ubuntu Server 24.04** or **Debian 12** | Recommended: their Node.js package is new enough |
| Fedora / Rocky / Alma | Fine |
| Ubuntu 22.04, Debian 11 or older | Their Node.js is too old: install Node 20+ from [nodejs.org](https://nodejs.org/en/download) first, or use the [Docker guide](install-docker.md) |
| Alpine | Use the [Docker guide](install-docker.md) |

Give the VM a **fixed IP address** (a DHCP reservation in your router is
easiest). Your station needs a stable address to upload to, and you'll want
a bookmark that keeps working.

### Proxmox in one step (cloud-init)

If you use Proxmox, libvirt/virt-manager, LXD or Multipass, you can skip the
manual steps below: boot an Ubuntu 24.04 or Debian 12 *cloud image* with
[`deploy/cloud-init.yaml`](../deploy/cloud-init.yaml) as its user-data.
Fill in your settings in that file first. Multipass example:

```bash
multipass launch 24.04 --name tornyx --cloud-init deploy/cloud-init.yaml
```

> While the Tornyx repository is **private**, cloud-init can't download the
> installer. Use the manual install below until the repository is public.

## 2. Install Tornyx

SSH into the VM, then choose **A** or **B**.

### A. Repository is public: one line

```bash
curl -fsSL https://raw.githubusercontent.com/metman2013/Tornyx/main/deploy/install.sh | sudo bash
```

### B. Repository is private: clone first

You need a way to sign in to GitHub from the VM. The simplest is a personal
access token: GitHub → Settings → Developer settings → Personal access tokens →
*Fine-grained*, with read access to the Tornyx repository's **Contents**.

```bash
sudo apt-get install -y git            # or: sudo dnf install -y git
git clone https://github.com/metman2013/Tornyx.git
# Username: your GitHub username.  Password: paste the token.
cd Tornyx
sudo bash deploy/install.sh
```

Either way, the installer:

- installs Node.js if needed,
- copies Tornyx to `/opt/tornyx`,
- creates a `tornyx` system user and a hardened `tornyx` systemd service,
- writes your settings file to `/etc/tornyx/tornyx.env`,
- starts it, and prints the address to open.

Installer options (add after `bash` / `install.sh`):

| Option | Does |
| --- | --- |
| `--demo` | start with demo data so you can see it working first |
| `--port 8081` | use another port |
| `--docker` | run it in Docker instead of as a service (installs Docker on Ubuntu/Fedora) |
| `--ref <branch-or-tag>` | install a specific version instead of the latest release, e.g. `--ref v1.0.0` or `--ref main` (public repo / one-line install only) |
| `--uninstall` | remove it (keeps settings and history) |

## 3. Connect your station

```bash
sudo nano /etc/tornyx/tornyx.env
```

Set `DATA_SOURCE` and the matching keys. The settings file explains every
line, and the [station table in the README](../README.md#supported-stations)
says where each brand's keys come from. Example for Ambient Weather:

```ini
DATA_SOURCE=ambient
AMBIENT_API_KEY=your-api-key
AMBIENT_APPLICATION_KEY=your-application-key
STATION_NAME=Backyard Weather
UNITS=imperial
```

Then restart:

```bash
sudo systemctl restart tornyx
```

### Station uploads straight to the VM (no cloud)

Set `DATA_SOURCE=local` (or keep your cloud provider and add
`LOCAL_INGEST=true`), restart, then in your station's app:

| App | Where | Enter |
| --- | --- | --- |
| **awnet** (Ambient Weather) | Device → *Customized* | Protocol *Ambient Weather*, Server *VM's IP*, Port `8080`, Path `/data/report/?`, Interval 16–60 s |
| **WS View Plus** (Ecowitt) | Device → *Customized* | Protocol *Ecowitt*, Server *VM's IP*, Port `8080`, Path `/data/report/`, Interval 16–60 s |
| WeeWX, Cumulus, Meteobridge… | Weather Underground upload | URL `http://<VM-IP>:8080/weatherstation/updateweatherstation.php` |

If the VM has a firewall, allow the port: `sudo ufw allow 8080/tcp`.

### NOAA reports on a NAS or your web site

Tornyx writes NOAA monthly and yearly reports to `/var/lib/tornyx/reports`. The
settings page's *NOAA reports* section switches to wview's file names, keeps a
copy in another folder and uploads them to a web site by FTP, FTPS or SFTP
(all also in `/etc/tornyx/tornyx.env`: `NOAA_NAMES`, `NOAA_COPY_DIR`,
`NOAA_UPLOAD_URL` and the rest, described in `.env.example`).

The service may only write inside `/var/lib/tornyx`. For a copy on a NAS share
mounted elsewhere (say `/mnt/nas/weather`), allow that folder once:

```bash
sudo systemctl edit tornyx
```

Add these two lines in the space it opens, save, then restart:

```ini
[Service]
ReadWritePaths=/mnt/nas/weather
```

```bash
sudo systemctl restart tornyx
```

The `tornyx` user also needs permission to write to the share (for a CIFS/SMB
mount, `uid=tornyx` in its mount options). SFTP uploads use the VM's OpenSSH
client (`sudo apt-get install openssh-client` if it's missing).

## 4. Look after it

| Task | Command |
| --- | --- |
| Status | `systemctl status tornyx` |
| Live log | `journalctl -u tornyx -f` |
| Health check | `curl -s localhost:8080/healthz` |
| Change settings | open `http://<vm-ip>:8080/admin/` from home ([settings page](install-docker.md#the-settings-page)), or edit `/etc/tornyx/tornyx.env`, then `sudo systemctl restart tornyx` |
| Update (public repo) | run the same one-line install again (moves to the latest release) |
| Update (private repo) | `cd ~/Tornyx && git pull && sudo bash deploy/install.sh` |
| Custom background photos | copy them to `/var/lib/tornyx/backgrounds/` ([naming](../web/backgrounds/README.md)) |
| Uninstall | `sudo bash deploy/install.sh --uninstall` |

History is kept in `/var/lib/tornyx`; settings in `/etc/tornyx`. Both survive
updates and uninstalling.

## 5. Optional: reach it from outside your home

To publish the VM's live dashboard (for example as the data source for your
GitHub Pages site), put it behind HTTPS with a reverse proxy (Caddy, nginx,
Nginx Proxy Manager) or a Cloudflare Tunnel. Don't forward port 8080 straight
through your router. See [Live data on Pages](install-github-pages.md#live-data-from-your-own-server).
