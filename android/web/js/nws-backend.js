// Vortex for Android, "where I am" mode: weather for the phone's location (or
// a place chosen in Settings) from the US National Weather Service: the
// latest observation from the nearest NWS station, its last day of
// observations for the charts, and (in the dashboard) NWS forecast, alerts
// and radar for that spot. Free, no key, US only.

import { loadConfig, publicConfig } from '../server/lib/config.js';
import { normalizeRecord, slimForHistory } from '../server/lib/normalize.js';
import { getLocation } from './native.js';

const API = 'https://api.weather.gov';
const LAST_SPOT = 'vortex.here.last';
const fix = (n) => Number(n).toFixed(4);

async function nws(url) {
  const res = await fetch(url.startsWith('http') ? url : API + url, { headers: { accept: 'application/geo+json' }, signal: AbortSignal.timeout(20_000) });
  if (res.status === 404 && url.startsWith('/points/')) throw new Error('The National Weather Service only covers the US and its territories.');
  if (!res.ok) throw new Error(`National Weather Service: ${res.status}`);
  return res.json();
}

// NWS values come as { value, unitCode: "wmoUnit:degC" }.
function val(q, want) {
  if (!q || q.value === null || q.value === undefined || !isFinite(q.value)) return undefined;
  const v = Number(q.value), unit = String(q.unitCode || '').replace(/^.*:/, '');
  switch (want) {
    case 'F': return unit === 'degF' ? v : v * 9 / 5 + 32;
    case 'mph': return unit === 'm_s-1' ? v * 2.23694 : unit === 'km_h-1' ? v * 0.621371 : unit === 'kn' ? v * 1.15078 : v;
    case 'inHg': return unit === 'Pa' ? v / 3386.389 : unit === 'hPa' ? v / 33.86389 : v;
    case 'in': return unit === 'mm' ? v / 25.4 : unit === 'm' ? v * 39.3701 : v;
    default: return v;
  }
}

const r1 = (n) => (n === undefined ? undefined : Math.round(n * 10) / 10);
const r2 = (n) => (n === undefined ? undefined : Math.round(n * 100) / 100);

/** One NWS observation as a Vortex record (Ambient field names, imperial units). */
export function toRecord(p) {
  const tempf = r1(val(p.temperature, 'F'));
  const feels = val(p.heatIndex, 'F') ?? val(p.windChill, 'F');
  const raw = {
    dateutc: Date.parse(p.timestamp),
    tempf,
    dewPoint: r1(val(p.dewpoint, 'F')),
    humidity: val(p.relativeHumidity) === undefined ? undefined : Math.round(val(p.relativeHumidity)),
    windspeedmph: r1(val(p.windSpeed, 'mph')),
    windgustmph: r1(val(p.windGust, 'mph')),
    winddir: val(p.windDirection),
    baromrelin: r2(val(p.seaLevelPressure, 'inHg') ?? val(p.barometricPressure, 'inHg')),
    hourlyrainin: r2(val(p.precipitationLastHour, 'in')),
    feelsLike: r1(feels),
  };
  // Calm wind has no direction; a missing gust means no gusts.
  if (raw.windspeedmph === 0) delete raw.winddir;
  return normalizeRecord(Object.fromEntries(Object.entries(raw).filter(([, v]) => v !== undefined && v !== null && !Number.isNaN(v))));
}

