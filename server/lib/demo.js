// Plausible fake station data, for previewing the dashboard without a station.
// Pure (no Node APIs), so the Android app can use it in the browser too.
import { normalizeRecord } from './normalize.js';

function reading(t) {
  const h = new Date(t).getUTCHours() + new Date(t).getUTCMinutes() / 60;
  const day = Math.cos(((h - 20) / 24) * 2 * Math.PI); // warmest ~3pm US Eastern
  const wobble = Math.sin(t / 1.7e6) * 0.8 + Math.sin(t / 5.3e5) * 0.3;
  const tempf = 48 + day * 9 + wobble;
  const humidity = Math.min(98, Math.max(25, 62 - day * 18 + wobble * 3));
  const windspeedmph = Math.max(0, 6 + Math.sin(t / 2.1e6) * 4 + Math.sin(t / 3.1e5) * 2);
  const solar = Math.max(0, Math.cos(((h - 17) / 12) * Math.PI) * 650); // local noon ~17 UTC
  return {
    dateutc: t,
    tempf: +tempf.toFixed(1),
    humidity: Math.round(humidity),
    windspeedmph: +windspeedmph.toFixed(1),
    windgustmph: +(windspeedmph * 1.6 + 1).toFixed(1),
    maxdailygust: 21.3,
    winddir: Math.round((250 + Math.sin(t / 4e6) * 40 + 360) % 360),
    winddir_avg10m: Math.round((250 + Math.sin(t / 4e6) * 35 + 360) % 360),
    baromrelin: +(30.02 + Math.sin(t / 2.2e7) * 0.12).toFixed(2),
    baromabsin: +(29.71 + Math.sin(t / 2.2e7) * 0.12).toFixed(2),
    hourlyrainin: 0, eventrainin: 0.12, dailyrainin: 0.04, weeklyrainin: 0.58, monthlyrainin: 1.37, yearlyrainin: 38.42,
    solarradiation: +solar.toFixed(1),
    uv: Math.round(solar / 110),
    tempinf: 69.4, humidityin: 41,
    pm25: 6, aqi_pm25: 25,
    lightning_day: 0,
    battout: 1,
  };
}

export function demoDataset(now = Date.now()) {
  const step = 5 * 60_000;
  const start = Math.floor(now / step) * step - 24 * 3600_000;
  const history = [];
  for (let t = start; t <= now; t += step) history.push(normalizeRecord(reading(t)));
  return { current: normalizeRecord(reading(now)), history };
}

export const demoConfig = {
  stationName: 'Vortex Demo Station',
  tagline: 'Demo data: connect your weather station to go live',
  latitude: 40.71, longitude: -74.0, timezone: 'America/New_York', units: 'imperial',
  radar: { enabled: true, provider: 'rainviewer', zoom: 7 }, nwsAlerts: true, nwsForecast: true, theme: 'auto', links: [],
};

/** Two years of made-up daily summaries (see web/js/daily.js), for the records views. */
export function demoDays(now = Date.now(), years = 2) {
  let seed = 7;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const days = {};
  const today = new Date(now);
  const end = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
  let wetSpell = 0;
  for (let t = end - years * 365 * 86400e3; t < end; t += 86400e3) { // up to yesterday; today comes from the live readings
    const date = new Date(t).toISOString().slice(0, 10);
    const doy = (t - Date.UTC(new Date(t).getUTCFullYear(), 0, 1)) / 86400e3;
    const season = -Math.cos(((doy - 20) / 365) * 2 * Math.PI); // -1 mid-January, +1 mid-July
    const swing = (rand() - 0.5) * 16;
    const mean = 53 + season * 24 + swing;
    const range = 12 + rand() * 12;
    const th = +(mean + range / 2).toFixed(1), tl = +(mean - range / 2).toFixed(1);
    if (wetSpell > 0) wetSpell--; else if (rand() < 0.12) wetSpell = 1 + Math.floor(rand() * 3);
    const r = wetSpell ? +(rand() ** 2 * 1.6 + 0.01).toFixed(2) : 0;
    const wind = 3 + rand() * 9;
    const start = t + 5 * 3600e3; // ~midnight US Eastern
    days[date] = {
      n: 288, c: 1, f: start, z: Math.min(now, start + 86100e3),
      th, thT: start + 15 * 3600e3, tl, tlT: start + 6.5 * 3600e3, ta: +mean.toFixed(1),
      fh: +(th + (season > 0 ? 4 : -2)).toFixed(1), fl: +(tl - (season < 0 ? 7 : 1)).toFixed(1),
      dh: +(mean - 4 + season * 6).toFixed(1), dl: +(mean - 14 + season * 4).toFixed(1), da: +(mean - 9 + season * 5).toFixed(1),
      hh: Math.round(85 + rand() * 13), hl: Math.round(30 + rand() * 30), ha: Math.round(55 + rand() * 25),
      bh: +(30.05 + rand() * 0.35 - r * 0.2).toFixed(3), bl: +(29.75 + rand() * 0.3 - r * 0.3).toFixed(3), ba: +(29.95 + rand() * 0.25).toFixed(3),
      wa: +wind.toFixed(1), wh: +(wind * 2.2).toFixed(1), whT: start + 14 * 3600e3, gh: +(wind * 3.3 + rand() * 8).toFixed(1), ghT: start + 14.5 * 3600e3,
      wd: [225, 270, 315, 180, 0, 45][Math.floor(rand() * 6)],
      r, rr: r ? +(r * (1 + rand() * 2)).toFixed(2) : 0,
      sh: Math.round((450 + season * 400) * (r ? 0.5 : 1) + rand() * 100), uh: Math.max(0, Math.round(5 + season * 4 - (r ? 2 : 0))),
      ih: 71, il: 66,
    };
  }
  return days;
}
