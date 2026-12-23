// Tornyx dashboard

import { stationForecast, meanDirection } from './forecast.js';
import { makeFormatter, compassDir, beaufort, uvInfo, pm25ToAqi, aqiInfo, comfort } from './units.js';
import { classify, feelWord, photoFor } from './conditions.js';
import { Scene } from './scene.js';
import { sparkline, TimeChart } from './charts.js';
import { Radar } from './radar.js';
import { sunTimes, isDaytime, sunPosition, moonPhase } from './sun.js';
import { loadAlerts, loadForecast } from './nws.js';
import { almanac, moonSvg, startOfDay } from './almanac.js';
import { summarize, recentRain } from './daystats.js';
import { createRecordsView } from './records-view.js';
import { setupCamera } from './camera.js';
import { setupWebcam } from './webcam.js';

const $ = (id) => document.getElementById(id);
const qs = new URLSearchParams(location.search);
const env = window.VORTEX_ENV || {};
let apiBase = qs.get('api') || env.apiBase || 'api/';
if (!apiBase.endsWith('/')) apiBase += '/';
// A site that reads live data from another server (Pages + REMOTE_API_URL)
// still has its own snapshot in api/: use it while that server can't be reached.
const fallbackBase = !qs.get('api') && env.apiBase && apiBase !== 'api/' ? 'api/' : null;

const BG_MODES = ['weather', 'temperature', 'minimal'];
const BG_LABEL = { weather: 'Weather', temperature: 'Temp', minimal: 'Plain' };
const state = { view: 'now', historyAll: [], radar: null, sky: null, scene: null, bg: 'weather', cond: null, config: {}, current: null, updated: 0, history: [], fmt: makeFormatter('imperial'), tz: undefined, chart: 'temp', windAngle: null, avgAngle: null };

// ------------------------------------------------------------------ fetch
// Apps that bundle the dashboard (Android) supply the data from inside the
// page instead of a server: VORTEX_ENV.local names a module exporting
// api(name), and optionally views() and setView(id) for a data-source switch.
let localModule = null;
const loadLocal = () => (localModule ??= import(env.local));
async function getJSON(name) {
  if (env.local) {
    const j = await (await loadLocal()).api(name);
    if (name.startsWith('current.json')) setFallback(Boolean(j.fallback));
    return j;
  }
  if (!fallbackBase) return fetchJSON(apiBase, name);
  try {
    const j = await fetchJSON(apiBase, name, 10_000);
    setFallback(false);
    return j;
  } catch (e) {
    const j = await fetchJSON(fallbackBase, name);
    if (!state.fallback) console.warn(`Live data unavailable (${e.message}); showing the latest snapshot`);
    state.fallback = true;
    return j;
  }
}

function setFallback(on) {
  if (!on && state.fallback) {
    if (state.config.mode === 'snapshot') state.config.mode = 'live'; // config came from the snapshot
    console.info('Live data is back');
  }
  state.fallback = on;
}

async function fetchJSON(base, name, timeout = 20_000) {
  const res = await fetch(`${base}${name}${name.includes('?') ? '&' : '?'}_=${Date.now()}`, { cache: 'no-store', signal: AbortSignal.timeout(timeout) });
  if (!res.ok) throw new Error(`${name}: ${res.status}`);
  return res.json();
}

// ------------------------------------------------------------------ helpers
const set = (id, text) => { const el = $(id); if (el) el.textContent = text; };
const fin = (v) => v !== undefined && v !== null && isFinite(v);
const dayKey = (t) => new Date(t).toLocaleDateString('en-CA', { timeZone: state.tz });
const timeStr = (d, opts = {}) => d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', timeZone: state.tz, ...opts });

/** "2:15 PM" today, "Yesterday 2:15 PM", else "Dec 3". */
function whenStr(t) {
  const today = startOfDay(Date.now(), state.tz);
  if (t >= today) return timeStr(new Date(t));
  if (t >= startOfDay(today - 1, state.tz)) return `Yesterday ${timeStr(new Date(t))}`;
  return new Date(t).toLocaleDateString([], { month: 'short', day: 'numeric', timeZone: state.tz });
}

