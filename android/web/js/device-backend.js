// Tornyx for Android, "this phone" mode: does the server's job inside the
// app. It polls the station's cloud API with the keys from the app's settings,
// keeps a rolling history on the phone, and answers the dashboard's
// api/*.json requests. The provider code is the same as the server's.

import { loadConfig, publicConfig } from '../server/lib/config.js';
import { slimForHistory } from '../server/lib/normalize.js';
import { getJSON } from '../server/lib/http.js';
import { demoDataset, demoConfig } from '../server/lib/demo.js';
import { PROVIDERS, resolveSource } from '../server/providers/index.js';

import { settings, allowNative } from './native.js';
import { wllBase } from '../server/providers/wll.js';
import { summarizeDays, mergeDays, walkBack } from './daily.js';
import { demoDays } from '../server/lib/demo.js';

// ------------------------------------------------------------ settings
const env = settings.exists ? { ...settings.env } : { DATA_SOURCE: 'demo' };
const cfg = loadConfig(env);
const log = (...a) => console.log('[vortex]', ...a);

let source;
let lastError = null;
try {
  source = resolveSource(env);
} catch (e) {
  source = { provider: null };
  lastError = e.message;
}
const isDemo = Boolean(source.demo) || (!source.provider && !lastError && env.DATA_SOURCE !== 'local');
if (env.DATA_SOURCE === 'local') lastError = 'Local station uploads need the server or desktop app. Choose your station’s cloud service in Settings.';

// ------------------------------------------------------------ store
// Same rules as server/lib/store.js, kept in localStorage.
const KEY = 'vortex.store.v1';
const MIN_SPACING_MS = 60_000;
const maxAgeMs = cfg.historyHours * 3600e3;
// A different station or source starts a fresh history.
const signature = hash(JSON.stringify(Object.entries(env)
  .filter(([k]) => /^(DATA_SOURCE|AMBIENT_MAC|ECOWITT_MAC|WU_STATION|WEATHERLINK_STATION|WLL_HOST|TEMPEST_STATION|LATITUDE|LONGITUDE)/.test(k))
  .sort()));

const store = (() => {
  try {
    const s = JSON.parse(localStorage.getItem(KEY));
    if (s && s.signature === signature && Array.isArray(s.history)) return s;
  } catch { /* start fresh */ }
  return { signature, current: null, station: null, lastUpdate: 0, source: null, history: [] };
})();

function hash(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(16);
}

function prune() {
  const cutoff = Date.now() - maxAgeMs;
  store.history = store.history.filter((r) => r.dateutc >= cutoff).sort((a, b) => a.dateutc - b.dateutc);
}

let saveTimer = null;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try { localStorage.setItem(KEY, JSON.stringify(store)); } catch (e) { log('save failed', e.message); }
  }, 2000);
}

function add(record, src) {
  if (!record?.dateutc) return;
  if (!store.current || record.dateutc >= store.current.dateutc) {
    store.current = record;
    store.lastUpdate = Date.now();
    store.source = src;
  }
  const last = store.history[store.history.length - 1];
  if (!last || record.dateutc - last.dateutc >= MIN_SPACING_MS) {
    store.history.push(slimForHistory(record));
    prune();
  }
  save();
}

function backfill(records) {
  const have = new Set(store.history.map((r) => r.dateutc));
  for (const r of records) if (r?.dateutc && !have.has(r.dateutc)) store.history.push(slimForHistory(r));
  prune();
  save();
}

// ------------------------------------------------------------ daily records
// One summary per day (web/js/daily.js), kept on the phone. Past days are
// filled in from the station's archive while the app is open.
const DAILY_KEY = 'vortex.daily.v1';
const daily = (() => {
  try {
    const d = JSON.parse(localStorage.getItem(DAILY_KEY));
    if (d && d.signature === signature && d.days) return d;
  } catch { /* start fresh */ }
  return { signature, days: {}, backfill: { cursor: 0, done: false } };
})();
let dailyRunning = false;
let dailyTimer = null;
function saveDaily(now = false) {
  clearTimeout(dailyTimer);
  const write = () => { try { localStorage.setItem(DAILY_KEY, JSON.stringify(daily)); } catch (e) { log('daily save failed', e.message); } };
  if (now) write(); else dailyTimer = setTimeout(write, 5000);
}
function updateDaily() {
  if (isDemo || !store.history.length) return;
  if (mergeDays(daily.days, summarizeDays(store.history, tz || undefined)).length) saveDaily();
}
async function backfillDaily() {
  if (dailyRunning || !provider?.api.historyBefore || !tz) return;
  dailyRunning = true;
  const pause = () => { saveDaily(true); return new Promise((r) => setTimeout(r, 2000)); };
  const fetchPage = async (end) => {
    for (let tries = 0; ; tries++) {
      try { return await provider.api.historyBefore(end); } catch (e) {
        if (tries >= 5) throw e;
        await new Promise((r) => setTimeout(r, 10_000 * (tries + 1)));
      }
    }
  };
  try {
    if (daily.backfill.cursor) await walkBack({ days: daily.days, tz, fetchPage, state: {}, until: 'known', pause, log });
    if (!daily.backfill.done) await walkBack({ days: daily.days, tz, fetchPage, state: daily.backfill, until: 'end', pause, log });
  } catch (e) {
    log('daily backfill stopped:', e.message);
  } finally {
    dailyRunning = false;
    saveDaily(true);
  }
}

