// Ecowitt cloud (api.ecowitt.net v3). Covers Ecowitt and many Fine Offset
// rebrands (Froggit, Sainlogic, Misol, some Ambient models).
// Keys: https://www.ecowitt.net -> User -> Private center -> API key + Application key
import { getJSON } from '../lib/http.js';
import { normalizeRecord } from '../lib/normalize.js';
import { kmToMi, clean } from '../lib/convert.js';

const BASE = 'https://api.ecowitt.net/api/v3/device';
// Ask for imperial units so values land in Tornyx's canonical units.
const UNITS = { temp_unitid: 2, pressure_unitid: 4, wind_speed_unitid: 9, rainfall_unitid: 13, solar_irradiance_unitid: 16 };

// Ecowitt path -> canonical field
const MAP = {
  'outdoor.temperature': 'tempf', 'outdoor.feels_like': 'feelsLike', 'outdoor.dew_point': 'dewPoint', 'outdoor.humidity': 'humidity',
  'indoor.temperature': 'tempinf', 'indoor.humidity': 'humidityin',
  'solar_and_uvi.solar': 'solarradiation', 'solar_and_uvi.uvi': 'uv',
  'rainfall.rain_rate': 'hourlyrainin', 'rainfall.daily': 'dailyrainin', 'rainfall.event': 'eventrainin',
  'rainfall.weekly': 'weeklyrainin', 'rainfall.monthly': 'monthlyrainin', 'rainfall.yearly': 'yearlyrainin',
  'rainfall_piezo.rain_rate': 'hourlyrainin', 'rainfall_piezo.daily': 'dailyrainin', 'rainfall_piezo.event': 'eventrainin',
  'rainfall_piezo.weekly': 'weeklyrainin', 'rainfall_piezo.monthly': 'monthlyrainin', 'rainfall_piezo.yearly': 'yearlyrainin',
  'wind.wind_speed': 'windspeedmph', 'wind.wind_gust': 'windgustmph', 'wind.wind_direction': 'winddir',
  'pressure.relative': 'baromrelin', 'pressure.absolute': 'baromabsin',
  'lightning.count': 'lightning_day', 'lightning.distance': 'lightning_distance',
  'pm25_ch1.pm25': 'pm25', 'pm25_ch1.real_time_aqi': 'aqi_pm25',
};

const pick = (data, path) => path.split('.').reduce((o, k) => (o ? o[k] : undefined), data);

export function parseEcowittCurrent(data) {
  const out = {};
  let latest = 0;
  for (const [path, key] of Object.entries(MAP)) {
    const node = pick(data, path);
    if (!node || node.value === undefined || out[key] !== undefined) continue;
    let v = Number(node.value);
    if (!isFinite(v)) continue;
    if (key === 'lightning_distance' && /km/i.test(node.unit || '')) v = kmToMi(v);
    out[key] = v;
    latest = Math.max(latest, Number(node.time) || 0);
  }
  out.dateutc = latest ? latest * 1000 : Date.now();
  return normalizeRecord(clean(out));
}

export function parseEcowittHistory(data) {
  const byTime = new Map();
  for (const [path, key] of Object.entries(MAP)) {
    const list = pick(data, path)?.list;
    if (!list) continue;
    for (const [epoch, val] of Object.entries(list)) {
      const v = Number(val);
      if (!isFinite(v)) continue;
      const t = Number(epoch) * 1000;
      const row = byTime.get(t) || { dateutc: t };
      if (row[key] === undefined) row[key] = v;
      byTime.set(t, row);
    }
  }
  return [...byTime.values()].map(normalizeRecord);
}

const fmtDate = (d) => d.toISOString().slice(0, 19).replace('T', ' ');

export default {
  id: 'ecowitt',
  label: 'Ecowitt (cloud)',
  pollSeconds: 60,
  env: ['ECOWITT_APPLICATION_KEY', 'ECOWITT_API_KEY', 'ECOWITT_MAC'],
  configured: (env) => Boolean(env.ECOWITT_APPLICATION_KEY && env.ECOWITT_API_KEY && env.ECOWITT_MAC),
  create(env) {
    const auth = { application_key: env.ECOWITT_APPLICATION_KEY, api_key: env.ECOWITT_API_KEY, mac: env.ECOWITT_MAC };
    const url = (path, params) => `${BASE}/${path}?${new URLSearchParams({ ...auth, ...UNITS, ...params })}`;
    const call = async (path, params) => {
      const j = await getJSON(url(path, params), { label: 'Ecowitt' });
      if (j?.code !== 0) throw new Error(`Ecowitt: ${j?.msg || 'error'} (code ${j?.code})`);
      return j.data;
    };
    let info = null;
    return {
      async current() {
        if (!info) {
          const d = await call('info', {}).catch(() => ({}));
          info = { name: d?.name, latitude: Number(d?.latitude) || undefined, longitude: Number(d?.longitude) || undefined, timezone: d?.date_zone_id };
        }
        return { info, record: parseEcowittCurrent(await call('real_time', { call_back: 'all' })) };
      },
      async history() {
        const end = new Date(), start = new Date(Date.now() - 24 * 3600e3);
        const data = await call('history', {
          start_date: fmtDate(start), end_date: fmtDate(end), cycle_type: '5min',
          call_back: 'outdoor,indoor,wind,pressure,rainfall,rainfall_piezo,solar_and_uvi',
        });
        return parseEcowittHistory(data || {});
      },
    };
  },
};