function ago(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s}s ago`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  return `${h} hr ago`;
}

function valueAt(history, msAgo, key) {
  if (!history.length) return undefined;
  const target = Date.now() - msAgo;
  let best = null;
  for (const r of history) if (fin(r[key]) && (!best || Math.abs(r.dateutc - target) < Math.abs(best.dateutc - target))) best = r;
  return best && Math.abs(best.dateutc - target) < 30 * 60e3 ? best[key] : undefined;
}

// ------------------------------------------------------------------ theme
function applyTheme() {
  const d = state.current;
  const lat = state.config.latitude, lon = state.config.longitude;
  const day = isDaytime(new Date(), lat, lon);
  // Temperature -> hue. Cold to mild stays in blues/teals (230 -> 185);
  // warm days switch to golds and corals (45 -> 5). Never lands on green.
  const t = fin(d?.tempf) ? Math.min(100, Math.max(0, d.tempf)) : 55;
  const hue = Math.round(t < 68 ? 230 - (t / 68) * 45 : 45 - ((t - 68) / 32) * 40);
  const root = document.documentElement.style;
  root.setProperty('--hue', hue);
  root.setProperty('--night', day ? 0 : 1);
  const pref = qs.get('theme') || state.config.theme || 'auto';
  // Ambient displays look best dark; "light" is opt-in and only for the plain background.
  const theme = pref === 'light' && state.bg !== 'weather' ? 'light' : 'dark';
  document.documentElement.dataset.theme = theme;
  updateScene(day);
  return day;
}

// ------------------------------------------------------------------ weather scene
const FORCED = qs.get('scene'); // preview a scene: ?scene=storm | rain | snow | fog | wind | cloudy | partly | clear

function currentConditions(day) {
  const { latitude: lat, longitude: lon } = state.config;
  const sp = sunPosition(new Date(), lat, lon);
  const cond = classify(state.current || {}, { day, sunElevation: sp?.elevation, sky: state.sky });
  if (FORCED) {
    const base = FORCED.replace(/-(day|night)$/, '');
    const dayF = /-night$/.test(FORCED) ? false : /-day$/.test(FORCED) ? true : day;
    const presets = { clear: [0.05, 0], partly: [0.5, 0], cloudy: [0.95, 0], rain: [0.95, 0.6], storm: [1, 0.8], snow: [0.95, 0.6], fog: [0.9, 0.7], wind: [0.4, 0.8] };
    const [cloud, intensity] = presets[base] || presets.clear;
    const labels = { clear: dayF ? 'Sunny' : 'Clear', partly: 'Partly cloudy', cloudy: 'Overcast', rain: 'Rain', storm: 'Thunderstorm', snow: 'Snow', fog: 'Fog', wind: 'Windy' };
    Object.assign(cond, { scene: ['clear', 'partly'].includes(base) ? `${base}-${dayF ? 'day' : 'night'}` : base, cloud, intensity, day: dayF, label: labels[base] || base });
    // Put the sun somewhere sensible for the preview.
    return { cond, sp: dayF ? { elevation: 38, azimuth: 205 } : { elevation: -30, azimuth: 0 } };
    if (base === 'wind') cond.wind = 28;
  }
  return { cond, sp };
}

function updateScene(day) {
  const { cond, sp } = currentConditions(day);
  state.cond = cond;
  if (state.bg !== 'weather') return;
  if (!state.scene) state.scene = new Scene($('scene'), document.querySelector('.sky'));
  const astro = { sunElevation: sp?.elevation ?? (cond.day ? 35 : -30), sunAzimuth: sp?.azimuth ?? 180, moonPhase: moonPhase(new Date()) };
  state.scene.set(cond, astro, photoFor(cond, state.config.backgrounds || {}));
  state.scene.start();
}

function setBackground(mode) {
  state.bg = BG_MODES.includes(mode) ? mode : 'weather';
  localStorage.setItem('vortex-bg', state.bg);
  document.body.classList.remove(...BG_MODES.map((m) => `bg-${m}`));
  document.body.classList.add(`bg-${state.bg}`);
  set('btn-bg', BG_LABEL[state.bg]);
  $('btn-bg').setAttribute('aria-label', `Background: ${BG_LABEL[state.bg]}. Change background`);
  if (state.bg !== 'weather' && state.scene) {
    state.scene.stop();
    const sky = document.querySelector('.sky');
    sky.style.backgroundImage = ''; sky.classList.remove('photo'); state.scene.photo = undefined;
  }
  applyTheme();
}

// Cloud cover / weather code from Open-Meteo (free, no key): stations can't see clouds.
async function refreshSky() {
  const { latitude: lat, longitude: lon, skyData } = state.config;
  if (skyData === false || !fin(lat) || !fin(lon)) return;
  if (fin(state.current?.cloud_cover)) return; // provider already supplies it
  try {
    const res = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=cloud_cover,weather_code,is_day&forecast_days=1`);
    if (!res.ok) throw new Error(res.status);
    const j = await res.json();
    state.sky = { cloud_cover: j.current?.cloud_cover, weather_code: j.current?.weather_code };
    $('sky-credit').hidden = false;
    applyTheme();
  } catch (e) {
    console.info('Sky data unavailable:', e.message);
  }
}

// ------------------------------------------------------------------ compass
function buildCompass() {
  const g = $('ticks');
  const ns = 'http://www.w3.org/2000/svg';
  for (let a = 0; a < 360; a += 10) {
    const major = a % 30 === 0;
    const r1 = major ? 80 : 84, r2 = 90;
    const rad = (a - 90) * Math.PI / 180;
    const l = document.createElementNS(ns, 'line');
    l.setAttribute('x1', 100 + r1 * Math.cos(rad)); l.setAttribute('y1', 100 + r1 * Math.sin(rad));
    l.setAttribute('x2', 100 + r2 * Math.cos(rad)); l.setAttribute('y2', 100 + r2 * Math.sin(rad));
    l.setAttribute('class', `tick${major ? ' major' : ''}`);
    g.appendChild(l);
  }
}

// Rotate along the shortest path so 350° -> 10° doesn't spin backwards.
function turn(prev, next) {
  if (prev === null) return next;
  const delta = ((((next - prev) % 360) + 540) % 360) - 180;
  return prev + delta;
}

// ------------------------------------------------------------------ render
// One-line local forecast from the station's pressure trend, wind and humidity.
function renderForecast(d, p3) {
  const hour = state.history.filter((r) => r.dateutc >= Date.now() - 3600e3);
  const fc = stationForecast({
    pressure: d.baromrelin,
    change3h: fin(p3) && fin(d.baromrelin) ? d.baromrelin - p3 : undefined,
    windDir: meanDirection([...hour, d]) ?? (fin(d.winddir_avg10m) ? d.winddir_avg10m : d.winddir),
    wind: d.windspeedmph, gust: d.windgustmph,
    tempf: d.tempf, dewPoint: d.dewPoint, humidity: d.humidity,
    rainRate: d.hourlyrainin, latitude: state.config.latitude,
  });
  $('station-forecast').hidden = !fc;
  if (fc) { set('forecast-text', fc.text); $('station-forecast').dataset.outlook = fc.outlook; }
}

