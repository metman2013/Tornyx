# Live data for the website with a Cloudflare Tunnel

**Goal:** the GitHub Pages site (`https://vortex.kd2yfy.net`) shows **Live**
data, refreshed every 30 seconds, from a Vortex server at home. Today it shows
**Station report · N hours ago**, because GitHub only runs the snapshot job
every several hours.

**How:** Vortex runs in Docker at home and polls Ambient Weather. A second
container, `cloudflared`, opens an *outgoing* connection to Cloudflare.
Cloudflare publishes `https://vortex-api.kd2yfy.net/api/…` and passes those
requests down that connection. The website reads its data from there.

```
 phone / browser ──▶ vortex.kd2yfy.net (GitHub Pages: the page itself)
        │
        └──────────▶ vortex-api.kd2yfy.net/api/…  (Cloudflare)
                              │  tunnel (outgoing from home)
                              ▼
               home Docker host: cloudflared ─▶ vortex:8080 ─▶ Ambient Weather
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
- your Ambient Weather **API key**, **application key** and the Warrensburg
  station's **MAC** (ambientweather.net → Account → API Keys / Devices);
- your GitHub login (for repository settings).

---

## Part 0: make sure `kd2yfy.net` is on Cloudflare

A Cloudflare Tunnel can only publish names in a domain whose DNS Cloudflare runs.

1. Sign in at <https://dash.cloudflare.com>.
2. Is `kd2yfy.net` listed on the account home page with status **Active**?
   - **Yes:** go to Part 1.
   - **No:** click **Add a domain** (or *Add site*), enter `kd2yfy.net`, choose
     the **Free** plan, and continue:
     1. Cloudflare copies your existing DNS records. Check the list carefully
        against your current DNS provider, and add any that are missing,
        especially email (MX, TXT) records.
     2. Find the record for the website, `vortex` (CNAME →
        `metman2013.github.io`). Set it to **DNS only** (grey cloud), not
        proxied. GitHub Pages needs it that way for its HTTPS certificate.
     3. Cloudflare shows two **nameservers**. At your domain registrar
        (where you bought `kd2yfy.net`), replace the nameservers with those two.
     4. Wait until Cloudflare emails you that the domain is **Active**. Usually
        this takes under an hour, but it can take up to 24 hours. The website
        keeps working meanwhile.

## Part 1: create the tunnel

1. Open the Zero Trust dashboard: <https://one.dash.cloudflare.com>. The first
   time, it asks for a team name and plan: pick any name and the **Free** plan.
   It may ask for a payment method even for the free plan.
2. Go to **Networks → Tunnels** (older menus: *Access → Tunnels*) and click
   **Create a tunnel**.
3. Choose **Cloudflared** and click **Next**.
4. Name it `vortex` and click **Save tunnel**.
5. On *Install and run connectors*, choose **Docker**. Cloudflare shows a
   command like:

   ```
   docker run cloudflare/cloudflared:latest tunnel --no-autoupdate run --token eyJhIjoi...
   ```

   Copy **only the long token** after `--token` (it starts with `eyJ`) into a
   password manager or a note you'll delete later. Don't run the command:
   the Vortex stack in Part 2 runs cloudflared for you.
6. **Leave this page open.** Cloudflare won't let you click **Next** until a
   connector has connected, which happens once the stack in Part 2 is running.
   (Closing it is fine too: Part 3 says how to get back.)

> The token works like a password: anyone who has it can run your tunnel.
> If it ever leaks, open the tunnel in the dashboard and use **Refresh token**
> (or *Rotate token*), then update `TUNNEL_TOKEN` in Part 2.

## Part 2: run Vortex and cloudflared at home

Use the stack file
[`deploy/docker-compose.tunnel.yml`](../deploy/docker-compose.tunnel.yml).
It runs both containers on a private Docker network, so cloudflared reaches
Vortex by the name `vortex`.

Settings it needs:

| Variable | Value |
| --- | --- |
| `TUNNEL_TOKEN` | the token from Part 1 |
| `AMBIENT_API_KEY` | your Ambient API key |
| `AMBIENT_APPLICATION_KEY` | your Ambient application key |
| `AMBIENT_MAC_ADDRESS` | the Warrensburg station's MAC, e.g. `00:0E:C6:12:34:56` |
| `CORS_ORIGIN` | `https://vortex.kd2yfy.net` |
| `STATION_NAME` | optional, e.g. `KD2YFY Weather` (blank = the name from Ambient) |
| `RADAR_PROVIDER` | optional; `nexrad` is the default here |

