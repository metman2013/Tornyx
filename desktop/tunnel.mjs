// Share the dashboard on the internet with a Cloudflare Tunnel, run by the
// app itself, so nothing on the router has to change (no port forwarding).
//
//   quick: a free https://<random>.trycloudflare.com link. No account; the
//          link changes every time the app starts.
//   token: your own tunnel and domain. Create the tunnel in the Cloudflare
//          dashboard, point its public hostname at http://localhost:<port>,
//          and paste its token into Settings.
//
// The app downloads Cloudflare's cloudflared program from Cloudflare's GitHub
// releases the first time (checking its SHA-256 against the release notes),
// unless cloudflared is already installed.

import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const RELEASES = 'https://api.github.com/repos/cloudflare/cloudflared/releases/latest';
const EXE = process.platform === 'win32' ? 'cloudflared.exe' : 'cloudflared';

/** The release file for this computer. */
export function assetName(platform = process.platform, arch = process.arch) {
  const a = { x64: 'amd64', arm64: 'arm64', ia32: '386', arm: 'arm' }[arch] || arch;
  if (platform === 'win32') return `cloudflared-windows-${a === 'arm64' ? 'amd64' : a}.exe`; // runs under emulation
  if (platform === 'darwin') return `cloudflared-darwin-${a}.tgz`;
  return `cloudflared-linux-${a}`;
}

/** SHA-256 for a file, from the "SHA256 Checksums" list in the release notes. */
export function checksumFrom(body, name) {
  const re = new RegExp(`^\\s*${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*:\\s*([a-f0-9]{64})\\s*$`, 'mi');
  return re.exec(body || '')?.[1] || null;
}

/** "https://abc-def.trycloudflare.com" from a line of cloudflared's log, or null. */
export function quickUrlFrom(line) {
  const m = /https:\/\/([a-z0-9-]+)\.trycloudflare\.com/i.exec(line);
  return m && m[1].toLowerCase() !== 'api' ? m[0] : null;
}

function onPath() {
  try {
    const r = spawnSync(EXE, ['--version'], { timeout: 10_000, windowsHide: true });
    return r.status === 0 ? EXE : null;
  } catch { return null; }
}

/**
 * The tunnel token from what was pasted: the token itself, or the whole command
 * Cloudflare shows for any system (`cloudflared.exe service install eyJ…` on
 * Windows, `… tunnel run --token eyJ…` for Docker and Linux). Tokens are base64
 * JSON, so they start with eyJ; the longest such run is the token.
 */
export function tokenFrom(text) {
  const s = String(text || '').trim();
  const found = s.match(/eyJ[A-Za-z0-9+/_-]{20,}={0,2}/g);
  return found ? found.sort((a, b) => b.length - a.length)[0] : s;
}

export class Tunnel {
  /** dir: where the app keeps its own copy of cloudflared. onChange(status): status updates. */
  constructor({ dir, onChange = () => {} }) {
    this.dir = dir;
    this.onChange = onChange;
    this.status = { state: 'off', url: null, message: '' };
    this.child = null;
    this.stopped = true;
    this.retry = 0;
  }

  set(patch) { this.status = { ...this.status, ...patch }; this.onChange(this.status); }

  async binary() {
    const own = path.join(this.dir, EXE);
    if (fs.existsSync(own)) return own;
    const sys = onPath();
    if (sys) return sys;
    return this.download(own);
  }

