// Tornyx on a TV (tv.html). Reads api/tv.json, the same summary the Roku app
// uses, every 30 seconds and lays it out for a 1920 × 1080 screen.
//
// Where the data comes from, as for the dashboard (app.js):
//   - the Tornyx server or Pages site this page is served from (api/, or the
//     live server env.js names, falling back to the snapshot);
//   - in the Android app, its own data source (VORTEX_ENV.local).
// Remote: OK opens the menu (panel choice, settings); Back closes it.

import { Radar } from './radar.js';
import { Scene } from './scene.js';

const env = window.VORTEX_ENV || {};
const qs = new URLSearchParams(location.search);
const $ = (id) => document.getElementById(id);

// ------------------------------------------------------------------ fit to the screen
const stage = $('stage');
function fit() {
  const s = Math.min(innerWidth / 1920, innerHeight / 1080);
  stage.style.transform = `translate(${(innerWidth - 1920 * s) / 2}px, ${(innerHeight - 1080 * s) / 2}px) scale(${s})`;
}
addEventListener('resize', fit);
fit();

// ------------------------------------------------------------------ data
let apiBase = qs.get('api') || env.apiBase || 'api/';
if (!apiBase.endsWith('/')) apiBase += '/';
const fallbackBase = !qs.get('api') && env.apiBase && apiBase !== 'api/' ? 'api/' : null;
let local = null;

// Opened from the tornyx.org TV launcher (the Vega OS app, a TV browser): it can change the server.
const LAUNCHER_KEY = 'tornyx.tv.launcher';
const webAddress = (s) => { try { return /^https?:$/.test(new URL(s).protocol) ? new URL(s).href : null; } catch { return null; } };
if (webAddress(qs.get('launcher'))) localStorage.setItem(LAUNCHER_KEY, webAddress(qs.get('launcher')));
const launcher = webAddress(localStorage.getItem(LAUNCHER_KEY));

async function fetchJSON(base, name, timeout = 15_000) {
  const res = await fetch(new URL(base + name, location.href), { cache: 'no-store', signal: AbortSignal.timeout(timeout) });
  if (!res.ok) throw new Error(`${res.status}`);
  return res.json();
}

async function getTv() {
  if (env.local) {
    local ??= await import(env.local);
    return local.api('tv.json');
  }
  if (!fallbackBase) return fetchJSON(apiBase, 'tv.json');
  try {
    return await fetchJSON(apiBase, 'tv.json', 10_000);
  } catch {
    return fetchJSON(fallbackBase, 'tv.json'); // the live server is down: the Pages snapshot
  }
}

/** Full address of the webcam picture: tv.json gives "api/webcam.jpg" for one the server relays. */
function camAddress(url) {
  if (!url) return null;
  if (!url.startsWith('api/')) return url;
  const name = url.slice(4);
  if (env.local) return local?.assetUrl?.(name) || null;
  return new URL(apiBase + name, location.href).href;
}

// ------------------------------------------------------------------ show
let data = null;
let failures = 0;

function ago(min) {
  if (min < 1) return 'just now';
  if (min < 60) return `${Math.round(min)} minute${Math.round(min) === 1 ? '' : 's'} ago`;
  const h = Math.round(min / 60);
  if (h < 48) return `${h} hour${h === 1 ? '' : 's'} ago`;
  return `${Math.round(h / 24)} days ago`;
}
const set = (id, text) => { $(id).textContent = text ?? ''; };
const at = (t) => (t ? `  at ${t}` : '');