function renderCurrent() {
  const d = state.current;
  const f = state.fmt;
  if (!d) return;
  const day = applyTheme();

  // Hero
  set('temp', f.fTemp(d.tempf));
  set('temp-unit', f.u.temp);
  set('feels', f.fTempU(d.feelsLike));
  set('dew', f.fTempU(d.dewPoint));
  set('hum-mini', fin(d.humidity) ? `${d.humidity}%` : '--');
  const cond = state.cond || {};
  set('condition', [cond.label, feelWord(d.tempf)].filter(Boolean).join(' · ') || '—');
  const t1h = valueAt(state.history, 3600e3, 'tempf');
  if (fin(t1h) && fin(d.tempf)) {
    const diff = f.temp(d.tempf) - f.temp(t1h);
    set('temp-trend', `${diff > 0 ? '+' : ''}${diff.toFixed(1)}°`);
  } else set('temp-trend', '--');

  const today = dayKey(Date.now());
  const temps = state.history.filter((r) => dayKey(r.dateutc) === today && fin(r.tempf)).map((r) => r.tempf);
  if (fin(d.tempf)) temps.push(d.tempf);
  set('hi', temps.length ? f.fTempU(Math.max(...temps)) : '--');
  set('lo', temps.length ? f.fTempU(Math.min(...temps)) : '--');

  // Wind
  set('wind-speed', f.fSpeed(d.windspeedmph));
  set('wind-unit', f.u.speed);
  set('wind-dir', fin(d.winddir) ? `${compassDir(d.winddir)} · ${Math.round(d.winddir)}°` : '--');
  set('wind-gust', fin(d.windgustmph) ? `${f.fSpeed(d.windgustmph)} ${f.u.speed}` : '--');
  set('wind-max', fin(d.maxdailygust) ? `${f.fSpeed(d.maxdailygust)} ${f.u.speed}` : '--');
  const b = beaufort(d.windspeedmph);
  set('wind-bft', `${b.n} · ${b.name}`);
  $('wind-arrow').style.display = fin(d.winddir) ? '' : 'none';
  if (fin(d.winddir)) {
    state.windAngle = turn(state.windAngle, d.winddir);
    $('wind-arrow').style.transform = `rotate(${state.windAngle + 180}deg)`; // arrow points where wind blows to
  }
  const avg = d.winddir_avg10m;
  $('wind-avg').style.display = fin(avg) ? '' : 'none';
  if (fin(avg)) { state.avgAngle = turn(state.avgAngle, avg); $('wind-avg').style.transform = `rotate(${state.avgAngle}deg)`; }

  // Humidity
  set('humidity', fin(d.humidity) ? Math.round(d.humidity) : '--');
  $('hum-arc').style.strokeDashoffset = 264 * (1 - (d.humidity || 0) / 100);
  set('comfort', `${comfort(d.tempf, d.dewPoint)} · dew ${f.fTempU(d.dewPoint)}`);

  // Pressure
  $('tile-pressure').hidden = !fin(d.baromrelin);
  $('tile-humidity').hidden = !fin(d.humidity);
  set('pressure', f.fPressure(d.baromrelin));
  set('pressure-unit', f.u.pressure);
  const p3 = valueAt(state.history, 3 * 3600e3, 'baromrelin');
  if (fin(p3) && fin(d.baromrelin)) {
    const dp = d.baromrelin - p3; // inHg over 3h
    const hpa = dp * 33.8639;
    const word = Math.abs(hpa) < 0.5 ? 'Steady' : hpa > 0 ? (hpa > 3 ? 'Rising fast' : 'Rising') : (hpa < -3 ? 'Falling fast' : 'Falling');
    set('pressure-trend-icon', Math.abs(hpa) < 0.5 ? '→' : hpa > 0 ? '↗' : '↘');
    const amt = f.system === 'metric' ? Math.abs(hpa).toFixed(1) : Math.abs(dp).toFixed(2);
    set('pressure-trend', `${word} · ${dp >= 0 ? '+' : '−'}${amt} in 3h`);
  } else { set('pressure-trend', 'Trend pending'); set('pressure-trend-icon', '·'); }
  renderForecast(d, p3);

  // Rain
  document.querySelectorAll('.rain-unit').forEach((e) => { e.textContent = f.u.rain; });
  set('rain-today', f.fRain(d.dailyrainin));
  set('rain-rate', `${f.fRain(d.hourlyrainin)} ${f.u.rain}`);
  set('rain-event', f.fRain(d.eventrainin));
  set('rain-week', f.fRain(d.weeklyrainin));
  set('rain-month', f.fRain(d.monthlyrainin));
  set('rain-year', f.fRain(d.yearlyrainin));
  $('rain-fill').style.height = `${Math.min(100, ((d.dailyrainin || 0) / 2) * 100)}%`;
  $('tile-rain').hidden = !fin(d.dailyrainin) && !fin(d.hourlyrainin);
  if (fin(d.dailyrainin)) {
    const hour = recentRain(state.historyAll, d, 3600e3), day = recentRain(state.historyAll, d, 86400e3);
    set('rain-hour', `${f.fRain(hour.total)} ${f.u.rain}`);
    set('rain-24h', `${f.fRain(day.total)} ${f.u.rain}`);
    // Ambient reports when it last rained; otherwise the history shows it.
    const last = d.lastRain ? Date.parse(d.lastRain) : recentRain(state.historyAll, d, 48 * 3600e3).lastWet;
    set('rain-last', fin(last) ? whenStr(last) : d.dailyrainin > 0 ? 'earlier today' : 'none in 2 days');
  }

  // Sun & UV
  const uv = uvInfo(d.uv);
  set('uv', fin(d.uv) ? d.uv : '--');
  const uvl = $('uv-label'); uvl.textContent = uv.label; uvl.style.background = uv.color; uvl.style.color = '#0b1220';
  $('uv-marker').style.left = `${Math.min(100, ((d.uv || 0) / 11) * 100)}%`;
  set('solar', fin(d.solarradiation) ? Math.round(d.solarradiation) : '--');
  $('tile-sun').hidden = !fin(d.uv) && !fin(d.solarradiation) && !fin(state.config.latitude);

  // Indoor
  $('tile-indoor').hidden = !fin(d.tempinf);
  set('in-temp', f.fTempU(d.tempinf));
  set('in-hum', fin(d.humidityin) ? d.humidityin : '--');
  set('in-feels', f.fTempU(d.feelsLikein));

  // Air quality
  const aqi = fin(d.aqi_pm25) ? d.aqi_pm25 : pm25ToAqi(d.pm25);
  $('tile-air').hidden = !fin(aqi);
  if (fin(aqi)) {
    const ai = aqiInfo(aqi);
    set('aqi', aqi);
    const al = $('aqi-label'); al.textContent = ai.label; al.style.background = ai.color; al.style.color = '#0b1220';
    set('pm25', fin(d.pm25) ? d.pm25 : '--');
  }

  // Lightning
  $('tile-lightning').hidden = !fin(d.lightning_day);
  set('strikes', fin(d.lightning_day) ? d.lightning_day : '--');
  set('strike-dist', d.lightning_day > 0 ? `Last strike ${f.fDist(d.lightning_distance)} away` : 'No strikes nearby');

  document.title = `${f.fTemp(d.tempf)}${f.u.temp} · ${state.config.stationName || 'Tornyx'}`;
}

