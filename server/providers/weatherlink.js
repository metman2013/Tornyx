// Davis WeatherLink v2 cloud API (Vantage Pro2/Vue via WeatherLink Live,
// WeatherLink Console, or EnviroMonitor gateways).
// Keys: https://www.weatherlink.com/account -> "Generate v2 Key" (API key + secret)
// Station ID: optional; without one the first station on the account is used
// (GET https://api.weatherlink.com/v2/stations?api-key=KEY with the X-Api-Secret header lists them).
// Without a WeatherLink Pro plan the cloud copy of current conditions only
// refreshes every 15 minutes or so; WeatherLink Live owners can read the box
// on their own network instead (providers/wll.js) for updates every 15 seconds.
import { getJSON } from '../lib/http.js';
import { normalizeRecord } from '../lib/normalize.js';
import { clean } from '../lib/convert.js';

const BASE = 'https://api.weatherlink.com/v2';

// WeatherLink field names differ between device generations; first match wins.
const FIELDS = {
  tempf: ['temp', 'temp_out'],
  humidity: ['hum', 'hum_out'],
  dewPoint: ['dew_point'],
  windspeedmph: ['wind_speed_last', 'wind_speed', 'wind_speed_avg_last_1_min'],
  windgustmph: ['wind_speed_hi_last_2_min', 'wind_speed_hi_last_10_min', 'wind_gust_10_min'],
  winddir: ['wind_dir_last', 'wind_dir'],
  winddir_avg10m: ['wind_dir_scalar_avg_last_10_min'],
  baromrelin: ['bar_sea_level', 'bar'],
  baromabsin: ['bar_absolute'],
  hourlyrainin: ['rain_rate_last_in', 'rain_rate_in'],
  dailyrainin: ['rainfall_daily_in', 'rainfall_day_in', 'rain_day_in'],
  eventrainin: ['rain_storm_current_in', 'rain_storm_in'],
  monthlyrainin: ['rainfall_monthly_in', 'rainfall_month_in', 'rain_month_in'],
  yearlyrainin: ['rainfall_year_in', 'rain_year_in'],
  solarradiation: ['solar_rad'],
  uv: ['uv_index', 'uv'],
  tempinf: ['temp_in'],
  humidityin: ['hum_in'],
  pm25: ['pm_2p5', 'pm_2p5_last'],
  aqi_pm25: ['aqi_val', 'aqi_nowcast_val'],
};
const HIST = {
  tempf: ['temp_avg', 'temp_last', 'temp_out'], humidity: ['hum_last', 'hum_out'], dewPoint: ['dew_point_last', 'dew_point_out'],
  windspeedmph: ['wind_speed_avg'], windgustmph: ['wind_speed_hi'], winddir: ['wind_dir_of_prevail', 'wind_dir_of_hi'],
  baromrelin: ['bar_sea_level', 'bar'], hourlyrainin: ['rain_rate_hi_in'], solarradiation: ['solar_rad_avg'], uv: ['uv_index_avg'],
};

// Outdoor sensor suite first (wind, rain), then barometer and inside sensors,
// air-quality sensors (AirLink) last, so an AirLink's own temperature and
// humidity never stand in for the ISS's.
function rank(s) {
  const d = s.data?.[s.data.length - 1] || {};
  const has = (...k) => k.some((x) => d[x] !== undefined && d[x] !== null);
  if (has('pm_2p5', 'pm_2p5_last', 'pm_1', 'aqi_val')) return 3;
  if (has('wind_speed_last', 'wind_speed', 'rain_day_in', 'rainfall_daily_in', 'rainfall_day_in', 'temp_out')) return 0;
  if (has('temp', 'hum')) return 1;
  return 2;
}

function merge(sensors, fields, picker) {
  const flat = {};
  sensors = [...(sensors || [])].sort((a, b) => rank(a) - rank(b));
  for (const s of sensors) for (const d of picker(s)) for (const [k, v] of Object.entries(d || {})) if (flat[k] === undefined && v !== null) flat[k] = v;
  const out = {};
  for (const [key, names] of Object.entries(fields)) {
    const name = names.find((x) => flat[x] !== undefined && flat[x] !== null);
    if (name) out[key] = flat[name];
  }
  out.dateutc = (flat.ts || flat.ts_last || Date.now() / 1000) * 1000;
  return out;
}

export function parseWeatherLinkCurrent(j) {
  return normalizeRecord(clean(merge(j?.sensors, FIELDS, (s) => s.data?.slice(-1) || [])));
}

export function parseWeatherLinkHistory(j) {
  const byTs = new Map();
  for (const s of j?.sensors || []) for (const d of s.data || []) {
    const row = byTs.get(d.ts) || {};
    for (const [k, v] of Object.entries(d)) if (row[k] === undefined && v !== null) row[k] = v;
    byTs.set(d.ts, row);
  }
  return [...byTs.values()].map((row) => normalizeRecord(clean(merge([{ data: [row] }], HIST, (s) => s.data))));
}

export default {
  id: 'weatherlink',
  label: 'Davis WeatherLink',
  pollSeconds: 60,
  env: ['WEATHERLINK_API_KEY', 'WEATHERLINK_API_SECRET'], // WEATHERLINK_STATION_ID is optional
  configured: (env) => Boolean(env.WEATHERLINK_API_KEY && env.WEATHERLINK_API_SECRET),
  create(env) {
    let id = env.WEATHERLINK_STATION_ID ? encodeURIComponent(env.WEATHERLINK_STATION_ID.trim()) : '';
    const opts = { label: 'WeatherLink', headers: { 'X-Api-Secret': env.WEATHERLINK_API_SECRET } };
    const url = (path, params = {}) => `${BASE}/${path}?${new URLSearchParams({ 'api-key': env.WEATHERLINK_API_KEY, ...params })}`;
    let info = null;
    return {
      async current() {
        if (!id) {
          const first = (await getJSON(url('stations'), opts))?.stations?.[0];
          if (!first) throw new Error('WeatherLink: no stations on this account');
          id = encodeURIComponent(first.station_id);
          info = null;
        }
        if (!info) {
          const s = (await getJSON(url(`stations/${id}`), opts).catch(() => null))?.stations?.[0] || {};
          info = { name: s.station_name, location: [s.city, s.region].filter(Boolean).join(', '), latitude: s.latitude, longitude: s.longitude, elevation: s.elevation, timezone: s.time_zone };
        }
        return { info, record: parseWeatherLinkCurrent(await getJSON(url(`current/${id}`), opts)) };
      },
      async history() {
        if (!id) return [];
        // Historic data needs a WeatherLink Pro subscription; failures are ignored by the caller.
        const end = Math.floor(Date.now() / 1000);
        const j = await getJSON(url(`historic/${id}`, { 'start-timestamp': end - 86400 + 60, 'end-timestamp': end }), opts);
        return parseWeatherLinkHistory(j);
      },
    };
  },
};