function distanceMi(a, b) {
  const rad = Math.PI / 180, R = 3958.8;
  const dLat = (b.latitude - a.latitude) * rad, dLon = (b.longitude - a.longitude) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.latitude * rad) * Math.cos(b.latitude * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/**
 * opts: { place: { name, latitude, longitude } | null, gps: boolean, env, version }.
 * With gps on, the phone's location is used, else the chosen place.
 */
export function create({ place, gps, env = {}, version }) {
  const cfg = loadConfig(env);
  const state = { spot: null, point: null, station: null, current: null, updated: 0, history: [], error: null };

  async function findSpot() {
    if (gps || !place) {
      try {
        const loc = await getLocation();
        const spot = { latitude: loc.latitude, longitude: loc.longitude, name: '' };
        localStorage.setItem(LAST_SPOT, JSON.stringify(spot));
        return spot;
      } catch (e) {
        const last = JSON.parse(localStorage.getItem(LAST_SPOT) || 'null');
        if (last) return { ...last, stale: e.message };
        if (place) return place;
        throw new Error(`${e.message}. Allow location for Vortex, or choose a place in Settings.`);
      }
    }
    return place;
  }

  async function latest() {
    const j = await nws(`/stations/${state.station.id}/observations/latest?require_qc=false`);
    const rec = toRecord(j.properties || {});
    if (Number.isFinite(rec.tempf) && (!state.current || rec.dateutc >= state.current.dateutc)) {
      state.current = rec;
      state.updated = Date.now();
    }
  }

  async function history() {
    const start = new Date(Date.now() - 26 * 3600e3).toISOString();
    const j = await nws(`/stations/${state.station.id}/observations?start=${encodeURIComponent(start)}`);
    state.history = (j.features || []).map((f) => toRecord(f.properties || {}))
      .filter((r) => Number.isFinite(r.dateutc) && Number.isFinite(r.tempf))
      .sort((a, b) => a.dateutc - b.dateutc)
      .map(slimForHistory);
  }

  const ready = (async () => {
    state.spot = await findSpot();
    const { latitude: lat, longitude: lon } = state.spot;
    const pt = (await nws(`/points/${fix(lat)},${fix(lon)}`)).properties || {};
    const rel = pt.relativeLocation?.properties || {};
    state.point = { city: rel.city, state: rel.state, timeZone: pt.timeZone };
    const st = await nws(pt.observationStations);
    // Nearest stations first; skip any that aren't reporting temperature.
    for (const f of (st.features || []).slice(0, 4)) {
      const [slon, slat] = f.geometry?.coordinates || [];
      state.station = { id: f.properties.stationIdentifier, name: f.properties.name, latitude: slat, longitude: slon };
      try { await latest(); } catch { /* try the next one */ }
      if (state.current && Date.now() - state.current.dateutc < 3 * 3600e3) break;
    }
    if (!state.current) throw new Error('No nearby National Weather Service station is reporting right now.');
    history().catch((e) => console.info('NWS history unavailable:', e.message));
    setInterval(() => latest().catch((e) => { state.error = e.message; }), 5 * 60e3);
    setInterval(() => history().catch(() => {}), 30 * 60e3);
  })().catch((e) => { state.error = e.message; });

  function config() {
    const { spot, point, station } = state;
    const town = spot?.name || [point?.city, point?.state].filter(Boolean).join(', ');
    const pub = publicConfig(cfg, {}, {});
    let tagline = '';
    if (station) {
      const mi = spot && isFinite(station.latitude) ? distanceMi(spot, station) : NaN;
      tagline = `NWS ${station.name || station.id} (${station.id})${isFinite(mi) ? ` · ${mi < 10 ? mi.toFixed(1) : Math.round(mi)} mi away` : ''}`;
    }
    if (spot?.stale) tagline = `Last known location · ${tagline}`;
    return {
      ...pub,
      stationName: town ? `📍 ${town}` : 'Where I am',
      tagline,
      latitude: spot ? Math.round(spot.latitude * 100) / 100 : undefined,
      longitude: spot ? Math.round(spot.longitude * 100) / 100 : undefined,
      timezone: env.TIMEZONE || point?.timeZone || '',
      radar: { ...pub.radar, enabled: true },
      version, mode: 'observation', source: 'National Weather Service',
    };
  }

  async function api(name) {
    await ready;
    const [file, query = ''] = name.split('?');
    if (file === 'config.json') return config();
    if (file === 'current.json') return { data: state.current, updated: state.updated, source: 'nws', error: state.current ? null : state.error };
    if (file === 'history.json') {
      const hours = Math.max(1, Number(new URLSearchParams(query).get('hours')) || 24);
      const cutoff = Date.now() - hours * 3600e3;
      return { data: state.history.filter((r) => r.dateutc >= cutoff) };
    }
    throw new Error(`${name}: 404`);
  }

  return { api };
}
