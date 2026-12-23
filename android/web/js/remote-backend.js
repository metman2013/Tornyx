// Tornyx for Android, "my Tornyx server or website" mode: the data comes from
// a Tornyx server (e.g. http://192.168.1.20:8082) or a Tornyx website (e.g.
// https://weather.example.com). The app fetches it itself, so the server's
// CORS_ORIGIN setting doesn't matter.
//
// A website published with GitHub Pages names its live server in env.js
// (REMOTE_API_URL) and keeps a snapshot in api/. Like the website, the app
// reads the live server and falls back to the snapshot while it's down.

import { allowNative } from './native.js';

/** Turns what the user typed into the site's root URL ("https://host/path/"). */
export function siteRoot(input) {
  let s = String(input || '').trim();
  if (!s) throw new Error('No server address is set. Open Settings to add it.');
  if (!/^https?:\/\//i.test(s)) s = `http://${s}`;
  const u = new URL(s);
  u.search = ''; u.hash = '';
  u.pathname = u.pathname.replace(/\/(api\/?|index\.html)?$/, '') + '/';
  return u;
}

async function get(url, { timeout = 15_000, text = false } = {}) {
  const res = await fetch(`${url}${url.includes('?') ? '&' : '?'}_=${Date.now()}`, { signal: AbortSignal.timeout(timeout), headers: { accept: text ? '*/*' : 'application/json' } });
  if (!res.ok) throw new Error(`${new URL(url).host}: ${res.status}`);
  return text ? res.text() : res.json();
}

export function create(address) {
  const root = siteRoot(address);
  allowNative(root.host);
  const snapshotBase = new URL('api/', root).href;
  let liveBase = snapshotBase;
  let fallbackBase = null;
  let fallback = false;

  // A Pages site says where its live data is in env.js; a Tornyx server doesn't.
  const ready = (async () => {
    try {
      const js = await get(new URL('env.js', root).href, { timeout: 10_000, text: true });
      const m = /apiBase\s*:\s*("(?:[^"\\]|\\.)*")/.exec(js);
      if (m) {
        let live = new URL(JSON.parse(m[1]), root).href;
        if (!live.endsWith('/')) live += '/';
        if (live !== snapshotBase) {
          allowNative(new URL(live).host);
          liveBase = live;
          fallbackBase = snapshotBase;
        }
      }
    } catch { /* no env.js: a plain Tornyx server */ }
  })();

  async function api(name) {
    await ready;
    if (!fallbackBase) return get(liveBase + name);
    let j;
    try {
      j = await get(liveBase + name, { timeout: 10_000 });
      if (fallback) console.info('Live data is back');
      fallback = false;
    } catch (e) {
      if (!fallback) console.warn(`Live data unavailable (${e.message}); showing the latest snapshot`);
      fallback = true;
      j = await get(fallbackBase + name);
    }
    if (name.startsWith('current.json')) j.fallback = fallback;
    if (name.startsWith('config.json') && !fallback && j.mode === 'snapshot') j.mode = 'live';
    return j;
  }

  /** Full address of a file the server serves under api/ (the webcam picture), or null before it's known. */
  const assetUrl = (name) => liveBase + name;
  return { api, assetUrl, ready, describe: () => root.host };
}