**Already running Vortex in Docker?** Stop and remove that container or stack
first, because both use the name `vortex` and port 8080. Its history is in
its own volume; the new stack starts a fresh one and fills it from Ambient's
recent history when it starts.

### Option A: Portainer

1. **Stacks → Add stack**. Name it `vortex`.
2. **Web editor:** paste the whole of `deploy/docker-compose.tunnel.yml`.
   You can also choose **Repository** with URL
   `https://github.com/metman2013/Vortex` and compose path
   `deploy/docker-compose.tunnel.yml`.
3. **Environment variables → Advanced mode**, and paste (with your values):

   ```
   TUNNEL_TOKEN=eyJhIjoi...
   AMBIENT_API_KEY=...
   AMBIENT_APPLICATION_KEY=...
   AMBIENT_MAC_ADDRESS=00:0E:C6:12:34:56
   CORS_ORIGIN=https://vortex.kd2yfy.net
   STATION_NAME=KD2YFY Weather
   ```

4. **Deploy the stack.**

### Option B: `docker compose` over SSH

```bash
mkdir -p ~/vortex && cd ~/vortex
```

```bash
curl -fsSLO https://raw.githubusercontent.com/metman2013/Vortex/main/deploy/docker-compose.tunnel.yml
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

- **Portainer:** the stack shows two running containers, `vortex` and `vortex-tunnel`.
- **Command line:**

  ```bash
  docker compose -f docker-compose.tunnel.yml ps
  ```

- **The Vortex log** should say `polling every 60s` and `backfilled … records`:

  ```bash
  docker logs vortex --tail 20
  ```

- **The tunnel's log** should say `Registered tunnel connection` (four times):

  ```bash
  docker logs vortex-tunnel --tail 20
  ```

- **On your home network**, open `http://<docker-host>:8080`. It should show
  Warrensburg as **Live**.
- **In Cloudflare**, the page you left open in Part 1 now lists your connector
  as **Connected** under *Connectors*, and under Networks → Tunnels the
  `vortex` tunnel shows **Healthy**.

If the image won't download ("denied" or "unauthorized"): on GitHub, go to
your profile → **Packages** → `vortex` → **Package settings** →
**Change visibility** → **Public**. The image contains no keys.

Nothing is reachable from outside yet: that's the route in Part 3.

## Part 3: publish only `/api/` at `vortex-api.kd2yfy.net`

Back in Cloudflare, with the connector showing **Connected**:

- **If the Part 1 page is still open:** click **Next**.
- **If you closed it:** Zero Trust → **Networks → Tunnels** → click `vortex` →
  **Edit** (or *Configure*) → the **Public Hostname** tab (newer menus:
  **Published application routes**) → **Add a public hostname** (*Add a
  published application route*).

Fill in the route:

| Field | Value |
| --- | --- |
| Subdomain | `vortex-api` |
| Domain | `kd2yfy.net` |
| Path | `^/api/` |
| Service type | `HTTP` |
| URL | `vortex:8080` |

Click **Save** (or *Complete setup*). Cloudflare creates the
`vortex-api.kd2yfy.net` DNS record itself. Leave it as it is: tunnel records
must stay **Proxied** (orange cloud).

Requests that don't match the path get **404** from Cloudflare. That's what
keeps the dashboard and the server's other endpoints private.

