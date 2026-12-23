# Live data for the website with a Cloudflare Tunnel

**Goal:** the GitHub Pages site (`https://weather.example.com`) shows **Live**
data, refreshed every 30 seconds, from a Tornyx server at home. Today it shows
**Station report · N hours ago**, because GitHub only runs the snapshot job
every several hours.

**How:** Tornyx runs in Docker at home and polls Ambient Weather. A second
container, `cloudflared`, opens an *outgoing* connection to Cloudflare.
Cloudflare publishes `https://weather-api.example.com/api/…` and passes those
requests down that connection. The website reads its data from there.

```
 phone / browser ──▶ weather.example.com (GitHub Pages: the page itself)
        │
        └──────────▶ weather-api.example.com/api/…  (Cloudflare)
                              │  tunnel (outgoing from home)
                              ▼
               home Docker host: cloudflared ─▶ tornyx:8080 ─▶ Ambient Weather
```

Why this is safe:

- **No router changes.** Nothing is port-forwarded and your home IP address stays hidden.
- **HTTPS is automatic**, with Cloudflare's certificate.
- **Only `/api/…` is published:** the read-only weather data the site already
  shows, with coordinates rounded to about 1 km. Everything else (the
  dashboard, `/healthz`, station-upload endpoints) answers 404 from outside.
- **Your Ambient keys stay at home** inside the container. The tunnel token is
  also kept on the Docker host, never in git.

**Time needed:** about 30–45 minutes, plus waiting for DNS if the domain isn't
on Cloudflare yet (Part 0).

**Have ready:**

- your Cloudflare login;
- access to the Docker host (Portainer, or SSH for `docker compose`);
- your Ambient Weather **API key**, **application key** and the
  station's **MAC** (ambientweather.net → Account → API Keys / Devices);
- your GitHub login (for repository settings).

---

## Part 0: make sure `example.com` is on Cloudflare

A Cloudflare Tunnel can only publish names in a domain whose DNS Cloudflare runs.

1. Sign in at <https://dash.cloudflare.com>.
2. Is `example.com` listed on the account home page with status **Active**?
   - **Yes:** go to Part 1.
   - **No:** click **Add a domain** (or *Add site*), enter `example.com`, choose
     the **Free** plan, and continue:
     1. Cloudflare copies your existing DNS records. Check the list carefully
        against your current DNS provider, and add any that are missing,
        especially email (MX, TXT) records.
     2. Find the record for the website, `tornyx` (CNAME →
        `metman2013.github.io`). Set it to **DNS only** (grey cloud), not
        proxied. GitHub Pages needs it that way for its HTTPS certificate.
     3. Cloudflare shows two **nameservers**. At your domain registrar
        (where you bought `example.com`), replace the nameservers with those two.
     4. Wait until Cloudflare emails you that the domain is **Active**. Usually
        this takes under an hour, but it can take up to 24 hours. The website
        keeps working meanwhile.

## Part 1: create the tunnel

1. Open the Cloudflare dashboard, <https://dash.cloudflare.com>, and go to
   **Networking → Tunnels**. (Older dashboards keep tunnels in Zero Trust,
   <https://one.dash.cloudflare.com> → **Networks → Tunnels**; the first time
   it asks for a team name and plan: any name and the **Free** plan, and it may
   ask for a payment method even for the free plan.)
2. Click **Create a tunnel**.
3. Choose **Cloudflared** and click **Next**.
4. Name it `tornyx` and click **Save tunnel**.
5. Under **Setup Environment**, choose **Docker** as the operating system.
   Cloudflare shows a command like:

   ```
   docker run cloudflare/cloudflared:latest tunnel --no-autoupdate run --token eyJhIjoi...
   ```

   Copy **only the long token** after `--token` (it starts with `eyJ`) into a
   password manager or a note you'll delete later. Don't run the command:
   the Tornyx stack in Part 2 runs cloudflared for you.
6. **Leave this page open.** Cloudflare won't let you click **Next** until a
   connector has connected, which happens once the stack in Part 2 is running.
   (Closing it is fine too: Part 3 says how to get back.)

> The token works like a password: anyone who has it can run your tunnel.
> If it ever leaks, open the tunnel in the dashboard and use **Refresh token**
> (or *Rotate token*), then update `TUNNEL_TOKEN` in Part 2.

