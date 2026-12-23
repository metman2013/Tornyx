# Install the desktop app (Windows, macOS, Linux)

The desktop app is Tornyx in a normal app window. The whole server runs
inside it, so there is nothing else to install: no Docker, no Node.js.

**You'll end up with:** a *Tornyx* app in the Start menu, a tray icon
showing the current temperature, and (if you want) your PC receiving uploads
straight from your station.

## 1. Get the installer

The installers are built by GitHub Actions.

**From a Release** (after a version tag has been pushed): open the
repository's **Releases** page and download the file for your system.

**From the latest build:** **Actions tab → Desktop app → Run workflow**.
When the run finishes (about 5–10 minutes), open it and download the artifact
under **Artifacts** (a zip):

| Artifact | Contains |
| --- | --- |
| `tornyx-Windows` | `Tornyx-<version>-win-x64.exe` (installer) and `Tornyx-<version>-portable.exe` (runs without installing) |
| `tornyx-macOS` | `Tornyx-<version>-mac-arm64.dmg` (Apple Silicon) |
| `tornyx-Linux` | `Tornyx-<version>-linux-x86_64.AppImage`, `…-linux-amd64.deb`, `…-linux-x86_64.rpm`, `…-linux-x86_64.pacman`, `…-linux-x64.tar.gz` |

While the repository is private, you need to be signed in to GitHub with
access to it to download these.

