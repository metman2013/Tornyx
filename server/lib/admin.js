// The server's settings page (/admin/). Home network only: requests that
// came through Cloudflare (the tunnel) or from a public address are refused,
// and the page only answers to local host names (an IP address, localhost, a
// single-word name, or .local / .lan / .home / .home.arpa / .internal; more
// with ADMIN_HOSTS), which stops other websites reaching it through your
// browser. A password is optional (set it on the page, or ADMIN_PASSWORD).
//
// Settings are saved to DATA_DIR/settings.json (see overrides.js) and applied
// by restarting the server: Docker and systemd start it again.
//
// Also: scrypt password hash; random session tokens (only their hashes are
// stored) in an HttpOnly, SameSite=Strict cookie; failed sign-ins limited;
// changes must be JSON with an X-Vortex-Admin header; no CORS headers, no
// framing, no caching. ADMIN_ENABLED=false turns the page off.

import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { EDITABLE, isSecret, isEditable, containerEnv, saved, settingsFile, sameValue } from './overrides.js';

const scrypt = promisify(crypto.scrypt);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PAGE_DIR = path.resolve(__dirname, '..', 'admin');
const SHARED_DIR = path.resolve(__dirname, '..', '..', 'desktop'); // settings.css, settings-providers.js
const COOKIE = 'vortex_admin';
const SESSION_DAYS = 30;
const MAX_SESSIONS = 20;

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
async function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const key = await scrypt(String(password).normalize('NFKC'), salt, 64, { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
  return { salt, hash: key.toString('hex') };
}
async function checkPassword(password, rec) {
  if (!rec?.hash) return false;
  const { hash } = await hashPassword(password, rec.salt);
  return crypto.timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(rec.hash, 'hex'));
}

/** Can this process restart itself and come back (Docker, Podman, systemd)? */
export function canRestart(env = process.env) {
  if (env.VORTEX_RESTART === 'exit') return true;
  if (env.VORTEX_RESTART === 'manual') return false;
  return Boolean(env.INVOCATION_ID) || fsSync.existsSync('/.dockerenv') || fsSync.existsSync('/run/.containerenv');
}