## Part 2: run Tornyx and cloudflared at home

Use the stack file
[`deploy/docker-compose.tunnel.yml`](../deploy/docker-compose.tunnel.yml).
It runs both containers on a private Docker network, so cloudflared reaches
Tornyx by the name `tornyx`.

Settings it needs:

| Variable | Value |
| --- | --- |
| `TUNNEL_TOKEN` | the token from Part 1 |
| `AMBIENT_API_KEY` | your Ambient API key |
| `AMBIENT_APPLICATION_KEY` | your Ambient application key |
| `AMBIENT_MAC_ADDRESS` | your station's MAC, e.g. `00:0E:C6:12:34:56` |
| `CORS_ORIGIN` | `https://weather.example.com` |
| `STATION_NAME` | optional, e.g. `Backyard Weather` (blank = the name from Ambient) |
| `RADAR_PROVIDER` | optional; `nexrad` is the default here |

**Before you deploy:**

- **Make the image public (once).** The Docker image is published as a GitHub
  package, which starts out private, so the download fails with
  `unauthorized` or `denied`. Sign in to GitHub **as `metman2013`** (a
  different account, such as a second GitHub user, won't see the package), open
  <https://github.com/users/metman2013/packages/container/tornyx/settings>
  (or the repository page → **Packages** in the right sidebar → `tornyx` →
  **Package settings**), and under **Danger Zone** click **Change
  visibility** → **Public**. The image contains no keys.
- **Is port 8080 free on the Docker host?** If something else uses it, the
  deploy fails with `port is already allocated`. Change the stack's `ports:`
  line so that **only the left number** changes, for example:

  ```yaml
      ports:
        - "8082:8080"
  ```

  The right-hand `8080` is the port inside the container: keep it. The
  Cloudflare route in Part 3 still uses `tornyx:8080`, because cloudflared
  talks to the container directly. Only your home-network address changes, to
  `http://<docker-host>:8082`.
- **Already running Tornyx in Docker?** Stop and remove that container or
  stack first, because both use the name `tornyx`. Its history is in its own
  volume; the new stack starts a fresh one and fills it from Ambient's recent
  history when it starts.
- **`CORS_ORIGIN`:** if **Enforce HTTPS** isn't on for the website yet
  (Part 5), you can start with `*` and change it to
  `https://weather.example.com` afterwards (then redeploy the stack).

### Option A: Portainer

1. **Stacks → Add stack**. Name it `tornyx`.
2. **Web editor:** paste the whole of `deploy/docker-compose.tunnel.yml`.
   You can also choose **Repository** with URL
   `https://github.com/metman2013/Tornyx` and compose path
   `deploy/docker-compose.tunnel.yml`.
3. **Environment variables → Advanced mode**, and paste (with your values):

   ```
   TUNNEL_TOKEN=eyJhIjoi...
   AMBIENT_API_KEY=...
   AMBIENT_APPLICATION_KEY=...
   AMBIENT_MAC_ADDRESS=00:0E:C6:12:34:56
   CORS_ORIGIN=https://weather.example.com
   STATION_NAME=Backyard Weather
   ```

4. **Deploy the stack.**

### Option B: `docker compose` over SSH

```bash
mkdir -p ~/tornyx && cd ~/tornyx
```

```bash
curl -fsSLO https://raw.githubusercontent.com/metman2013/Tornyx/main/deploy/docker-compose.tunnel.yml
```

```bash
nano .env
```

Put the same lines as in the Portainer example into `.env`, save, then:

```bash
chmod 600 .env
```

```bash
docker compose -f docker-compose.tunnel.yml up -d
```

### Check it's running

- **Portainer:** the stack shows two running containers, `tornyx` and `tornyx-tunnel`.
- **Command line:**

  ```bash
  docker compose -f docker-compose.tunnel.yml ps
  ```

- **The Tornyx log** should say `polling every 60s` and `backfilled … records`:

  ```bash
  docker logs tornyx --tail 20
  ```

- **The tunnel's log** should say `Registered tunnel connection` (four times):

  ```bash
  docker logs tornyx-tunnel --tail 20
  ```

- **On your home network**, open `http://<docker-host>:8080` (or the port you
  chose, e.g. `:8082`). It should show your station as **Live**.
- **In Cloudflare**, the page you left open in Part 1 now lists your connector
  as **Connected** under *Connectors*, and under Networking → Tunnels the
  `tornyx` tunnel shows **Healthy**.

If the image won't download (`denied` or `unauthorized`), the package is still
private: see *Make the image public* above.

Nothing is reachable from outside yet: that's the route in Part 3.

## Part 3: publish only `/api/` at `weather-api.example.com`

Back in Cloudflare, with the connector showing **Connected**:

- **Newer dashboard** (the tunnel page has **Overview** and **Routes** tabs):
  clicking **Next** in Part 1 just finishes creating the tunnel and takes you
  back to its page; it does **not** add a route. Open the tunnel
  (**Networking → Tunnels** → `tornyx`) → **Routes** tab → **+ Add route** →
  **Published application**.
- **Older dashboard:** on the Part 1 page click **Next**, or open the tunnel →
  **Edit** (or *Configure*) → **Public Hostname** tab → **Add a public
  hostname**.

Fill in the route:

| Field | Value |
| --- | --- |
| Subdomain | `tornyx-api` |
| Domain | `example.com` |
| Path | `^/api/` |
| Service type | `HTTP` |
| URL | `tornyx:8080` |

**Service type must be `HTTP`, not `HTTPS`.** Tornyx speaks plain HTTP inside
the Docker network; Cloudflare adds HTTPS on the outside. With `HTTPS` here
you get **502 Bad Gateway**, and `docker logs tornyx-tunnel` shows
`tls: first record does not look like a TLS handshake`.

Click **Save** (or *Complete setup*). Then check:

- The tunnel's **Routes** count (on its Overview) is now **1**. If it still
  says 0, the route wasn't saved: add it again.
- In the Cloudflare dashboard → `example.com` → **DNS → Records**, there is a
  `tornyx-api` record (type *Tunnel*, or CNAME to `….cfargotunnel.com`),
  **Proxied** (orange cloud). Cloudflare creates it only when the route is
  saved. If it's missing a few minutes later, add it yourself: **Add record**
  → type `CNAME`, name `tornyx-api`, target `<tunnel ID>.cfargotunnel.com`
  (the tunnel ID is on the tunnel's Overview), **Proxied** on.

"Address not found" on your phone right after saving is normal for a few
minutes while DNS catches up.

Requests that don't match the path get **404** from Cloudflare. That's what
keeps the dashboard and the server's other endpoints private. The server's
settings page (`/admin/`) is protected twice: it isn't under `/api/`, and
Tornyx itself refuses any request that came through Cloudflare. Open it from
home at `http://<server-ip>:<port>/admin/`.

## Part 4: test it from outside

Use your phone **on mobile data (Wi-Fi off)**, so you're really testing from
outside your home:

| Open | Expect |
| --- | --- |
| `https://weather-api.example.com/api/current.json` | JSON text starting `{"data":{"dateutc":…`, with today's readings |
| `https://weather-api.example.com/api/config.json` | JSON with your station name |
| `https://weather-api.example.com/` | **404**: the dashboard isn't published |
| `https://weather-api.example.com/healthz` | **404** |

If `/api/current.json` also gives 404, the path rule doesn't match. Edit the
route (Part 3) and change **Path** to `api/.*`, wait a minute and try again.
Whichever form works, check that `/` still gives 404.

## Part 5: point the website at it

1. **Turn on HTTPS for the site.** GitHub → the Tornyx repository →
   **Settings → Pages** → tick **Enforce HTTPS**. The site and `CORS_ORIGIN`
   must both use `https://`.

   If it says *Unavailable for your site because your domain is not properly
   configured to support HTTPS*:
   1. In Cloudflare → `example.com` → **DNS → Records**, edit the `tornyx`
      record (CNAME → `metman2013.github.io`) and set it to **DNS only**
      (grey cloud). GitHub can't get its certificate through Cloudflare's
      proxy. (Only `tornyx-api` stays orange.)
   2. Back in **Settings → Pages**, clear the **Custom domain** box, **Save**,
      then type `weather.example.com` again and **Save**. That makes GitHub
      check again and request the certificate ("TLS certificate is being
      provisioned", up to about 15 minutes).
   3. Reload the Pages settings, then tick **Enforce HTTPS**.

   If you used `CORS_ORIGIN=*` in Part 2, change it now to
   `https://weather.example.com` and redeploy the stack.
2. **Add the variable.** **Settings → Secrets and variables → Actions →
   Variables** tab → **New repository variable**:
   - Name: `REMOTE_API_URL`
   - Value: `https://weather-api.example.com/api/`
3. **Republish.** **Actions → Pages → Run workflow**, leaving the field blank,
   then **Run workflow**. Wait for the green tick (about a minute). Or ask
   Claude to start it.
4. **Check.** Open `https://weather.example.com` in a **private tab** (to dodge
   the cache). The status under the name should read **Live · a few seconds
   ago**, and the time should keep counting up from a recent reading.

Done. The scheduled Pages runs carry on as before, and each one still saves a
snapshot of the latest report with the page.

**If the home server goes down,** the site falls back to that saved snapshot
by itself: the status dot turns amber and reads **Live data offline · report
N hr ago** (hover or long-press it for an explanation). It keeps trying the
home server and switches back to **Live** on its own once it answers again,
with no reload needed.

The Android and desktop apps are unaffected: they fetch from Ambient
themselves.

## Troubleshooting

| What you see | Likely cause → fix |
| --- | --- |
| Site says **Live data offline · report N hr ago** | The site can't reach the home server, so it's showing the last saved snapshot. Check Part 4's first test, then `docker logs tornyx` and `docker logs tornyx-tunnel`. It switches back to Live by itself |
| Stack deploy fails: `…manifests/latest": unauthorized` | The image package is private. Make it public (Part 2, *Before you deploy*), signed in as `metman2013` |
| Stack deploy fails: `port is already allocated` | Another program uses 8080 on the host. Use e.g. `"8082:8080"` (change only the left number) |
| Site still says **Station report** | `REMOTE_API_URL` isn't set or Pages wasn't rerun (Part 5), or the browser cached the old page: use a private tab |
| `tornyx-api…/api/current.json` shows **502 Bad Gateway** | cloudflared is up but can't reach Tornyx. If `docker logs tornyx-tunnel` says `first record does not look like a TLS handshake`, the route's service type is `HTTPS`: change it to `HTTP`. Otherwise: is the `tornyx` container running, and is the URL exactly `tornyx:8080` (even if you changed the host port)? |
| Tunnel says **Healthy** but `weather-api.example.com` gives "address not found" | The route wasn't saved (Routes: 0) or the DNS record is missing. See the checks at the end of Part 3 |
| **Enforce HTTPS** is unavailable | The `tornyx` DNS record is proxied (orange). Set it to DNS only and re-enter the custom domain (Part 5, step 1) |
| **1033** error page | The tunnel isn't connected: `tornyx-tunnel` isn't running, or `TUNNEL_TOKEN` is wrong |
| Cloudflare's **Next** button stays greyed out after creating the tunnel | No connector has connected yet. Finish Part 2 and check `docker logs tornyx-tunnel` for `Registered tunnel connection`; if it shows an auth error, recopy the token |
| Page loads but the data never arrives; the browser console mentions **CORS** | `CORS_ORIGIN` doesn't match the site exactly: `https://weather.example.com`, no trailing slash. Also check that **Enforce HTTPS** is on |
| `current.json` shows `"data":null` with an `error` | Wrong Ambient keys or MAC. The error text says which; fix the variable and redeploy the stack |
| Occasional *rate limited (429)* in the Tornyx log | The same Ambient keys are polled from several places (home server, Android app, Pages snapshots). It recovers on the next poll. If constant, create a second API key in Ambient for the Android app |
| The `tornyx-api` DNS record is grey or missing | Tunnel records must be **Proxied** (orange). Delete it and save the route again in Part 3 to recreate it |

## Undo

- **Back to snapshots:** delete the `REMOTE_API_URL` variable and rerun the Pages workflow.
- **Remove the tunnel:** stop the stack, then delete the tunnel in
  Networking → Tunnels, and the `tornyx-api` DNS record if it remains.