function renderSun() {
  const { latitude: lat, longitude: lon } = state.config;
  const s = sunTimes(new Date(), lat, lon);
  if (!s) return;
  set('sunrise', s.sunrise ? timeStr(s.sunrise) : '—');
  set('sunset', s.sunset ? timeStr(s.sunset) : '—');
  renderAlmanac();
}

// ------------------------------------------------------------------ sun & moon
const hm = (ms) => { const m = Math.round(ms / 60e3); return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`; };
const dayStr = (d) => d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric', timeZone: state.tz });

function renderAlmanac() {
  const { latitude: lat, longitude: lon } = state.config;
  const a = almanac(new Date(), lat, lon, state.tz);
  const card = $('card-almanac');
  if (!a) { card.hidden = true; return; }
  card.hidden = false;
  const t = (d) => (d ? timeStr(d) : '—');
  set('alm-dawn', t(a.dawn)); set('alm-sunrise', t(a.sunrise)); set('alm-sunset', t(a.sunset)); set('alm-dusk', t(a.dusk));
  set('alm-length', a.dayLength === null ? '—' : hm(a.dayLength));
  set('alm-daylight', a.daylight === null ? '—' : hm(a.daylight));
  if (a.polar) set('alm-change', a.polar === 'day' ? 'The sun doesn’t set today.' : 'The sun doesn’t rise today.');
  else if (a.change !== null) {
    const sec = Math.round(Math.abs(a.change) / 1000);
    const amount = sec >= 60 ? `${Math.floor(sec / 60)} min ${sec % 60} s` : `${sec} s`;
    set('alm-change', sec === 0 ? 'Same length as yesterday.' : `${amount} ${a.change > 0 ? 'longer' : 'shorter'} than yesterday · solar noon ${t(a.noon)}`);
  }
  // Sun on its arc: sunrise at the left, sunset at the right.
  const dot = $('sun-dot');
  const now = Date.now();
  if (a.sunrise && a.sunset && now > a.sunrise && now < a.sunset) {
    const u = (now - a.sunrise) / (a.sunset - a.sunrise), v = 1 - u;
    const bx = v ** 3 * 20 + 3 * v * v * u * 60 + 3 * v * u * u * 180 + u ** 3 * 220;
    const by = v ** 3 * 92 + 3 * v * v * u * 4 + 3 * v * u * u * 4 + u ** 3 * 92;
    dot.setAttribute('cx', bx.toFixed(1)); dot.setAttribute('cy', by.toFixed(1)); dot.classList.remove('below');
  } else {
    dot.setAttribute('cx', a.sunrise && now < a.sunrise ? 20 : 220); dot.setAttribute('cy', 100); dot.classList.add('below');
  }
  const m = a.moon;
  $('moon-img').innerHTML = moonSvg(m.phase, lat);
  set('moon-name', m.name);
  set('moon-lit', `${Math.round(m.fraction * 100)}% illuminated`);
  set('alm-moonrise', m.rise ? t(m.rise) : 'None today');
  set('alm-moonset', m.set ? t(m.set) : 'None today');
  set('alm-full', m.nextFull ? dayStr(m.nextFull) : '—');
  set('alm-new', m.nextNew ? dayStr(m.nextNew) : '—');
}

// ------------------------------------------------------------------ today / yesterday
const DAY_VIEWS = ['today', 'yesterday'];
const REC_VIEWS = ['month', 'year', 'records', 'trends', 'noaa'];
function viewFromHash() {
  const [h, arg] = location.hash.replace('#', '').split('/');
  return { view: [...DAY_VIEWS, ...REC_VIEWS].includes(h) ? h : 'now', arg };
}

function showView({ view: v, arg }) {
  state.view = v;
  state.viewArg = arg;
  $('view-now').hidden = v !== 'now';
  $('view-day').hidden = !DAY_VIEWS.includes(v);
  $('view-rec').hidden = !REC_VIEWS.includes(v);
  const tab = v === 'noaa' ? (/^\d{4}$/.test(arg || '') ? 'year' : 'month') : v; // a NOAA report belongs to its month or year
  document.querySelectorAll('#views .tab').forEach((a) => { a.classList.toggle('active', a.dataset.view === tab); if (a.dataset.view === tab) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  document.querySelector('#views .tab.active')?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  if (v === 'now') {
    state.radar?.map?.invalidateSize(); // the map was sized while hidden
    renderHistory();
  } else if (DAY_VIEWS.includes(v)) renderDay();
  else state.records.show(v, arg);
}

function renderDay() {
  if (!DAY_VIEWS.includes(state.view)) return;
  const f = state.fmt, now = Date.now();
  const today0 = startOfDay(now, state.tz);
  const isToday = state.view === 'today';
  const start = isToday ? today0 : startOfDay(today0 - 1, state.tz);
  const end = isToday ? now + 1 : today0;
  const hist = [...state.historyAll];
  if (isToday && state.current?.dateutc && !hist.some((r) => r.dateutc === state.current.dateutc)) hist.push(state.current);
  const s = summarize(hist, start, end);

  set('day-label', isToday ? 'Today' : 'Yesterday');
  set('day-title', new Date(start + 12 * 3600e3).toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', timeZone: state.tz }));
  let note = isToday ? `Midnight to ${timeStr(new Date(now))}` : 'Midnight to midnight';
  if (!s) note = 'No readings for this day yet.';
  else if (!s.complete) note += ` · readings from ${timeStr(new Date(s.from))} only (Tornyx keeps the last 48 hours of readings)`;
  set('day-note', note);

  const box = $('day-cards');
  if (!s) { box.replaceChildren(); return; }
  const at = (x) => (x ? timeStr(new Date(x.at)) : '');
  const T = (v) => `${f.fTemp(v, 1)}${f.u.temp}`;
  const row = (cls, k, value, time) => `<div class="row ${cls}"><span class="k${k.length > 1 ? ' word' : ''}">${k}</span><b>${value}</b><span class="t">${time}</span></div>`;
  const cards = [];
  const hiLo = (label, key, fmt, extra = '') => {
    const e = s[key];
    if (!e) return;
    cards.push({ label, key, html: row('hi', '▲', fmt(e.hi.value), at(e.hi)) + row('lo', '▼', fmt(e.lo.value), at(e.lo)), foot: `<span>Average ${fmt(e.avg)}</span>${extra}` });
  };
  hiLo('Temperature', 'tempf', T, s.tempf ? `<span>Range ${f.fTemp(s.tempf.hi.value - s.tempf.lo.value + (f.system === 'metric' ? 32 : 0), 1)}°</span>` : '');
  hiLo('Feels like', 'feelsLike', T);
  hiLo('Dew point', 'dewPoint', T);
  hiLo('Humidity', 'humidity', (v) => `${Math.round(v)}%`);
  if (s.baromrelin) {
    const P = (v) => `${f.fPressure(v)} ${f.u.pressure}`;
    const ch = s.baromrelin.last - s.baromrelin.first;
    hiLo('Pressure', 'baromrelin', P, `<span>Change ${ch >= 0 ? '+' : '−'}${f.fPressure(Math.abs(ch))}</span>`);
  }
  if (s.windgustmph || s.windspeedmph) {
    const W = (v) => `${f.fSpeed(v)} ${f.u.speed}`;
    const g = s.windgustmph?.hi, w = s.windspeedmph?.hi;
    cards.push({
      label: 'Wind', key: 'windspeedmph',
      html: (g ? row('', 'Gust', W(g.value), at(g)) : '') + (w ? row('', 'Wind', W(w.value), at(w)) : ''),
      foot: `${s.windspeedmph ? `<span>Average ${W(s.windspeedmph.avg)}</span>` : ''}${s.dominantDir !== null ? `<span>Mostly from ${compassDir(s.dominantDir)}</span>` : ''}`,
    });
  }
  if (s.rain) {
    const R = (v) => `${f.fRain(v)} ${f.u.rain}`;
    cards.push({
      label: 'Rain', key: 'dailyrainin',
      html: row('', 'Total', R(s.rain.total), '') + (s.rain.maxRate && s.rain.maxRate.value > 0 ? row('', 'Rate', `${R(s.rain.maxRate.value)}/hr`, at(s.rain.maxRate)) : ''),
      foot: s.rain.lastWet ? `<span>Last rain ${timeStr(new Date(s.rain.lastWet))}</span>` : s.rain.total > 0 ? '' : '<span>No rain</span>',
    });
  }
  if (s.solarradiation || s.uv) {
    cards.push({
      label: 'Sun', key: 'solarradiation',
      html: (s.solarradiation ? row('', 'Solar', `${Math.round(s.solarradiation.hi.value)} W/m²`, at(s.solarradiation.hi)) : '') + (s.uv ? row('', 'UV', String(Math.round(s.uv.hi.value)), at(s.uv.hi)) : ''),
      foot: '<span>Highest of the day</span>',
    });
  }
  hiLo('Indoor', 'tempinf', T);

  box.replaceChildren(...cards.map((c) => {
    const el = document.createElement('section');
    el.className = 'card dstat';
    el.innerHTML = `<div class="label"></div><div class="rows">${c.html}</div><div class="dfoot">${c.foot}</div><canvas height="44"></canvas>`;
    el.querySelector('.label').textContent = c.label;
    el.dataset.key = c.key;
    return el;
  }));
  // Each card's line for the whole day, in 15-minute steps.
  const slots = 96, step = (today0 - startOfDay(today0 - 1, state.tz)) / slots || 900e3;
  for (const el of box.querySelectorAll('.dstat')) {
    const key = el.dataset.key;
    const vals = new Array(slots).fill(NaN);
    for (const r of hist) {
      if (r.dateutc < start || r.dateutc >= start + slots * step || !fin(r[key])) continue;
      vals[Math.min(slots - 1, Math.floor((r.dateutc - start) / step))] = r[key];
    }
    sparkline(el.querySelector('canvas'), vals, { fill: false });
  }
}

function renderStatus() {
  const dot = $('live-dot');
  const mode = state.config.mode || 'live';
  if (!state.current) {
    dot.className = 'dot error';
    if (state.error) set('updated', state.error);
    return;
  }
  const age = Date.now() - state.current.dateutc;
  const status = $('updated');
  if (state.fallback) {
    // Live source down: say so, and show how old the snapshot is.
    dot.className = 'dot stale';
    set('updated', `Live data offline · report ${ago(age)}`);
    status.title = 'The live data server can’t be reached, so this is the latest saved report. Tornyx keeps retrying and switches back to live data by itself.';
    return;
  }
  status.title = '';
  // NWS stations report about once an hour.
  const staleAfter = mode === 'observation' ? 2 * 3600e3 : mode === 'snapshot' ? 45 * 60e3 : 10 * 60e3;
  dot.className = `dot ${age > staleAfter ? 'stale' : 'live'}`;
  const label = mode === 'demo' ? 'Demo data' : mode === 'snapshot' ? 'Station report' : mode === 'observation' ? 'NWS' : 'Live';
  set('updated', `${label} · ${ago(age)}`);
}

function renderHistory() {
  const h = state.history;
  const f = state.fmt;
  sparkline($('spark-temp'), h.map((r) => f.temp(r.tempf)));
  sparkline($('spark-pressure'), h.map((r) => f.pressure(r.baromrelin)), { fill: false });
  const range = (vals, fmt) => { const v = vals.filter(Number.isFinite); return v.length ? `low ${fmt(Math.min(...v))}, high ${fmt(Math.max(...v))}` : 'no data'; };
  $('spark-temp').setAttribute('aria-label', `Temperature over the last day: ${range(h.map((r) => f.temp(r.tempf)), (v) => `${v.toFixed(1)}${f.u.temp}`)}`);
  $('spark-pressure').setAttribute('aria-label', `Pressure over the last day: ${range(h.map((r) => f.pressure(r.baromrelin)), (v) => `${v.toFixed(f.system === 'metric' ? 1 : 2)} ${f.u.pressure}`)}`);
  renderChart();
}

const COLORS = { temp: '#fb923c', dew: '#38bdf8', feels: '#f472b6', wind: '#5eead4', gust: '#a78bfa', pressure: '#c4b5fd', rate: '#60a5fa', daily: '#67e8f9', solar: '#facc15', uv: '#f97316' };

function renderChart() {
  const h = state.history;
  const f = state.fmt;
  const times = h.map((r) => r.dateutc);
  const col = (k, conv = (v) => v) => h.map((r) => (fin(r[k]) ? conv(r[k]) : NaN));
  const tf = (v) => `${v.toFixed(0)}°`;
  const defs = {
    temp: [
      { label: 'Temperature', color: COLORS.temp, values: col('tempf', f.temp), fill: true, fmt: tf, tipFmt: (v) => `${v.toFixed(1)}${f.u.temp}` },
      { label: 'Dew point', color: COLORS.dew, values: col('dewPoint', f.temp), fmt: tf, tipFmt: (v) => `${v.toFixed(1)}${f.u.temp}` },
    ],
    wind: [
      { label: 'Wind', color: COLORS.wind, values: col('windspeedmph', f.speed), fill: true, zero: true, fmt: (v) => v.toFixed(0), tipFmt: (v) => `${v.toFixed(1)} ${f.u.speed}` },
      { label: 'Gust', color: COLORS.gust, values: col('windgustmph', f.speed), dash: [4, 4], zero: true, fmt: (v) => v.toFixed(0), tipFmt: (v) => `${v.toFixed(1)} ${f.u.speed}` },
    ],
    pressure: [
      { label: 'Pressure', color: COLORS.pressure, values: col('baromrelin', f.pressure), fill: true, fmt: (v) => v.toFixed(f.system === 'metric' ? 0 : 2), tipFmt: (v) => `${v.toFixed(f.system === 'metric' ? 1 : 2)} ${f.u.pressure}` },
    ],
    rain: [
      { label: 'Rate', color: COLORS.rate, values: col('hourlyrainin', f.rain), type: 'bar', zero: true, fmt: (v) => v.toFixed(2), tipFmt: (v) => `${v.toFixed(2)} ${f.u.rain}/hr` },
      { label: 'Daily total', color: COLORS.daily, values: col('dailyrainin', f.rain), axis: 'right', zero: true, fmt: (v) => v.toFixed(2), tipFmt: (v) => `${v.toFixed(2)} ${f.u.rain}` },
    ],
    solar: [
      { label: 'Solar', color: COLORS.solar, values: col('solarradiation'), fill: true, zero: true, fmt: (v) => v.toFixed(0), tipFmt: (v) => `${v.toFixed(0)} W/m²` },
      { label: 'UV index', color: COLORS.uv, values: col('uv'), axis: 'right', zero: true, fmt: (v) => v.toFixed(0), tipFmt: (v) => v.toFixed(0) },
    ],
  };
  const series = defs[state.chart];
  state.timeChart.set({ times, series });
  // A text version of the chart for screen readers (WCAG 1.1.1).
  $('chart').setAttribute('aria-label', `Last 24 hours, ${series.map((sr) => {
    const v = sr.values.filter(Number.isFinite);
    if (!v.length) return `${sr.label}: no data`;
    const t = sr.tipFmt || sr.fmt;
    return `${sr.label}: low ${t(Math.min(...v))}, high ${t(Math.max(...v))}, latest ${t(v[v.length - 1])}`;
  }).join('; ')}`);
  $('chart-legend').innerHTML = series.map((s) => `<span><i style="background:${s.color}"></i>${s.label}</span>`).join('');
}

// ------------------------------------------------------------------ loops
async function refreshCurrent() {
  try {
    const j = await getJSON('current.json');
    if (j.data) { state.current = j.data; state.updated = j.updated; }
    state.error = j.error || null; // e.g. wrong API keys, shown while there's no data
    renderCurrent();
    if (state.view === 'today') renderDay();
  } catch (e) {
    console.warn(e.message);
  }
  renderStatus();
}

async function refreshHistory() {
  try {
    // 48 hours: enough for yesterday's summary; the charts show the last 24.
    const j = await getJSON('history.json?hours=48');
    state.historyAll = (j.data || []).filter((r) => fin(r.dateutc)).sort((a, b) => a.dateutc - b.dateutc);
    const cutoff = Date.now() - 24 * 3600e3;
    state.history = state.historyAll.filter((r) => r.dateutc >= cutoff);
    renderHistory();
    renderCurrent();
    renderDay();
  } catch (e) {
    console.warn(e.message);
  }
  // Daily records: today's line keeps growing.
  try {
    if (state.records && REC_VIEWS.includes(state.view)) { await state.records.refresh(); state.records.show(state.view, state.viewArg); }
  } catch (e) {
    console.warn(e.message);
  }
}

function tickClock() {
  const now = new Date();
  set('clock-time', timeStr(now));
  set('clock-date', now.toLocaleDateString([], { weekday: 'long', month: 'short', day: 'numeric', timeZone: state.tz }));
  renderStatus();
}

function setUnits(system) {
  state.fmt = makeFormatter(system);
  localStorage.setItem('vortex-units', system);
  set('btn-units', system === 'metric' ? '°C' : '°F');
  $('btn-units').setAttribute('aria-label', `Units: ${system === 'metric' ? 'metric, °C' : 'US, °F'}. Switch units`);
  renderCurrent();
  renderHistory();
  renderDay();
  if (REC_VIEWS.includes(state.view)) state.records.show(state.view, state.viewArg);
  const { latitude: lat, longitude: lon, nwsForecast } = state.config;
  if (nwsForecast && fin(lat)) loadForecast(lat, lon, $('card-forecast'), $('forecast'), state.fmt);
}

// App builds with more than one data source (Android: My station / Here)
// get a button that switches between them.
async function addViewSwitch() {
  const m = await loadLocal();
  const v = m.views?.();
  if (!v || v.options.length < 2) return;
  const i = Math.max(0, v.options.findIndex((o) => o.id === v.current));
  const cur = v.options[i], next = v.options[(i + 1) % v.options.length];
  const btn = document.createElement('button');
  btn.id = 'btn-view';
  btn.className = 'pill';
  const label = document.createElement('span');
  label.className = 'view-label';
  label.textContent = ` ${cur.label}`;
  btn.append(cur.icon, label);
  btn.setAttribute('aria-label', `Showing ${cur.label}. Switch to ${next.label}`);
  btn.title = `Showing ${cur.label}. Tap for ${next.label}.`;
  btn.addEventListener('click', () => m.setView(next.id));
  $('btn-bg').before(btn);
}

// ------------------------------------------------------------------ boot
async function boot() {
  if (qs.has('kiosk')) {
    document.body.classList.add('kiosk');
    let t; const wake = () => { document.body.classList.remove('idle'); clearTimeout(t); t = setTimeout(() => document.body.classList.add('idle'), 3000); };
    addEventListener('mousemove', wake); wake();
  }
  buildCompass();

  try {
    state.config = await getJSON('config.json');
  } catch (e) {
    set('updated', env.local ? `Cannot load data: ${e.message}` : `Cannot reach data source (${apiBase})`);
    $('live-dot').className = 'dot error';
    state.config = {};
  }
  const c = state.config;
  state.tz = c.timezone || undefined;
  try { if (state.tz) new Intl.DateTimeFormat([], { timeZone: state.tz }); } catch { state.tz = undefined; }
  set('station-name', c.stationName || 'Tornyx');
  set('station-tagline', c.tagline || '');
  if (Array.isArray(c.links) && c.links.length) {
    const fl = $('foot-links');
    for (const l of c.links) { const a = document.createElement('a'); a.href = l.url; a.textContent = l.label; a.rel = 'noopener'; fl.append(a, ' '); }
  }

  state.timeChart = new TimeChart($('chart'), $('chart-tip'), { timeZone: state.tz });
  document.querySelectorAll('.tab[data-chart]').forEach((b) => b.addEventListener('click', () => {
    document.querySelectorAll('.tab[data-chart]').forEach((x) => { x.classList.toggle('active', x === b); x.setAttribute('aria-pressed', String(x === b)); });
    state.chart = b.dataset.chart;
    renderChart();
  }));

  setBackground(qs.get('bg') || localStorage.getItem('vortex-bg') || c.background || 'weather');
  $('btn-bg').addEventListener('click', () => setBackground(BG_MODES[(BG_MODES.indexOf(state.bg) + 1) % BG_MODES.length]));

  const units = qs.get('units') || localStorage.getItem('vortex-units') || c.units || 'imperial';
  state.fmt = makeFormatter(units);
  set('btn-units', units === 'metric' ? '°C' : '°F');
  $('btn-units').setAttribute('aria-label', `Units: ${units === 'metric' ? 'metric, °C' : 'US, °F'}. Switch units`);
  $('btn-units').addEventListener('click', () => setUnits(state.fmt.system === 'metric' ? 'imperial' : 'metric'));
  if (env.settingsUrl) {
    // App builds: a settings button in place of full screen (the app is already full screen).
    const btn = $('btn-full');
    btn.title = 'Settings'; btn.setAttribute('aria-label', 'Settings');
    btn.innerHTML = '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>';
    btn.addEventListener('click', () => { location.href = env.settingsUrl; });
  } else $('btn-full').addEventListener('click', () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.()));

  // Server settings (home network only: the server includes settingsUrl just for those requests).
  // Only when the dashboard is served by that server, so the link points at it.
  if (c.settingsUrl === '/admin/' && !env.local && !env.settingsUrl && apiBase === 'api/' && !state.fallback) {
    const a = document.createElement('a');
    a.id = 'btn-settings'; a.className = 'icon-btn'; a.href = c.settingsUrl;
    a.title = 'Server settings (home network only)'; a.setAttribute('aria-label', 'Server settings');
    a.innerHTML = '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>';
    $('btn-full').before(a);
  }

  if (env.local) addViewSwitch();

  tickClock();
  setInterval(tickClock, 1000);
  renderSun();
  setInterval(renderSun, 60e3);
  const camera = setupCamera(c.camera, { card: $('card-camera'), frame: $('camera-frame'), titleEl: $('camera-title'), autoplay: qs.has('kiosk') });
  const localResolve = env.local && c.webcam?.src ? (await loadLocal()).assetUrl : null;
  // The webcam picture: from the internet directly, or relayed by the server (api/webcam.jpg).
  const webcam = setupWebcam(c.webcam, {
    card: $('card-webcam'), frame: $('webcam-frame'), titleEl: $('webcam-title'), noteEl: $('webcam-note'),
    // In the Android app the data module knows where its server is (none in "my station" mode).
    resolve: (src) => (env.local ? localResolve?.(src) || null : new URL(apiBase + src, location.href).href),
    visible: () => state.view === 'now',
  });
  // Cards sit in pairs: the almanac takes the full width unless one camera card sits beside it.
  $('card-almanac').classList.toggle('solo', Boolean(camera) === Boolean(webcam));
  state.records = createRecordsView({ getJSON, state, $ });
  addEventListener('hashchange', () => showView(viewFromHash()));
  if (viewFromHash().view !== 'now') showView(viewFromHash());

  await refreshHistory();
  await refreshCurrent();
  const live = (c.mode || 'live') === 'live' || Boolean(fallbackBase) || Boolean(env.local); // keep retrying the live source
  setInterval(refreshCurrent, live ? 30e3 : 120e3);
  setInterval(refreshHistory, 5 * 60e3);
  refreshSky();
  setInterval(refreshSky, 15 * 60e3);
  setInterval(() => applyTheme(), 60e3); // sun and moon keep moving

  // Radar
  const radarCfg = c.radar || { enabled: true };
  if (radarCfg.enabled === false) {
    $('card-radar').hidden = true;
  } else {
    state.radar = new Radar({
      el: $('radar-map'), timeEl: $('radar-time'), barEl: $('radar-bar'), playBtn: $('radar-play'), playIcon: $('radar-play-icon'),
      expandBtn: $('radar-expand'), card: $('card-radar'), creditEl: $('radar-credit'), timeZone: state.tz,
    });
    state.radar.init({ lat: c.latitude, lon: c.longitude, zoom: radarCfg.zoom || 7, provider: radarCfg.provider, theme: document.documentElement.dataset.theme });
  }

  // NWS (US only)
  if (fin(c.latitude) && fin(c.longitude)) {
    if (c.nwsAlerts !== false) { loadAlerts(c.latitude, c.longitude, $('alerts')); setInterval(() => loadAlerts(c.latitude, c.longitude, $('alerts')), 5 * 60e3); }
    if (c.nwsForecast !== false) { loadForecast(c.latitude, c.longitude, $('card-forecast'), $('forecast'), state.fmt); setInterval(() => loadForecast(c.latitude, c.longitude, $('card-forecast'), $('forecast'), state.fmt), 30 * 60e3); }
  }
}

boot();