// ------------------------------------------------------------ polling
const stripEmpty = (o = {}) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== ''));
let provider = null;
let ready = Promise.resolve();

if (isDemo) {
  const seed = demoDataset();
  store.history = [];
  store.current = null;
  backfill(seed.history);
  add(seed.current, 'demo');
  setInterval(() => add(demoDataset().current, 'demo'), 60_000);
} else if (source.provider) {
  const def = PROVIDERS[source.provider];
  if (!def.configured(env)) {
    lastError = `${def.label}: missing ${def.env.filter((k) => !env[k]).join(', ')}. Open Settings to add them.`;
  } else {
    // The WeatherLink Live box on the home Wi-Fi: the app fetches it (no CORS there).
    if (def.id === 'wll') try { allowNative(new URL(wllBase(env.WLL_HOST)).host); } catch {}
    provider = { def, api: def.create(env), seconds: Math.max(30, cfg.pollSeconds || def.pollSeconds) };
    const poll = async () => {
      try {
        const { info, record } = await provider.api.current();
        store.station = { ...(store.station || {}), ...stripEmpty(info) };
        if (record) add(record, def.id);
        lastError = null;
      } catch (e) {
        lastError = e.message;
        log(`${def.id} poll failed:`, e.message);
      }
    };
    // The dashboard's first request waits for the first reading (up to 20 s).
    ready = Promise.race([poll(), new Promise((r) => setTimeout(r, 20_000))]);
    ready.then(() => setTimeout(async () => {
      try { backfill(await provider.api.history()); } catch (e) { log('history unavailable:', e.message); }
      await siteConfig().catch(() => {}); // learns the time zone
      updateDaily();
      setTimeout(backfillDaily, 3000);
    }, 1500)); // some APIs allow one request per second
    setInterval(updateDaily, 5 * 60e3);
    setInterval(poll, provider.seconds * 1000);
  }
}

// ------------------------------------------------------------ api
let tz = null; // the station's time zone, once known
let lookedUpTz = null;
async function lookupTimezone(lat, lon) {
  if (!isFinite(lat) || !isFinite(lon)) return '';
  try {
    const j = await getJSON(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&timezone=auto&forecast_days=1`, { label: 'timezone lookup', timeout: 8000 });
    return j?.timezone || '';
  } catch { return ''; }
}

async function siteConfig() {
  const pub = publicConfig(cfg, store.station || {}, { backgrounds: {} });
  if (isDemo) for (const [k, v] of Object.entries(demoConfig)) if (pub[k] === undefined || pub[k] === '' || pub[k] === 'Tornyx') pub[k] = v;
  if (!pub.timezone && isFinite(pub.latitude)) {
    lookedUpTz ??= await lookupTimezone(pub.latitude, pub.longitude);
    pub.timezone = lookedUpTz;
  }
  tz = pub.timezone || null;
  // No server to relay the webcam picture here: the phone loads it itself
  // (a camera on the home network works while the phone is on that network).
  if (pub.webcam?.src) {
    const url = String(env.WEBCAM_URL || '').trim();
    pub.webcam = /^https?:\/\//i.test(url) ? { title: pub.webcam.title, refresh: pub.webcam.refresh, url } : null;
  }
  return {
    ...pub, version: settings.version, mode: isDemo ? 'demo' : 'live',
    source: isDemo ? 'demo' : (provider?.def.label || ''),
  };
}

/** Answers what the server would for api/<name> (e.g. "history.json?hours=24"). */
export async function api(name) {
  await ready;
  const [file, query = ''] = name.split('?');
  if (file === 'config.json') return siteConfig();
  if (file === 'current.json') {
    return { data: store.current, updated: store.lastUpdate, source: store.source, error: store.current ? null : lastError };
  }
  if (file === 'tv.json') { // the TV screen (tv.html): the same summary the server makes for its TV apps
    const { tvSummary } = await import('../server/lib/tv.js');
    const cutoff = Date.now() - 26 * 3600e3;
    return tvSummary({ current: store.current, history: store.history.filter((r) => r.dateutc >= cutoff), config: await siteConfig(), updated: store.lastUpdate });
  }
  if (file === 'history.json') {
    const hours = Math.min(cfg.historyHours, Math.max(1, Number(new URLSearchParams(query).get('hours')) || 24));
    const cutoff = Date.now() - hours * 3600e3;
    return { data: store.history.filter((r) => r.dateutc >= cutoff) };
  }
  if (file === 'daily.json') {
    if (isDemo) return { days: demoDays(), backfill: { done: true }, timezone: demoConfig.timezone };
    await siteConfig().catch(() => {});
    updateDaily();
    return { days: daily.days, backfill: { done: daily.backfill.done, running: dailyRunning, oldest: Object.keys(daily.days).sort()[0] || null }, timezone: tz || null };
  }
  throw new Error(`${name}: 404`);
}