function show(d) {
  data = d;
  set('station', d.station || 'Tornyx Weather');
  document.title = d.station ? `${d.station} · Tornyx` : 'Tornyx Weather';
  if (!d.ok) {
    set('status', 'Waiting for the first reading from your station…');
    $('status').className = '';
    return;
  }
  const stale = d.ageMinutes != null && d.ageMinutes >= 15;
  set('status', d.ageMinutes == null ? '' : stale ? `Last reading ${ago(d.ageMinutes)}: is the station online?` : `Updated ${ago(d.ageMinutes)}`);
  $('status').className = stale ? 'warn' : '';

  setSky(d);
  set('temp', d.temp);
  set('unit', d.unit?.temp);
  set('trend', d.trend1h ? `${d.trend1h} in the last hour` : '');
  set('condition', d.condition);
  set('feels', d.feels ? `Feels like ${d.feels}` : '');
  set('high', d.high ? `High ${d.high}${at(d.highAt)}` : '');
  set('low', d.low ? `Low ${d.low}${at(d.lowAt)}` : '');

  const sp = d.unit?.speed || '';
  if (d.windDir === 'Calm') {
    set('wind', 'Calm');
    $('arrow').hidden = true;
  } else {
    set('wind', `${d.wind ?? '--'} ${sp}`);
    $('arrow').hidden = d.windDeg == null;
    // The arrow points where the wind blows to; ➤ points east (90°) as drawn.
    if (d.windDeg != null) $('arrow').style.transform = `rotate(${((d.windDeg + 180) % 360) - 90}deg)`;
  }
  set('wind-sub', `${d.windDir || ''}  ·  gusts ${d.gust ?? '--'}`);
  const rn = d.unit?.rain || '';
  set('rain', `${d.rainToday ?? '--'} ${rn}`);
  set('rain-sub', d.rainMonth != null ? `This month ${d.rainMonth} ${rn}` : '');
  set('pressure', `${d.pressure ?? '--'} ${d.unit?.pressure || ''}`);
  set('pressure-sub', d.pressureTrend);
  set('humidity', d.humidity ?? '--');
  set('humidity-sub', d.dew ? `Dew point ${d.dew}` : '');
  if (d.day === true || d.indoor == null) {
    set('last-title', 'UV · Sun');
    set('last', `UV ${d.uv ?? '--'}`);
    set('last-sub', d.solar ? `Solar ${d.solar}` : '');
  } else {
    set('last-title', 'Indoor');
    set('last', d.indoor);
    set('last-sub', 'Inside temperature');
  }
  set('forecast', d.forecast ? `Forecast:  ${d.forecast}` : '');

  setupCam(d.webcam);
  setupRadar(d);
  drawChart(d.chart);
  updatePanels();
}

async function poll() {
  try {
    show(await getTv());
    failures = 0;
    if (!alertsStarted) { alertsStarted = true; checkAlerts(); }
  } catch (e) {
    failures++;
    if (env.local) {
      set('status', `No weather to show yet (${e.message}). Press OK, then Settings, to connect your station.`);
    } else {
      const where = new URL(apiBase, location.href).host || 'the server';
      const old = e.message === '404' ? ' (it answered, but has no TV data: update Tornyx on the server to 1.7.3 or later)' : '';
      set('status', `Can't reach ${where}${old}. Trying again…`);
    }
    $('status').className = 'warn';
    if (!data) set('station', 'Tornyx Weather');
  }
}

// ------------------------------------------------------------------ sky
// The dashboard's animated background: clouds, rain, snow, lightning, sun and moon where they really are.
let scene = null;
function setSky(d) {
  const k = d.sky || {};
  const cond = { scene: d.scene || 'clear-night', cloud: k.cloud ?? 0.15, intensity: k.intensity ?? 0, day: d.day === true, wind: k.windMph ?? 0, winddir: k.winddir ?? undefined };
  const astro = { sunElevation: k.sunElevation ?? (cond.day ? 35 : -30), sunAzimuth: k.sunAzimuth ?? 180, moonPhase: k.moonPhase };
  if (!scene) {
    scene = new Scene($('scene'), $('sky'));
    // The dashboard puts the moon top right, where the TV screen has its clock: move it to the empty middle of the header.
    const moon = scene.moon.bind(scene);
    scene.moon = (x, y, r, phase, a) => moon(scene.w * 0.5, scene.h * 0.09, r, phase, a);
  }
  scene.set(cond, astro, null);
  scene.start();
}

// ------------------------------------------------------------------ webcam
let camUrl = null;
let camTimer = null;
function setupCam(cam) {
  const url = camAddress(cam?.url);
  if (!url) { camUrl = null; clearInterval(camTimer); return; }
  set('cam-title', cam.title || 'Webcam');
  if (url === camUrl) return;
  camUrl = url;
  reloadCam();
  clearInterval(camTimer);
  camTimer = setInterval(reloadCam, Math.max(10, cam.refresh || 60) * 1000);
}
function reloadCam() {
  if (!camUrl) return;
  $('cam').src = `${camUrl}${camUrl.includes('?') ? '&' : '?'}t=${Date.now()}`;
}

