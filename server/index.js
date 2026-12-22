#!/usr/bin/env node
// Tornyx weather server: serves the dashboard, exposes a small JSON API,
// polls a cloud weather provider and/or accepts uploads straight from the
// station on your LAN. No npm dependencies.

import './lib/overrides.js'; // settings saved on the settings page: first, before anything reads process.env
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig, publicConfig } from './lib/config.js';
import { normalizeRecord } from './lib/normalize.js';
import { Store } from './lib/store.js';
import { DailyStore } from './lib/daily.js';
import { ReportWriter } from './lib/reports.js';
import { Uploader } from './lib/upload.js';
import { corsPolicy } from './lib/cors.js';
import { WebcamRelay } from './lib/webcam.js';
import { tvSummary } from './lib/tv.js';
import { demoDays } from './lib/demo.js';
import { createAdmin } from './lib/admin.js';
import { findBackgrounds, lookupTimezone } from './lib/site.js';
import { PROVIDERS, resolveSource } from './providers/index.js';
import { demoDataset, demoConfig } from '../scripts/demo-data.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEB_ROOT = path.resolve(process.env.WEB_ROOT || path.join(__dirname, '..', 'web'));
const VERSION = process.env.VORTEX_VERSION || 'dev';

const cfg = loadConfig();
const store = new Store(cfg);
await store.load();
const daily = new DailyStore(cfg);
await daily.load();
const BG_DIR = path.resolve(cfg.dataDir, 'backgrounds');

const log = (...a) => console.log(new Date().toISOString(), ...a);

let source;
try {
  source = resolveSource(process.env);
} catch (e) {
  console.error(e.message);
  process.exit(1);
}
const isDemo = Boolean(source.demo);
const acceptsLocal = source.local;
const sourceLabel = isDemo ? 'demo' : [source.provider, acceptsLocal && 'local'].filter(Boolean).join(' + ');

// ---------------------------------------------------------------- site info
let backgrounds = {};
const refreshBackgrounds = async () => { backgrounds = await findBackgrounds(path.join(WEB_ROOT, 'backgrounds'), BG_DIR); };
await refreshBackgrounds();
setInterval(refreshBackgrounds, 5 * 60e3).unref();

let resolvedTz = null;
async function stationTz() {
  return (await siteConfig()).timezone || undefined;
}

async function siteConfig() {
  let pub = publicConfig(cfg, store.station, { backgrounds });
  if (isDemo) for (const [k, v] of Object.entries(demoConfig)) if (pub[k] === undefined || pub[k] === '' || pub[k] === 'Tornyx') pub[k] = v;
  if (!pub.timezone && isFinite(pub.latitude)) {
    resolvedTz ??= (await lookupTimezone(pub.latitude, pub.longitude)) || '';
    pub.timezone = resolvedTz;
  }
  return { ...pub, version: VERSION, mode: isDemo ? 'demo' : 'live', source: isDemo ? 'demo' : (provider?.def.label || (acceptsLocal ? 'Local station' : '')) };
}

// ---------------------------------------------------------------- cloud poll
let provider = null;
let lastError = null;
if (source.provider) {
  const def = PROVIDERS[source.provider];
  if (!def.configured(process.env)) {
    console.error(`[${def.id}] missing settings: ${def.env.join(', ')}`);
    lastError = `${def.label}: missing ${def.env.join(', ')}`;
  } else {
    provider = { def, api: def.create(process.env), seconds: Math.max(def.minSeconds ?? 30, cfg.pollSeconds || def.pollSeconds) };
  }
}

async function poll() {
  try {
    const { info, record } = await provider.api.current();
    store.station = { ...(store.station || {}), ...stripUndefined(info) };
    if (record) store.add(record, provider.def.id);
    lastError = null;
  } catch (e) {
    lastError = e.message;
    log(`[${provider.def.id}] poll failed:`, e.message);
  }
}

function stripUndefined(o = {}) {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== ''));
}

if (provider) {
  await poll();
  setTimeout(async () => {
    try {
      const rows = await provider.api.history();
      store.backfill(rows.filter((r) => r?.dateutc));
      log(`[${provider.def.id}] backfilled ${rows.length} records`);
    } catch (e) {
      log(`[${provider.def.id}] history unavailable:`, e.message);
    }
    await updateDaily();
    // Daily records: fill in past days from the provider's archive, slowly.
    if (provider.api.historyBefore && process.env.DAILY_BACKFILL !== 'false') {
      setTimeout(async () => {
        daily.runBackfill({
          fetchPage: (end) => provider.api.historyBefore(end),
          tz: await stationTz(),
          station: provider.api.station || '',
          log: (...a) => log(`[${provider.def.id}]`, ...a),
        });
      }, 3000);
    }
  }, 1500); // some APIs allow only 1 request/second
  setInterval(poll, provider.seconds * 1000).unref();
  log(`[${provider.def.id}] ${provider.def.label}: polling every ${provider.seconds}s`);
}