  async download(dest) {
    const name = assetName();
    this.set({ state: 'starting', message: 'Downloading Cloudflare’s cloudflared (about 40 MB, once)…' });
    const rel = await (await fetch(RELEASES, { headers: { accept: 'application/vnd.github+json', 'user-agent': 'Tornyx' } })).json();
    const asset = rel.assets?.find((a) => a.name === name);
    if (!asset) throw new Error(`cloudflared has no download for this computer (${name})`);
    const want = checksumFrom(rel.body, name);
    if (!want) throw new Error('could not check the cloudflared download. Install cloudflared yourself (on Windows: winget install --id Cloudflare.cloudflared), then restart Tornyx');
    const res = await fetch(asset.browser_download_url);
    if (!res.ok) throw new Error(`cloudflared download failed (HTTP ${res.status})`);
    const buf = Buffer.from(await res.arrayBuffer());
    const got = crypto.createHash('sha256').update(buf).digest('hex');
    if (got !== want) throw new Error('the cloudflared download did not match its published checksum; not using it');
    fs.mkdirSync(this.dir, { recursive: true });
    if (name.endsWith('.tgz')) {
      const tgz = `${dest}.tgz`;
      fs.writeFileSync(tgz, buf);
      const r = spawnSync('tar', ['-xzf', tgz, '-C', this.dir]);
      fs.rmSync(tgz, { force: true });
      if (r.status !== 0) throw new Error('could not unpack cloudflared');
    } else {
      fs.writeFileSync(`${dest}.part`, buf);
      fs.renameSync(`${dest}.part`, dest);
    }
    fs.chmodSync(dest, 0o755);
    return dest;
  }

  /** mode: 'quick' | 'token'. token: the tunnel token, or the whole command Cloudflare shows (see tokenFrom). */
  async start({ mode, token, port }) {
    this.stop();
    token = tokenFrom(token);
    if (mode !== 'quick' && mode !== 'token') return;
    if (mode === 'token' && !token) { this.set({ state: 'error', url: null, message: 'Paste your tunnel token in Settings.' }); return; }
    this.stopped = false;
    this.opts = { mode, token, port };
    this.set({ state: 'starting', url: null, message: 'Connecting to Cloudflare…' });
    let bin;
    try { bin = await this.binary(); } catch (e) { this.set({ state: 'error', message: e.message }); return; }
    if (this.stopped) return;
    const args = mode === 'quick'
      ? ['tunnel', '--no-autoupdate', '--url', `http://127.0.0.1:${port}`]
      : ['tunnel', '--no-autoupdate', 'run'];
    // The token goes in the environment, not the command line, so other
    // programs listing processes can't read it.
    const env = { ...process.env, ...(mode === 'token' ? { TUNNEL_TOKEN: token } : {}) };
    const child = spawn(bin, args, { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    this.child = child;
    let tail = '';
    const read = (chunk) => {
      tail = (tail + chunk).slice(-4000);
      for (const line of String(chunk).split(/\r?\n/)) {
        const url = quickUrlFrom(line);
        if (url && mode === 'quick') this.set({ url });
        if (/(^|\s)Registered tunnel connection/.test(line)) {
          this.retry = 0;
          this.set({ state: 'connected', message: mode === 'quick' ? 'Online. This link changes each time Tornyx starts.' : 'Online through your tunnel.' });
        }
        if (/Unauthorized|invalid token|Provided Tunnel token is not valid/i.test(line)) this.set({ state: 'error', message: 'Cloudflare refused the tunnel token. Copy the command again from the tunnel’s page in the Cloudflare dashboard and paste it in Settings.' });
      }
    };
    child.stdout.on('data', read);
    child.stderr.on('data', read);
    child.on('error', (e) => this.set({ state: 'error', message: `cloudflared could not start: ${e.message}` }));
    child.on('exit', (code) => {
      if (this.child === child) this.child = null;
      if (this.stopped) return;
      const last = tail.trim().split(/\r?\n/).pop() || '';
      const wait = Math.min(300, 10 * 2 ** this.retry++);
      const why = this.status.state === 'error' ? this.status.message
        : `cloudflared stopped (${code ?? 'signal'})${last ? `: ${last.slice(0, 160)}` : ''}`;
      this.set({ state: this.status.state === 'error' ? 'error' : 'starting', url: null, message: `${why.replace(/\.?$/, '.')} Trying again in ${wait} s.` });
      this.timer = setTimeout(() => { if (!this.stopped) this.start(this.opts); }, wait * 1000);
    });
  }

  stop() {
    this.stopped = true;
    clearTimeout(this.timer);
    if (this.child) { try { this.child.kill(); } catch { /* gone */ } this.child = null; }
    this.set({ state: 'off', url: null, message: '' });
  }
}