// ------------------------------------------------------------------ radar
let radarKey = null;
let radar = null;
function setupRadar(d) {
  const ok = d.radar && d.latitude != null && d.longitude != null;
  radarKey = ok ? `${d.radar.provider}|${d.radar.zoom}|${d.latitude}|${d.longitude}` : null;
}
function startRadar() {
  if (radar || !radarKey || typeof L === 'undefined') return;
  // The dashboard's radar, without its buttons.
  const dummy = () => document.createElement('span');
  const time = dummy();
  radar = new Radar({ el: $('radar-map'), timeEl: time, barEl: dummy(), playBtn: dummy(), playIcon: dummy(), expandBtn: dummy(), card: dummy(), timeZone: undefined });
  radar.init({ lat: data.latitude, lon: data.longitude, zoom: data.radar.zoom, provider: data.radar.provider, theme: 'dark' });
  new MutationObserver(() => {
    const t = time.textContent.replace(/^·\s*/, '');
    set('radar-title', t === 'unavailable' ? 'Radar unavailable right now' : t ? `Radar  ·  ${t}` : 'Radar');
  }).observe(time, { childList: true, characterData: true, subtree: true });
}

// ------------------------------------------------------------------ chart
function drawChart(points) {
  const bars = $('bars');
  bars.replaceChildren();
  const vals = (points || []).filter((p) => p != null);
  if (!vals.length) { $('chart-range').replaceChildren(); return; }
  const lo = Math.min(...vals);
  const hi = Math.max(...vals);
  const span = Math.max(2, hi - lo);
  const deg = '°';
  $('chart-range').innerHTML = `<span class="hi">High ${Math.round(hi)}${deg}</span><span class="lo">Low ${Math.round(lo)}${deg}</span>`;
  bars.setAttribute('aria-label', `Temperature over the last 24 hours: low ${Math.round(lo)}${deg}, high ${Math.round(hi)}${deg}, now ${Math.round(vals[vals.length - 1])}${deg}`);
  for (const p of points) {
    const b = document.createElement('div');
    b.style.height = p == null ? '0' : `${3 + ((p - lo) / span) * 97}%`;
    if (p == null) b.style.visibility = 'hidden';
    bars.append(b);
  }
}

// ------------------------------------------------------------------ the right-hand panel
const PANEL_KEY = 'tornyx.tv.panel';
const CHOICES = [
  { id: 'auto', label: 'Automatic', note: 'webcam if the server has one, otherwise radar; takes turns with the chart' },
  { id: 'webcam', label: 'Webcam' },
  { id: 'radar', label: 'Radar' },
  { id: 'chart', label: '24-hour chart' },
  { id: 'all', label: 'Take turns: all of them' },
];
let panelMode = localStorage.getItem(PANEL_KEY) || 'auto';
let panels = [];
let panelIdx = 0;

function panelList() {
  const cam = Boolean(camUrl);
  const rad = Boolean(radarKey);
  if (panelMode === 'webcam' && cam) return ['cam'];
  if (panelMode === 'radar' && rad) return ['radar'];
  if (['chart', 'webcam', 'radar'].includes(panelMode)) return ['chart'];
  if (panelMode === 'all') return [...(cam ? ['cam'] : []), ...(rad ? ['radar'] : []), 'chart'];
  if (cam) return ['cam', 'chart'];
  if (rad) return ['radar', 'chart'];
  return ['chart'];
}
function updatePanels() {
  const list = panelList();
  if (list.join() === panels.join()) return;
  panels = list;
  panelIdx = 0;
  showPanel();
}
function showPanel() {
  const cur = panels[panelIdx];
  $('pane-cam').hidden = cur !== 'cam';
  $('pane-radar').hidden = cur !== 'radar';
  $('pane-chart').hidden = cur !== 'chart';
  if (cur === 'radar') {
    startRadar();
    setTimeout(() => radar?.map?.invalidateSize(), 50);
  }
}
setInterval(() => {
  if (panels.length < 2) return;
  panelIdx = (panelIdx + 1) % panels.length;
  showPanel();
}, 15_000);