// ---------------------------------------------------------------- demo mode
if (isDemo) {
  const seed = demoDataset();
  store.history = [];
  store.backfill(seed.history);
  store.add(seed.current, 'demo');
  setInterval(() => store.add(demoDataset().current, 'demo'), 60_000).unref();
  daily.days = demoDays();
  log('[demo] serving generated demo data');
}

// Daily records: today's and yesterday's summaries follow the live readings.
async function updateDaily() {
  try { daily.update(store.history, await stationTz()); } catch (e) { log('[daily] update failed:', e.message); }
}
setInterval(async () => {
  store.save().catch((e) => log('[store] save failed:', e.message));
  await updateDaily();
  if (!isDemo) daily.save().catch((e) => log('[daily] save failed:', e.message));
}, 60_000).unref();

// NOAA-style monthly and yearly reports in DATA_DIR/reports, as Cumulus writes
// them (NOAAMO1226.txt, NOAAYR2026.txt) or wview does (NOAA_NAMES=wview:
// NOAA-2026-12.txt, NOAA-2026.txt), rebuilt every NOAA_INTERVAL minutes.
// NOAA_REPORTS=false turns them off. With NOAA_UPLOAD_URL they're also sent to
// another web site (FTP, FTPS or SFTP) every NOAA_UPLOAD_INTERVAL minutes.
const minutes = (v, d) => Math.min(1440, Math.max(1, Number(v) || d)) * 60e3;
const reportsEvery = minutes(process.env.NOAA_INTERVAL, 10);
const uploadEvery = minutes(process.env.NOAA_UPLOAD_INTERVAL, 5);
const reports = new ReportWriter({ dataDir: cfg.dataDir, names: process.env.NOAA_NAMES, log });
const reportsOn = !isDemo && !/^(0|false|no|off)$/i.test(process.env.NOAA_REPORTS || '');
let reportsAt = 0;
async function writeReports() {
  if (!reportsOn) return false;
  reportsAt = Date.now();
  try {
    const c = await siteConfig();
    await reports.update({ days: daily.days, units: c.units, tz: c.timezone || undefined, name: c.stationName, location: c.tagline, latitude: c.latitude, longitude: c.longitude });
    return true;
  } catch (e) { log('[reports] failed:', e.message); return false; }
}
// Where else the reports go: a web site (FTP, FTPS, SFTP) and/or a folder (this computer or a NAS).
const senders = [];
const senderErrors = [];
if (reportsOn) {
  const common = { localDir: reports.dir, dataDir: cfg.dataDir, log };
  const wanted = [];
  if ((process.env.NOAA_UPLOAD_URL || '').trim()) wanted.push(['upload', () => new Uploader({ ...common, url: process.env.NOAA_UPLOAD_URL, user: process.env.NOAA_UPLOAD_USER, password: process.env.NOAA_UPLOAD_PASSWORD, key: process.env.NOAA_UPLOAD_KEY })]);
  if ((process.env.NOAA_COPY_DIR || '').trim()) wanted.push(['folder', () => new Uploader({ ...common, folder: process.env.NOAA_COPY_DIR })]);
  for (const [kind, make] of wanted) {
    try {
      const s = make();
      senders.push(s);
      log(`[reports] ${kind === 'folder' ? 'copying' : 'sending'} NOAA reports to ${s.describe()} every ${uploadEvery / 60e3} min`);
    } catch (e) { senderErrors.push({ kind, ok: false, error: e.message }); log('[reports] not started:', e.message); }
  }
}
const hasSenders = senders.length > 0;
let uploadedAt = 0;
/** Brings the reports up to date and sends the ones that changed to each destination. */
async function uploadReports() {
  uploadedAt = Date.now();
  if (!(await writeReports())) return;
  const texts = reports.texts();
  for (const s of senders) await s.upload(texts);
}
// First run 15 s after start, then checked every 15 s so short intervals are kept.
setTimeout(() => (hasSenders ? uploadReports() : writeReports()), 15_000).unref();
setInterval(() => {
  if (!reportsAt) return; // the first run hasn't happened yet
  if (hasSenders && Date.now() - uploadedAt >= uploadEvery - 2e3) uploadReports();
  else if (Date.now() - reportsAt >= reportsEvery - 2e3) writeReports();
}, 15_000).unref();
/** How NOAA report uploads are going, for the desktop app's Settings window (null when they're off). */
export function reportUploadStatus() {
  const list = [
    ...senders.map((s) => ({ kind: s.target.protocol === 'folder' ? 'folder' : 'upload', to: s.describe(), every: uploadEvery / 60e3, ...s.status })),
    ...senderErrors,
  ];
  return list.length ? list : null;
}