To publish a Release for others: **Actions → Release → Run workflow** with
the version (e.g. `1.0.0`), or publish one from the **Releases** page. (Pushing
a bare tag builds the installers but doesn't update the Pages site.)

## 2. Install

### Windows

1. Run `Tornyx-…-win-x64.exe`.
2. Windows SmartScreen says **"Windows protected your PC"** because the app
   isn't code-signed. Click **More info → Run anyway**.
3. Choose where to install (per-user, no admin needed) and finish. A desktop
   shortcut and Start-menu entry are created.

Prefer not to install? Run `Tornyx-…-portable.exe` from anywhere,
including a USB stick. Settings are still saved for your Windows user.

### macOS

Open the `.dmg` and drag **Tornyx** to Applications. The first time,
**right-click the app → Open → Open** (it isn't notarised). If macOS still
blocks it: System Settings → Privacy & Security → **Open Anyway**.

### Linux

Pick the file for your distribution (64-bit Intel/AMD). The packages put
Tornyx in your applications menu, install the `tornyx` command, and use the
package name `tornyx`.

| Distribution | File | Install |
| --- | --- | --- |
| **Ubuntu, Debian, Linux Mint, Pop!_OS, Zorin** | `Tornyx-<version>-linux-amd64.deb` | open it in *Software*, or `sudo apt install ./Tornyx-*-linux-amd64.deb` |
| **Fedora, RHEL, Rocky, AlmaLinux** | `Tornyx-<version>-linux-x86_64.rpm` | open it in *Software*, or `sudo dnf install ./Tornyx-*-linux-x86_64.rpm` |
| **openSUSE** | the same `.rpm` | `sudo zypper install ./Tornyx-*-linux-x86_64.rpm` |
| **Arch, Manjaro, EndeavourOS** | `Tornyx-<version>-linux-x86_64.pacman` | `sudo pacman -U ./Tornyx-*-linux-x86_64.pacman` |
| **Any distribution, no install** | `Tornyx-<version>-linux-x86_64.AppImage` | `chmod +x Tornyx-*.AppImage && ./Tornyx-*.AppImage` |
| **Gentoo, Void, NixOS and others** | `Tornyx-<version>-linux-x64.tar.gz` (or the AppImage) | unpack it anywhere and run `./tornyx` inside |

The AppImage needs FUSE 2: on Ubuntu 22.04 and later, `sudo apt install libfuse2t64`
(or `libfuse2` on older releases) if it won't start.

For the `.tar.gz`, for example in your home folder:

```bash
mkdir -p ~/.local/opt && tar xzf Tornyx-*-linux-x64.tar.gz -C ~/.local/opt
~/.local/opt/Tornyx-*-linux-x64/tornyx
```

Reading a Davis logger on a USB or serial port needs permission to use the
port: add yourself to the `dialout` group (Ubuntu, Debian, Fedora) or `uucp`
(Arch), then sign out and back in: `sudo usermod -aG dialout $USER`.

## 3. First run

The dashboard opens with **demo data**, and the **Settings** window opens next to it.

**Already have Tornyx running elsewhere?** Under **Dashboard → What this app
shows**, choose **My Tornyx server or website** and enter its address:
`https://weather.example.com` (works anywhere; it falls back to the site's last
saved report, marked *Live data offline*, while your home server is down) or
`http://192.168.1.20:8080` (your Docker server, on your home network). Click
**Save & restart**. The app then shows that dashboard, with the tray, kiosk
and start-with-Windows options, and doesn't need your station's keys. Skip the
rest of this section.

Otherwise, to have this computer fetch your station's data itself:

1. **Weather station:** choose your station type and enter its keys. The
   window links to the page where each brand's keys are made. No station?
   Choose *No station* and enter your latitude and longitude.
2. **Location & display:** station name, units, background (weather scene,
   temperature colours or plain) and radar.
3. Click **Save & restart**.

Open Settings again at any time from the tray icon or with **Ctrl+,**.

API keys are stored encrypted with your operating system's key store
(Windows DPAPI, macOS Keychain) when one is available.

### A Davis Vantage console on this PC (USB or serial logger)

If your Vantage Pro2 / Vue / Pro has a data logger plugged into this PC (the
way Cumulus or WeatherLink reads it), Tornyx can read it directly:

1. Close Cumulus, WeatherLink or anything else using the logger: only one
   program at a time can.
2. Settings → *Where your data comes from* → **Davis Vantage console with a
   data logger**. Tornyx lists the serial ports it finds; the Davis USB logger
   shows as a *Silicon Labs* COM port (if none appears, install the CP210x USB
   driver and plug it in again). A WeatherLink IP logger: type its IP address.
3. Set the station name, latitude and longitude, then Save & restart.

The dashboard updates every 10 seconds, and on start Tornyx downloads
yesterday's and today's records from the logger's memory.

### Coming from Cumulus: import its history

Settings → **Import Cumulus history** → *Choose Cumulus folder…* (the folder
with `Cumulus.ini` and `data` in it). Check the four units it shows (read from
`Cumulus.ini`), then **Import**. Every day in Cumulus's monthly logs and
`dayfile.txt` appears in the Month, Year, Records and Trends views. Cumulus's
files aren't changed, and you can import again later (days Tornyx recorded
fully itself are kept).

### NOAA reports

Like Cumulus and wview, Tornyx keeps a NOAA-style text summary for every month
and year it has records for: `NOAAMO1226.txt` (December 2026), `NOAAYR2026.txt`,
in the same layout. Settings → *NOAA reports* → **File names** switches to
wview's names (`NOAA-2026-12.txt`, `NOAA-2026.txt`) or writes both. They're
rebuilt every 10 minutes (**Rebuild every**), so the current month stays up to
date. Tray menu → **Open NOAA reports folder** (or the button in Settings). The
dashboard shows them too: **Month** or **Year** → **NOAA**, with a *Download*
button.

**Keep a copy on a NAS or in another folder:** Settings → *Copy NOAA reports to
a folder* → **Choose folder…**, or type a share like `\\NAS\weather`. The PC
must be able to write there (open the share in Explorer once, so Windows
remembers the sign-in).

**Upload them to your web site,** as Cumulus's and wview's uploads do: Settings →
*Send NOAA reports to your web site*:

- **Upload to:** `ftps://` (FTP with encryption; what most web hosts offer),
  `ftp://` or `sftp://`, the FTP server's name and the folder, for example
  `ftps://ftp.example.com/public_html/weather`. Folders that don't exist are made.
  The folder is inside the one you land in when you sign in; for a folder from
  the top of the server, use two slashes (`sftp://example.com//var/www/noaa`).
- **User name** and **Password** from your web host.
- **SFTP** uses Windows's own OpenSSH client and, on Windows, an SSH key file
  (without a passphrase) that your host accepts: **Choose file…**.
- **Copy and send every:** 5 minutes by default. Only the reports that changed
  are sent, usually this month's and this year's.

The line under the upload settings says how the last copy and upload went
(open Settings again to refresh it). Errors are in plain words, like *The server
refused the user name or password.*

### Webcam picture

If your camera software saves a fresh `webcam.jpg` on the PC every minute (or
the camera has a snapshot address), Tornyx can show it in its own card, next
to the YouTube camera or on its own. Settings → **Webcam picture** → tick the
box, then **Choose file…** to pick the picture (or type a camera's address,
like `http://192.168.1.50/snapshot.jpg`, or a public `https://` picture). Set
how often it reloads (60 seconds by default) and **Save & restart**. The app
passes the picture on itself, so it also shows on your public link when
*Share on the internet* is on. Click the picture to open it full size.

## 4. Let your station upload to the PC (optional, no cloud)

1. Settings → tick **Accept uploads straight from my station on this network**.
   Choose *Local uploads only* as the data source, or keep a cloud provider and
   tick *Also accept uploads while using a cloud provider*.
2. Save & restart. **Windows asks to allow Tornyx through the firewall:**
   allow it on **private networks**.
3. The Settings window shows the exact address to enter. In your station's
   app (awnet, WS View Plus…) choose *Customized* upload:
   Server = the PC's IP, Port = `8080`, Path = `/data/report/`.

Your PC has to be on and awake to receive uploads. Set a fixed IP for it in
your router, and in Windows set *Sleep* to *Never* on mains power.

With this on, phones and tablets on your network can also open the dashboard
at `http://<pc-ip>:8080`.

## 5. Put your dashboard on the internet (optional)

The desktop app can publish the dashboard itself through a
[Cloudflare Tunnel](https://www.cloudflare.com/products/tunnel/): no web host,
no FTP, no port forwarding on the router. Settings → **Share on the internet**:

**Quick link** (try it in a minute, no account): choose *Quick link*, Save &
restart. After a few seconds Settings shows an address like
`https://brave-otter-sky-lake.trycloudflare.com`, with **Copy** and **Open**
buttons; the tray menu has *Copy public link* too. The address is new every
time Tornyx starts, so it's for trying things out or a quick share.

**Your own address** (e.g. `https://weather.example.com`, stays the same):

1. You need a domain on a free Cloudflare account: add the domain at
   [dash.cloudflare.com](https://dash.cloudflare.com/) and change its
   nameservers at your registrar to the two Cloudflare gives you (this can take
   a few hours to go through).
2. In the Cloudflare dashboard open **Networking → Tunnels** (older
   dashboards: **Zero Trust → Networks → Tunnels**) → **Create a tunnel** →
   *Cloudflared* → any name, e.g. `tornyx` → **Save tunnel**.
3. Under **Setup Environment** choose **Windows** and **64-bit**. Skip the
   *Download* and *Run the installer* steps: Tornyx brings its own copy of
   cloudflared. Step 4 on that page shows a command like
   `cloudflared.exe service install eyJhIjoi…`. Click the copy button next to
   it. **Don't run it**: that would install a second copy as a Windows service.
4. In Tornyx: Settings → *Share on the internet* → **My own web address**.
   Paste what you copied into **Tunnel token**: the whole command is fine,
   Tornyx keeps just the token (the long code starting `eyJ`). Type the address
   you'll use in **Its web address** (`https://weather.example.com`) and
   **Save & restart**. Settings shows *Online through your tunnel* after a few
   seconds.
5. Back on Cloudflare's page, *Connection Status* changes from *Waiting for your
   Tunnel to connect…* to connected (it won't let you go on before that).
   Click **Next** and add the route (*public hostname*; newer dashboards call it
   a *published application*): subdomain `weather`, your domain, service type
   **HTTP**, URL **`localhost:8080`** (the port Settings shows). Save. The
   dashboard is at your address within a minute.

Good to know:

- The first time, Tornyx downloads Cloudflare's `cloudflared` program (about
  40 MB, checked against Cloudflare's published checksum) into its data folder.
  If you already installed it (`winget install --id Cloudflare.cloudflared`),
  that copy is used.
- Visitors see the dashboard only. Settings stay in the app, and station
  uploads aren't accepted through the tunnel (unless you set an
  `INGEST_PASSKEY`).
- It's online while the PC is on, awake and running Tornyx: tick *Start Tornyx
  when I sign in* and set Windows *Sleep* to *Never* on mains power.
- Want a site that stays up when the PC is off? Use [GitHub Pages](install-github-pages.md):
  it shows the PC's live data when it's on and the last saved report when it isn't.

## 6. Everyday use

- **Closing the window** keeps Tornyx running in the tray, so uploads keep
  arriving. **Right-click the tray icon → Quit Tornyx** to stop it.
- Tray menu: open the dashboard, open it in your browser, copy or open the
  public link (when sharing is on), Settings, full screen, reload, open the
  data folder, quit.
- **F11:** full screen. For a wall display, tick *Open full screen* and
  *Start Tornyx when I sign in* in Settings.
- **Custom background photos:** Settings → *open the backgrounds folder*, then
  add photos named `rain.jpg`, `clear-night.jpg`, … ([naming](../web/backgrounds/README.md)).

## 7. Update or uninstall

- **Updates (from 1.3.1):** Tornyx checks GitHub for a new version when it
  starts and every 6 hours, or when you choose **Check for updates…** in the
  tray menu or **Check for updates** in Settings → **App**.
  - **Windows installer, Linux AppImage:** the update downloads in the
    background. Tornyx asks to restart, or installs it the next time it quits.
  - **macOS, the Windows portable .exe and the Linux packages** (`.deb`, `.rpm`,
    `.pacman`, `.tar.gz`): you get a notice with a link to the download page
    and the command to install it, like `sudo apt install ./Tornyx-…-linux-amd64.deb`.
    Installing the new package over the old one keeps your settings.
  - Turn this off in Settings → **App** → *Check for updates…*.
- **Updating by hand** (and from versions before 1.3.1): install the newer
  version over the old one. Settings and history are kept.
- **Uninstall (Windows):** Settings → Apps → *Tornyx* → Uninstall.
- **Uninstall (Linux):** `sudo apt remove tornyx` (Ubuntu/Debian),
  `sudo dnf remove tornyx` (Fedora), `sudo zypper remove tornyx` (openSUSE),
  `sudo pacman -R tornyx` (Arch). AppImage and `.tar.gz`: delete the file or
  folder.
- Settings and history live in a separate folder, which uninstalling doesn't
  remove. Delete it to start completely fresh:

  | System | Folder |
  | --- | --- |
  | Windows | `%APPDATA%\Tornyx` |
  | macOS | `~/Library/Application Support/Tornyx` |
  | Linux | `~/.config/Tornyx` |

## Troubleshooting

| Symptom | Fix |
| --- | --- |
| "Tornyx could not start" | Another program is using the port: change *Port* in Settings |
| Dashboard says "Demo data" after setup | Check the data source and keys in Settings, then restart |
| Station uploads don't arrive | Check the firewall prompt was allowed (Windows Security → Firewall → *Allow an app*), the IP and port in the station app, and that the PC is awake |
| Share on the internet says *Not online* | Read the message under the setting. *Refused the tunnel token*: copy it again from Cloudflare. A download error: install cloudflared with `winget install --id Cloudflare.cloudflared` and restart Tornyx |
| Own address shows a Cloudflare 502 / 1033 error | The public hostname's URL must be `localhost:<port>` with the port Settings shows, type HTTP; and Tornyx must be running |
| Map or radar blank | They load from the internet; check the PC's connection |

## Run from source (developers)

```bash
cd desktop
npm install
npm start
```

Build installers locally with `npm run dist:win`, `npm run dist:mac` or
`npm run dist:linux`.