export function createAdmin({ dataDir, env = process.env, log = console.log, status = () => ({}), restart, version = 'dev', importDays, timezone = async () => undefined }) {
  const enabled = env.VORTEX_EMBEDDED !== 'true' && !/^(0|false|no|off)$/i.test(env.ADMIN_ENABLED || '');
  const file = path.join(dataDir, 'admin.json');
  let store = { password: null, sessions: [] };
  try { store = { ...store, ...JSON.parse(fsSync.readFileSync(file, 'utf8')) }; } catch { /* first run */ }
  const envPassword = env.ADMIN_PASSWORD || '';
  let envPasswordHash = null;
  const ready = (async () => { if (envPassword) envPasswordHash = await hashPassword(envPassword); })();
  const autoRestart = canRestart(env);

  async function persist() {
    await fs.mkdir(dataDir, { recursive: true });
    const tmp = file + '.tmp';
    await fs.writeFile(tmp, JSON.stringify(store), { mode: 0o600 });
    await fs.rename(tmp, file);
  }

  const hasPassword = () => Boolean(envPassword || store.password);
  function announce(port) {
    if (enabled) log(`[settings] Settings page (home network only): http://<this-host>:${port}/admin/${hasPassword() ? '' : '  ·  no password set'}`);
  }

  // ------------------------------------------------------------ home network only
  const extraHosts = (env.ADMIN_HOSTS || '').split(',').map((h) => h.trim().toLowerCase()).filter(Boolean);
  function privateAddr(a) {
    a = String(a || '').toLowerCase().replace(/^::ffff:/, '');
    if (/^(127|10)\./.test(a) || /^192\.168\./.test(a) || /^169\.254\./.test(a)) return true;
    const m = /^172\.(\d+)\./.exec(a);
    if (m && +m[1] >= 16 && +m[1] <= 31) return true;
    return a === '::1' || /^f[cd][0-9a-f]{2}:/.test(a) || /^fe[89ab][0-9a-f]:/.test(a);
  }
  function localHost(hostHeader) {
    const h = String(hostHeader || '').toLowerCase().replace(/:\d+$/, '').replace(/^\[|\]$/g, '');
    if (!h) return false;
    if (/^[\d.]+$/.test(h) || h.includes(':')) return true; // an IP address
    if (h === 'localhost' || !h.includes('.')) return true;
    if (/\.(local|lan|home|home\.arpa|internal|localdomain)$/.test(h)) return true;
    return extraHosts.includes(h);
  }
  /** Why a request isn't allowed, or null when it comes from the home network. */
  function notLocal(req) {
    if (req.headers['cf-connecting-ip'] || req.headers['cf-ray'] || /cloudflare/i.test(req.headers['cdn-loop'] || '')) return 'it came through Cloudflare';
    if (!privateAddr(req.socket.remoteAddress)) return 'it came from outside your network';
    const fwd = String(req.headers['x-forwarded-for'] || '').split(',').map((x) => x.trim()).filter(Boolean);
    if (fwd.some((a) => !privateAddr(a))) return 'it came from outside your network (via a proxy)';
    if (!localHost(req.headers.host)) return `“${String(req.headers.host).slice(0, 80)}” isn’t a home-network address (add it to ADMIN_HOSTS if it is)`;
    return null;
  }

  // ------------------------------------------------------------ rate limit
  const fails = new Map(); // address -> [times]
  let allFails = [];
  const WINDOW = 15 * 60e3;
  const clientAddr = (req) => String(req.headers['cf-connecting-ip'] || (req.headers['x-forwarded-for'] || '').split(',')[0] || req.socket.remoteAddress || '').trim();
  function limited(addr) {
    const now = Date.now();
    allFails = allFails.filter((t) => now - t < WINDOW);
    const mine = (fails.get(addr) || []).filter((t) => now - t < WINDOW);
    fails.set(addr, mine);
    return mine.length >= 5 || allFails.length >= 50;
  }
  function failed(addr) {
    const now = Date.now();
    allFails.push(now);
    fails.set(addr, [...(fails.get(addr) || []), now]);
    if (fails.size > 1000) fails.clear();
  }

  // ------------------------------------------------------------ sessions
  function cookieToken(req) {
    const m = new RegExp(`(?:^|;\\s*)${COOKIE}=([A-Za-z0-9_-]{20,})`).exec(req.headers.cookie || '');
    return m ? m[1] : null;
  }
  function signedIn(req) {
    if (!hasPassword()) return true;
    const t = cookieToken(req);
    if (!t) return false;
    const h = sha256(t), now = Date.now();
    return store.sessions.some((s) => s.id === h && s.expires > now);
  }
  const secure = (req) => req.headers['x-forwarded-proto'] === 'https' || /"scheme":"https"/.test(req.headers['cf-visitor'] || '');
  async function startSession(req, res) {
    const token = crypto.randomBytes(32).toString('base64url');
    const now = Date.now();
    store.sessions = [...store.sessions.filter((s) => s.expires > now), { id: sha256(token), expires: now + SESSION_DAYS * 86400e3 }].slice(-MAX_SESSIONS);
    await persist();
    res.setHeader('set-cookie', `${COOKIE}=${token}; Path=/admin; HttpOnly; SameSite=Strict; Max-Age=${SESSION_DAYS * 86400}${secure(req) ? '; Secure' : ''}`);
  }
  async function endSession(req, res) {
    const t = cookieToken(req);
    if (t) { const h = sha256(t); store.sessions = store.sessions.filter((s) => s.id !== h); await persist(); }
    res.setHeader('set-cookie', `${COOKIE}=; Path=/admin; HttpOnly; SameSite=Strict; Max-Age=0`);
  }

  // ------------------------------------------------------------ http helpers
  const HEADERS = {
    'cache-control': 'no-store',
    'x-frame-options': 'DENY',
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
    'content-security-policy': "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; frame-ancestors 'none'; form-action 'self'; base-uri 'none'",
  };
  function reply(res, status, obj) {
    res.writeHead(status, { ...HEADERS, 'content-type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(obj));
  }
  async function body(req, max = 32 * 1024) {
    let size = 0; const chunks = [];
    for await (const c of req) { size += c.length; if (size > max) throw Object.assign(new Error('too large'), { status: 413 }); chunks.push(c); }
    try { return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); } catch { throw Object.assign(new Error('bad JSON'), { status: 400 }); }
  }
  // Changes must come from this page: JSON plus a custom header (a cross-site form can't send either),
  // and, when the browser says where it came from, from this host.
  function sameSite(req) {
    if (req.headers['x-vortex-admin'] !== '1' || !/^application\/json/.test(req.headers['content-type'] || '')) return false;
    const origin = req.headers.origin;
    if (origin && origin !== 'null') {
      try { if (new URL(origin).host !== req.headers['x-forwarded-host'] && new URL(origin).host !== req.headers.host) return false; } catch { return false; }
    }
    return true;
  }
  const FILES = {
    '/admin/': [PAGE_DIR, 'index.html', 'text/html; charset=utf-8'],
    '/admin/admin.js': [PAGE_DIR, 'admin.js', 'text/javascript; charset=utf-8'],
    '/admin/admin.css': [PAGE_DIR, 'admin.css', 'text/css; charset=utf-8'],
    '/admin/import.js': [PAGE_DIR, 'import.js', 'text/javascript; charset=utf-8'],
    '/admin/settings.css': [SHARED_DIR, 'settings.css', 'text/css; charset=utf-8'],
    '/admin/settings-providers.js': [SHARED_DIR, 'settings-providers.js', 'text/javascript; charset=utf-8'],
    '/admin/icon.png': [path.resolve(__dirname, '..', '..', 'web', 'icons'), 'icon-192.png', 'image/png'],
  };

  // ------------------------------------------------------------ settings
  function settingsView() {
    const env = {}, secretsSet = [];
    for (const k of EDITABLE) {
      const v = process.env[k] ?? '';
      if (isSecret(k)) { env[k] = ''; if (v) secretsSet.push(k); } else env[k] = v;
    }
    return { env, secretsSet, saved: Object.keys(saved), restart: autoRestart ? 'auto' : 'manual', version, envPassword: Boolean(envPassword), passwordSet: hasPassword(), status: status() };
  }

  function validate(incoming) {
    const out = {};
    for (const [k, v] of Object.entries(incoming || {})) {
      if (!isEditable(k)) continue;
      if (typeof v !== 'string' || v.length > 2000 || /[\r\n\0]/.test(v)) throw Object.assign(new Error(`${k}: invalid value`), { status: 400 });
      out[k] = v.trim();
    }
    for (const k of ['LATITUDE', 'LONGITUDE', 'POLL_SECONDS', 'HISTORY_HOURS', 'RADAR_ZOOM', 'COORD_PRECISION']) {
      if (out[k] && !Number.isFinite(Number(out[k]))) throw Object.assign(new Error(`${k} must be a number`), { status: 400 });
    }
    if (out.TIMEZONE) { try { new Intl.DateTimeFormat('en', { timeZone: out.TIMEZONE }); } catch { throw Object.assign(new Error('Unknown time zone'), { status: 400 }); } }
    return out;
  }

  async function saveSettings(incoming) {
    const next = { ...saved };
    for (const [k, v] of Object.entries(validate(incoming))) {
      if (isSecret(k) && v === '') continue; // blank secret: keep what's there
      if (sameValue(k, v, containerEnv[k])) delete next[k]; // same as the container's: nothing to save
      else next[k] = v;
    }
    await writeSaved(next);
  }
  async function writeSaved(next) {
    await fs.mkdir(path.dirname(settingsFile), { recursive: true });
    const tmp = settingsFile + '.tmp';
    await fs.writeFile(tmp, JSON.stringify({ version: 1, env: next }, null, 1), { mode: 0o600 });
    await fs.rename(tmp, settingsFile);
    for (const k of Object.keys(saved)) delete saved[k];
    Object.assign(saved, next);
  }

  function scheduleRestart() {
    if (!autoRestart || !restart) return false;
    log('[settings] settings saved; restarting to apply them');
    setTimeout(restart, 400);
    return true;
  }

  // ------------------------------------------------------------ routes
  /** Handles /admin/...; returns false for other paths. */
  async function handle(req, res, url) {
    const p = url.pathname;
    if (p !== '/admin' && !p.startsWith('/admin/')) return false;
    if (!enabled) { res.writeHead(404, { 'content-type': 'text/plain' }); res.end('Not found'); return true; }
    const why = notLocal(req);
    if (why) {
      log(`[settings] refused ${req.method} ${p}: ${why}`);
      res.writeHead(403, { ...HEADERS, 'content-type': 'text/plain; charset=utf-8' });
      res.end(`The Vortex settings page only opens from your home network, and this request wasn’t allowed: ${why}.\nOpen it at http://<server-ip>:<port>/admin/ from a device at home.`);
      return true;
    }
    if (p === '/admin') { res.writeHead(301, { location: '/admin/' }); res.end(); return true; }
    await ready;

    if (FILES[p] && (req.method === 'GET' || req.method === 'HEAD')) {
      const [dir, name, type] = FILES[p];
      try {
        const data = await fs.readFile(path.join(dir, name));
        res.writeHead(200, { ...HEADERS, 'content-type': type });
        res.end(req.method === 'HEAD' ? undefined : data);
      } catch { res.writeHead(404, HEADERS); res.end('Not found'); }
      return true;
    }
    if (!p.startsWith('/admin/api/')) { res.writeHead(404, HEADERS); res.end('Not found'); return true; }

    const route = p.slice('/admin/api/'.length);
    try {
      if (req.method === 'GET' && route === 'state') {
        return reply(res, 200, { passwordSet: hasPassword(), signedIn: signedIn(req), version }), true;
      }
      if (req.method === 'GET' && route === 'settings') {
        if (!signedIn(req)) return reply(res, 401, { error: 'Sign in first.' }), true;
        return reply(res, 200, { ...settingsView(), timezone: (await timezone()) || null }), true;
      }
      if (req.method !== 'POST') return reply(res, 405, { error: 'Method not allowed' }), true;
      if (!sameSite(req)) return reply(res, 403, { error: 'Request refused.' }), true;
      const b = await body(req, route === 'import-days' ? 4 * 1024 * 1024 : undefined);
      const addr = clientAddr(req);

      if (route === 'login') {
        if (limited(addr)) return reply(res, 429, { error: 'Too many attempts. Wait 15 minutes and try again.' }), true;
        const ok = envPassword ? await checkPassword(b.password || '', envPasswordHash) : await checkPassword(b.password || '', store.password);
        if (!ok) { failed(addr); log(`[settings] failed sign-in from ${addr}`); return reply(res, 403, { error: 'Wrong password.' }), true; }
        fails.delete(addr);
        await startSession(req, res);
        return reply(res, 200, { ok: true }), true;
      }

      if (!signedIn(req)) return reply(res, 401, { error: 'Sign in first.' }), true;
      if (route === 'logout') { await endSession(req, res); return reply(res, 200, { ok: true }), true; }
      if (route === 'settings') {
        await saveSettings(b.env);
        return reply(res, 200, { ok: true, restarting: scheduleRestart() }), true;
      }
      if (route === 'reset') {
        await writeSaved({});
        return reply(res, 200, { ok: true, restarting: scheduleRestart() }), true;
      }
      if (route === 'import-days') { // Cumulus history, worked out in the browser (web/js/cumulus.js)
        if (!importDays) return reply(res, 404, { error: 'Not available' }), true;
        const n = await importDays(b.days || {});
        return reply(res, 200, { ok: true, imported: n }), true;
      }
      if (route === 'restart') {
        return reply(res, 200, { ok: true, restarting: scheduleRestart() }), true;
      }
      if (route === 'password') { // set, change (password) or remove (password: '')
        if (envPassword) return reply(res, 409, { error: 'The password is set by ADMIN_PASSWORD in the container’s settings; change it there.' }), true;
        if (store.password) {
          if (limited(addr)) return reply(res, 429, { error: 'Too many attempts. Wait 15 minutes and try again.' }), true;
          if (!(await checkPassword(b.current || '', store.password))) { failed(addr); return reply(res, 403, { error: 'Your current password isn’t right.' }), true; }
        }
        const next = String(b.password || '');
        if (next && next.length < 8) return reply(res, 400, { error: 'Choose a password of at least 8 characters.' }), true;
        store.password = next ? await hashPassword(next) : null;
        store.sessions = []; // signs out everywhere else
        if (next) await startSession(req, res); else await persist();
        log(`[settings] admin password ${next ? 'set' : 'removed'}`);
        return reply(res, 200, { ok: true }), true;
      }
      return reply(res, 404, { error: 'Not found' }), true;
    } catch (e) {
      return reply(res, e.status || 500, { error: e.status ? e.message : 'Server error' }), true;
    }
  }

  /** Whether to offer the settings page to this request (the dashboard's gear button). */
  const offerTo = (req) => enabled && !notLocal(req);

  return { handle, announce, enabled, offerTo };
}