// ---------------------------------------------------------------- imported history
/** Adds days from another program's history (Cumulus); used by the settings page and the desktop app. */
export async function importDays(days) {
  const n = daily.importDays(days);
  if (n) { await daily.save(); log(`[daily] imported ${n} day(s)`); writeReports(); }
  return n;
}
/** The station's time zone, for importers. */
export { stationTz };

// ---------------------------------------------------------------- settings page
const admin = createAdmin({
  dataDir: cfg.dataDir, log, version: VERSION,
  importDays, timezone: stationTz,
  status: () => {
    const days = Object.keys(daily.days).sort();
    return {
      source: isDemo ? 'Demo data' : (provider?.def.label || (acceptsLocal ? 'Local station uploads' : 'Not set')),
      lastReading: store.current?.dateutc || null, lastError,
      daily: { days: days.length, oldest: days[0] || null, done: daily.backfill.done, running: daily.running },
      upload: reportUploadStatus(),
    };
  },
  // Docker / systemd start the server again after it exits with an error code.
  restart: async () => {
    await store.save().catch(() => {});
    if (!isDemo) await daily.save().catch(() => {});
    process.exit(75);
  },
});

// ------------------------------------------------------------ local ingest
function ingest(params) {
  const pass = params.PASSKEY || params.passkey || params.ID || '';
  if (cfg.ingestPasskey && pass !== cfg.ingestPasskey) return false;
  const rec = normalizeRecord(params);
  if (rec.tempf === undefined && rec.windspeedmph === undefined && rec.humidity === undefined) return false;
  store.add(rec, 'local');
  return true;
}

// ---------------------------------------------------------------- http
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.avif': 'image/avif', '.gif': 'image/gif',
  '.webmanifest': 'application/manifest+json', '.txt': 'text/plain; charset=utf-8',
};

const cors = corsPolicy(cfg.corsOrigin);
// The webcam picture, relayed when visitors can't load it themselves (lib/webcam.js).
const webcamRelay = cfg.public.webcam?.src ? new WebcamRelay({ source: process.env.WEBCAM_URL }) : null;
let webcamError = '';

function send(res, status, body, headers = {}) {
  // Answers that allow other sites get the address for the asking page (see lib/cors.js).
  if ('access-control-allow-origin' in headers && res.cors) headers = { ...headers, ...res.cors };
  res.writeHead(status, headers);
  res.end(body);
}

function json(res, obj, status = 200) {
  send(res, status, JSON.stringify(obj), {
    'content-type': MIME['.json'],
    'cache-control': 'no-store',
    'access-control-allow-origin': cfg.corsOrigin,
  });
}

async function readBody(req, limit = 64 * 1024) {
  let size = 0;
  const chunks = [];
  for await (const c of req) {
    size += c.length;
    if (size > limit) throw new Error('body too large');
    chunks.push(c);
  }
  return Buffer.concat(chunks).toString('utf8');
}