// ------------------------------------------------------------------ weather alerts (National Weather Service)
let alertsStarted = false;
async function checkAlerts() {
  const d = data;
  if (!d || d.nwsAlerts !== true || d.latitude == null || d.longitude == null) return;
  try {
    const res = await fetch(`https://api.weather.gov/alerts/active?point=${d.latitude.toFixed(4)},${d.longitude.toFixed(4)}`, { headers: { accept: 'application/geo+json' } });
    if (!res.ok) return; // outside the US, or NWS is busy: leave it as it was
    const j = await res.json();
    const names = [...new Set((j.features || []).map((f) => f.properties?.event).filter(Boolean))];
    const bar = $('alert');
    if (!names.length) { bar.hidden = true; return; }
    bar.textContent = names.join('   ·   ');
    bar.className = names.some((n) => n.includes('Warning')) ? '' : names.some((n) => n.includes('Watch')) ? 'watch' : 'advisory';
    bar.hidden = false;
  } catch { /* try again later */ }
}
setInterval(checkAlerts, 5 * 60e3);

// ------------------------------------------------------------------ clock, burn-in
function tick() {
  const now = new Date();
  set('clock', now.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }));
  set('date', now.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' }));
}
tick();
setInterval(tick, 5000);
// Everything moves a few pixels now and then, so a TV left on it doesn't burn in.
setInterval(() => {
  const r = (n) => Math.round((Math.random() * 2 - 1) * n);
  $('page').style.transform = `translate(${r(12)}px, ${r(8)}px)`;
}, 180_000);
setTimeout(() => $('hint').classList.add('gone'), 20_000);

// ------------------------------------------------------------------ menu (OK on the remote)
const menu = $('menu');
function button(label, note, onClick, on = false) {
  const b = document.createElement('button');
  b.textContent = label;
  if (note) { const n = document.createElement('span'); n.className = 'note'; n.textContent = note; b.append(n); }
  if (on) { b.classList.add('on'); b.setAttribute('aria-current', 'true'); }
  b.addEventListener('click', onClick);
  return b;
}
function openMenu() {
  const where = env.local ? 'This app’s settings' : new URL(apiBase, location.href).origin;
  set('menu-server', `Data from ${where}`);
  $('panel-choices').replaceChildren(...CHOICES.map((c) => button(c.label, c.id === 'auto' ? c.note : '', () => {
    panelMode = c.id;
    localStorage.setItem(PANEL_KEY, panelMode);
    panels = [];
    updatePanels();
    closeMenu();
  }, c.id === panelMode)));
  const actions = [];
  if (window.VortexAndroid) actions.push(button('Settings', 'server address, station, updates', () => { location.href = 'settings.html'; }));
  else if (launcher) actions.push(button('Change the server', '', () => { location.href = `${launcher}${launcher.includes('?') ? '&' : '?'}change=1`; }));
  actions.push(button('Close', '', closeMenu));
  $('menu-actions').replaceChildren(...actions);
  menu.hidden = false;
  history.pushState({ menu: true }, ''); // Back on the remote closes the menu
  (menu.querySelector('button.on') || menu.querySelector('button')).focus();
}
function closeMenu() {
  if (menu.hidden) return;
  menu.hidden = true;
  if (history.state?.menu) history.back();
}
addEventListener('popstate', () => { menu.hidden = true; });
window.tornyxTvMenu = () => (menu.hidden ? openMenu() : closeMenu()); // the Android app's Menu button

addEventListener('keydown', (e) => {
  const k = e.key;
  if (menu.hidden) {
    if (k === 'Enter' || k === ' ' || k === 'ContextMenu' || k === 'm' || k === 'MediaPlayPause') { e.preventDefault(); openMenu(); }
    return;
  }
  if (k === 'Escape' || k === 'Backspace' || k === 'GoBack' || k === 'BrowserBack') { e.preventDefault(); closeMenu(); return; }
  if (k === 'ArrowDown' || k === 'ArrowUp') {
    e.preventDefault();
    const all = [...menu.querySelectorAll('button')];
    const i = all.indexOf(document.activeElement);
    all[(i + (k === 'ArrowDown' ? 1 : all.length - 1)) % all.length].focus();
  }
});

poll();
setInterval(poll, 30_000);