## Part 4: test it from outside

Use your phone **on mobile data (Wi-Fi off)**, so you're really testing from
outside your home:

| Open | Expect |
| --- | --- |
| `https://vortex-api.kd2yfy.net/api/current.json` | JSON text starting `{"data":{"dateutc":…`, with today's readings |
| `https://vortex-api.kd2yfy.net/api/config.json` | JSON with your station name |
| `https://vortex-api.kd2yfy.net/` | **404**: the dashboard isn't published |
| `https://vortex-api.kd2yfy.net/healthz` | **404** |

If `/api/current.json` also gives 404, the path rule doesn't match. Edit the
route (Part 3) and change **Path** to `api/.*`, wait a minute and try again.
Whichever form works, check that `/` still gives 404.

## Part 5: point the website at it

1. **Turn on HTTPS for the site.** GitHub → the Vortex repository →
   **Settings → Pages** → tick **Enforce HTTPS**. If it's greyed out, wait
   for the certificate; it can take up to an hour after the domain is set up.
   The site and `CORS_ORIGIN` must both use `https://`.
2. **Add the variable.** **Settings → Secrets and variables → Actions →
   Variables** tab → **New repository variable**:
   - Name: `REMOTE_API_URL`
   - Value: `https://vortex-api.kd2yfy.net/api/`
3. **Republish.** **Actions → Pages → Run workflow**, leaving the field blank,
   then **Run workflow**. Wait for the green tick (about a minute). Or ask
   Claude to start it.
4. **Check.** Open `https://vortex.kd2yfy.net` in a **private tab** (to dodge
   the cache). The status under the name should read **Live · a few seconds
   ago**, and the time should keep counting up from a recent reading.

Done. The scheduled Pages runs carry on as before (they now just republish
the page). The Android and desktop apps are unaffected: they fetch from
Ambient themselves.

## Troubleshooting

| What you see | Likely cause → fix |
| --- | --- |
| Site says **Cannot reach data source (https://vortex-api…)** | The home server or tunnel is down, or the address is wrong. Check Part 4's first test, then `docker logs vortex-tunnel` |
| Site still says **Station report** | `REMOTE_API_URL` isn't set or Pages wasn't rerun (Part 5), or the browser cached the old page: use a private tab |
| `vortex-api…/api/current.json` shows **502 Bad Gateway** | cloudflared is up but can't reach Vortex. Is the `vortex` container running? Is the route's URL exactly `vortex:8080` with type HTTP? |
| **1033** error page | The tunnel isn't connected: `vortex-tunnel` isn't running, or `TUNNEL_TOKEN` is wrong |
| Cloudflare's **Next** button stays greyed out after creating the tunnel | No connector has connected yet. Finish Part 2 and check `docker logs vortex-tunnel` for `Registered tunnel connection`; if it shows an auth error, recopy the token |
| Page loads but the data never arrives; the browser console mentions **CORS** | `CORS_ORIGIN` doesn't match the site exactly: `https://vortex.kd2yfy.net`, no trailing slash. Also check that **Enforce HTTPS** is on |
| `current.json` shows `"data":null` with an `error` | Wrong Ambient keys or MAC. The error text says which; fix the variable and redeploy the stack |
| Occasional *rate limited (429)* in the Vortex log | The same Ambient keys are polled from several places (home server, Android app, Pages snapshots). It recovers on the next poll. If constant, create a second API key in Ambient for the Android app |
| The `vortex-api` DNS record is grey or missing | Tunnel records must be **Proxied** (orange). Delete it and save the route again in Part 3 to recreate it |

## Undo

- **Back to snapshots:** delete the `REMOTE_API_URL` variable and rerun the Pages workflow.
- **Remove the tunnel:** stop the stack, then delete the tunnel in Zero Trust →
  Networks → Tunnels, and the `vortex-api` DNS record if it remains.