async function serveStatic(req, res, pathname, root = WEB_ROOT) {
  let rel = decodeURIComponent(pathname);
  if (rel.endsWith('/')) rel += 'index.html';
  const file = path.resolve(root, '.' + rel);
  if (!file.startsWith(root + path.sep)) return send(res, 403, 'Forbidden');
  try {
    const data = await fs.readFile(file);
    const ext = path.extname(file);
    send(res, 200, req.method === 'HEAD' ? undefined : data, {
      'content-type': MIME[ext] || 'application/octet-stream',
      'cache-control': ext === '.html' ? 'no-cache' : 'public, max-age=300',
    });
  } catch {
    send(res, 404, 'Not found', { 'content-type': 'text/plain' });
  }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const p = url.pathname;
  res.cors = cors(req.headers.origin);
  try {
    if (await admin.handle(req, res, url)) return;
    if (req.method === 'OPTIONS') {
      return send(res, 204, undefined, {
        'access-control-allow-origin': cfg.corsOrigin,
        'access-control-allow-methods': 'GET, POST, OPTIONS',
      });
    }

    // Station uploads: Ambient "Customized" (GET), Ecowitt (POST), Wunderground (GET).
    if (/^\/(data\/report\/?|weatherstation\/updateweatherstation\.php)$/.test(p)) {
      if (!acceptsLocal) return send(res, 403, 'local ingest disabled (set DATA_SOURCE=local or LOCAL_INGEST=true)');
      // Uploads come from the station on the home network. Through a Cloudflare
      // tunnel anyone could post readings, so only with a passkey to check.
      const viaCloudflare = req.headers['cf-connecting-ip'] || req.headers['cf-ray'] || /cloudflare/i.test(req.headers['cdn-loop'] || '');
      if (viaCloudflare && !cfg.ingestPasskey) return send(res, 403, 'station uploads are not accepted through the tunnel (set INGEST_PASSKEY to allow them)');
      const params = Object.fromEntries(url.searchParams);
      if (req.method === 'POST') Object.assign(params, Object.fromEntries(new URLSearchParams(await readBody(req))));
      const ok = ingest(params);
      return send(res, ok ? 200 : 400, ok ? 'success' : 'rejected', { 'content-type': 'text/plain' });
    }

    if (p === '/healthz') {
      const age = store.current ? Date.now() - store.current.dateutc : null;
      return json(res, { ok: true, version: VERSION, source: sourceLabel, lastReadingFrom: store.source, dataAgeSeconds: age && Math.round(age / 1000), lastError });
    }
    if (p === '/api/config.json') {
      // The gear button to the settings page: only for requests from the home network.
      return json(res, { ...(await siteConfig()), ...(admin.offerTo(req) ? { settingsUrl: '/admin/' } : {}) });
    }
    if (p === '/api/current.json') {
      return json(res, { data: store.current, updated: store.lastUpdate, source: store.source, error: store.current ? null : lastError });
    }
    if (p === '/api/tv.json') { // the TV apps (Roku): everything worked out and formatted
      return json(res, tvSummary({ current: store.current, history: store.historySince(26), config: await siteConfig(), updated: store.lastUpdate }));
    }
    if (p === '/api/history.json') {
      const hours = Math.min(cfg.historyHours, Math.max(1, Number(url.searchParams.get('hours')) || 24));
      return json(res, { data: store.historySince(hours) });
    }
    if (p === '/api/webcam.jpg') {
      if (!webcamRelay) return send(res, 404, 'No webcam picture is set up', { 'content-type': 'text/plain' });
      try {
        const pic = await webcamRelay.get();
        webcamError = '';
        return send(res, 200, req.method === 'HEAD' ? undefined : pic.body, {
          'content-type': pic.type, 'cache-control': 'no-cache', 'last-modified': pic.modified.toUTCString(),
          'access-control-allow-origin': cfg.corsOrigin, 'x-content-type-options': 'nosniff',
        });
      } catch (e) {
        if (e.message !== webcamError) log('[webcam]', e.message); // once, not every minute
        webcamError = e.message;
        return send(res, e.status || 502, 'Webcam picture unavailable', { 'content-type': 'text/plain', 'cache-control': 'no-store' });
      }
    }
    if (p === '/api/daily.json') {
      await updateDaily();
      return json(res, { ...daily.toJSON(), timezone: await stationTz() || null });
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method not allowed');
    // NOAA reports written to DATA_DIR/reports (for links from other web pages).
    if (p.startsWith('/reports/')) {
      const file = reports.file(p.slice(9));
      try {
        if (!file) throw new Error('no');
        const text = await fs.readFile(file);
        return send(res, 200, req.method === 'HEAD' ? undefined : text, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'public, max-age=300', 'access-control-allow-origin': cfg.corsOrigin });
      } catch { return send(res, 404, 'Not found', { 'content-type': 'text/plain' }); }
    }
    // Custom background photos may also live in DATA_DIR/backgrounds (e.g. a Docker volume).
    if (p.startsWith('/backgrounds/')) {
      try { await fs.access(path.join(BG_DIR, decodeURIComponent(p.slice(13)))); return serveStatic(req, res, p.slice(12), BG_DIR); } catch { /* fall through to web/ */ }
    }
    return serveStatic(req, res, p);
  } catch (e) {
    log('[http]', e.message);
    if (!res.headersSent) send(res, 500, 'Server error');
  }
});

// Resolves with the port actually in use (the desktop app needs it).
export const ready = new Promise((resolve, reject) => {
  const host = process.env.HOST || undefined; // default: all interfaces
  let fellBack = false;
  server.on('error', (e) => {
    // Desktop app: if the port is busy, take any free one rather than failing.
    if (e.code === 'EADDRINUSE' && process.env.PORT_FALLBACK === 'true' && !fellBack) {
      fellBack = true;
      log(`port ${cfg.port} is busy; picking a free port`);
      server.listen(0, host);
      return;
    }
    console.error(`Cannot listen on port ${cfg.port}: ${e.message}`);
    reject(e);
    if (process.env.VORTEX_EMBEDDED !== 'true') process.exit(1);
  });
  server.listen(cfg.port, host, () => {
    const port = server.address().port;
    log(`Tornyx ${VERSION} listening on ${host || '*'}:${port} (source: ${sourceLabel || 'none'})`);
    if (acceptsLocal) log(`Station upload endpoint: http://<this-host>:${port}/data/report/`);
    admin.announce(port);
    resolve(port);
  });
});

export async function shutdown() {
  log('shutting down');
  await store.save().catch(() => {});
  if (!isDemo) await daily.save().catch(() => {});
  if (process.env.VORTEX_EMBEDDED === 'true') return;
  process.exit(0);
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
