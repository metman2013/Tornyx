// /api/tv.json: the current weather, ready to show, for TV apps (Roku) that
// can't run the dashboard's JavaScript. Everything is already worked out and
// formatted in the station's units: conditions, the forecast line, today's
// high and low, trends, and a day of temperatures for a small chart. Uses the
// dashboard's own modules, so the TV says the same as the web page.

import { stationForecast, meanDirection } from '../../web/js/forecast.js';
import { classify, feelWord } from '../../web/js/conditions.js';
import { makeFormatter, compassDir, uvInfo } from '../../web/js/units.js';
import { isDaytime, sunPosition, moonPhase } from '../../web/js/sun.js';

const fin = (v) => v !== undefined && v !== null && isFinite(v);
const HPA = 33.8639;

/** The reading closest to msAgo before now (within 30 minutes), or undefined. */
function valueAt(history, now, msAgo, key) {
  const target = now - msAgo;
  let best = null;
  for (const r of history) if (fin(r[key]) && (!best || Math.abs(r.dateutc - target) < Math.abs(best.dateutc - target))) best = r;
  return best && Math.abs(best.dateutc - target) < 30 * 60e3 ? best[key] : undefined;
}

function dayKey(t, tz) {
  try { return new Intl.DateTimeFormat('en-CA', { timeZone: tz || undefined, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(t)); } catch { return new Date(t).toISOString().slice(0, 10); }
}

function clock(t, tz) {
  try { return new Intl.DateTimeFormat('en-US', { timeZone: tz || undefined, hour: 'numeric', minute: '2-digit' }).format(new Date(t)); } catch { return ''; }
}

/**
 * current: the station record (imperial), history: records of the last day or
 * more, config: the public site config (stationName, units, latitude, …).
 */
export function tvSummary({ current: d, history = [], config = {}, updated, now = Date.now() }) {
  const f = makeFormatter(config.units);
  const tz = config.timezone;
  const base = {
    station: config.stationName || 'Tornyx',
    units: f.system,
    unit: f.u,
    latitude: fin(config.latitude) ? config.latitude : null,
    longitude: fin(config.longitude) ? config.longitude : null,
    nwsAlerts: config.nwsAlerts !== false,
    // The radar map (same source and zoom as the dashboard's), when it's on and the station's place is known.
    radar: config.radar?.enabled !== false && fin(config.latitude) && fin(config.longitude)
      ? { provider: config.radar?.provider === 'nexrad' ? 'nexrad' : 'rainviewer', zoom: fin(config.radar?.zoom) ? Math.round(config.radar.zoom) : 7 }
      : null,
    // The picture: an internet address, or relayed by this server (relative to it).
    webcam: config.webcam ? { title: config.webcam.title || 'Webcam', refresh: config.webcam.refresh || 60, url: config.webcam.url || `api/${config.webcam.src || 'webcam.jpg'}` } : null,
    version: config.version,
  };
  if (!d) return { ...base, ok: false };

  const lat = config.latitude, lon = config.longitude;
  const date = new Date(now);
  const day = fin(lat) && fin(lon) ? isDaytime(date, lat, lon) : (date.getHours() >= 7 && date.getHours() < 19);
  const sp = fin(lat) && fin(lon) ? sunPosition(date, lat, lon) : null;
  const cond = classify(d, { day, sunElevation: sp?.elevation });

  // Today (station's time zone): high, low and when.
  const today = dayKey(now, tz);
  let hi = null, lo = null;
  for (const r of [...history, d]) {
    if (!fin(r.tempf) || dayKey(r.dateutc, tz) !== today) continue;
    if (!hi || r.tempf > hi.tempf) hi = r;
    if (!lo || r.tempf < lo.tempf) lo = r;
  }

  const t1h = valueAt(history, now, 3600e3, 'tempf');
  const p3 = valueAt(history, now, 3 * 3600e3, 'baromrelin');
  const dP = fin(p3) && fin(d.baromrelin) ? d.baromrelin - p3 : undefined;
  let pressureTrend = '';
  if (fin(dP)) {
    const hpa = dP * HPA;
    pressureTrend = Math.abs(hpa) < 0.5 ? 'Steady' : hpa > 0 ? (hpa > 3 ? 'Rising fast' : 'Rising') : (hpa < -3 ? 'Falling fast' : 'Falling');
  }
  const hour = history.filter((r) => r.dateutc >= now - 3600e3);
  const fc = stationForecast({
    pressure: d.baromrelin, change3h: dP,
    windDir: meanDirection([...hour, d]) ?? (fin(d.winddir_avg10m) ? d.winddir_avg10m : d.winddir),
    wind: d.windspeedmph, gust: d.windgustmph,
    tempf: d.tempf, dewPoint: d.dewPoint, humidity: d.humidity,
    rainRate: d.hourlyrainin, latitude: lat,
  });

  // The last 24 hours of temperature, one point per 15 minutes, for a chart.
  const chart = [];
  const step = 15 * 60e3;
  for (let t = now - 24 * 3600e3; t <= now; t += step) {
    let sum = 0, n = 0;
    for (const r of history) if (r.dateutc > t - step && r.dateutc <= t && fin(r.tempf)) { sum += r.tempf; n++; }
    chart.push(n ? Math.round(f.temp(sum / n) * 10) / 10 : null);
  }
  if (fin(d.tempf)) chart[chart.length - 1] = Math.round(f.temp(d.tempf) * 10) / 10;

  const trend = fin(t1h) && fin(d.tempf) ? f.temp(d.tempf) - f.temp(t1h) : undefined;
  const uv = fin(d.uv) ? uvInfo(d.uv) : null;
  return {
    ...base,
    ok: true,
    updated: d.dateutc || updated || null,
    ageMinutes: d.dateutc ? Math.max(0, Math.round((now - d.dateutc) / 60e3)) : null,
    day,
    scene: cond.scene,
    // For drawing the dashboard's animated sky (web/js/scene.js): how cloudy, how hard it's raining or snowing, sun and moon.
    sky: {
      cloud: Math.round((cond.cloud ?? 0) * 100) / 100,
      intensity: Math.round((cond.intensity ?? 0) * 100) / 100,
      sunElevation: sp ? Math.round(sp.elevation * 10) / 10 : (day ? 35 : -30),
      sunAzimuth: sp ? Math.round(sp.azimuth) : 180,
      moonPhase: Math.round(moonPhase(date) * 1000) / 1000,
      windMph: fin(d.windspeedmph) ? Math.round(d.windspeedmph) : 0,
      winddir: fin(d.winddir) ? Math.round(d.winddir) : null,
    },
    condition: [cond.label, feelWord(d.tempf)].filter(Boolean).join(' · '),
    temp: f.fTemp(d.tempf),
    feels: f.fTempU(d.feelsLike),
    dew: f.fTempU(d.dewPoint),
    humidity: fin(d.humidity) ? `${Math.round(d.humidity)}%` : '--',
    trend1h: fin(trend) ? `${trend > 0 ? '+' : ''}${trend.toFixed(1)}°` : '',
    high: hi ? f.fTempU(hi.tempf) : '--',
    highAt: hi ? clock(hi.dateutc, tz) : '',
    low: lo ? f.fTempU(lo.tempf) : '--',
    lowAt: lo ? clock(lo.dateutc, tz) : '',
    wind: f.fSpeed(d.windspeedmph),
    gust: f.fSpeed(d.windgustmph),
    maxGust: f.fSpeed(d.maxdailygust),
    windDir: fin(d.windspeedmph) && d.windspeedmph < 1 ? 'Calm' : compassDir(fin(d.winddir_avg10m) ? d.winddir_avg10m : d.winddir),
    windDeg: fin(d.winddir) ? Math.round(d.winddir) : null,
    rainToday: f.fRain(d.dailyrainin),
    rainRate: f.fRain(d.hourlyrainin),
    rainMonth: f.fRain(d.monthlyrainin),
    pressure: f.fPressure(d.baromrelin),
    pressureTrend,
    uv: uv ? `${Math.round(d.uv)} ${uv.label || ''}`.trim() : '--',
    solar: fin(d.solarradiation) ? `${Math.round(d.solarradiation)} W/m²` : '--',
    indoor: fin(d.tempinf) ? f.fTempU(d.tempinf) : null,
    forecast: fc ? fc.text : '',
    chart,
  };
}
