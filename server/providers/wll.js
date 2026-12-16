// Davis WeatherLink Live, read straight from the box on your own network (no
// cloud, no subscription). Works with a Vantage Pro2, Vantage Vue or other
// Davis transmitters paired to a WeatherLink Live (6100).
//
//   GET http://<WLL_HOST>/v1/current_conditions
//
// The answer lists "conditions", one per sensor, each tagged with a
// data_structure_type: 1 = ISS (outdoor sensor suite), 2 = soil/leaf,
// 3 = barometer, 4 = inside temperature/humidity. Values are °F, mph and
// inHg; rain is in bucket tips ("counts") and rain_size gives their size.
// The WLL updates these every 10 seconds or so; it keeps no history, so the
// dashboard's history builds up from what Tornyx records.
import { getJSON } from '../lib/http.js';
import { normalizeRecord } from '../lib/normalize.js';
import { clean } from '../lib/convert.js';

const TIP_INCHES = { 1: 0.01, 2: 0.2 / 25.4, 3: 0.1 / 25.4, 4: 0.001 };

/** "192.168.1.50", "wll.lan:80" or "http://192.168.1.50" -> base URL. */
export function wllBase(host) {
  const h = String(host || '').trim().replace(/\/+$/, '');
  return /^https?:\/\//i.test(h) ? h : `http://${h}`;
}

export function parseWllCurrent(j) {
  const data = j?.data || {};
  const conds = data.conditions || [];
  const of = (type) => conds.filter((c) => c.data_structure_type === type);
  // Several transmitters can be paired: the ISS with wind and rain is the
  // main one; an extra temperature/humidity station never displaces it.
  const isses = of(1).sort((a, b) => score(b) - score(a));
  const iss = isses[0] || {};
  const bar = of(3)[0] || {};
  const inside = of(4)[0] || {};
  const tip = TIP_INCHES[iss.rain_size] ?? 0.01;
  const rain = (v) => (v === null || v === undefined ? undefined : v * tip);
  const rec = {
    dateutc: (data.ts || Date.now() / 1000) * 1000,
    tempf: iss.temp, humidity: iss.hum, dewPoint: iss.dew_point,
    windspeedmph: iss.wind_speed_avg_last_1_min ?? iss.wind_speed_last,
    windgustmph: iss.wind_speed_hi_last_2_min ?? iss.wind_speed_hi_last_10_min,
    winddir: iss.wind_dir_scalar_avg_last_1_min ?? iss.wind_dir_last,
    winddir_avg10m: iss.wind_dir_scalar_avg_last_10_min,
    hourlyrainin: rain(iss.rain_rate_last),
    dailyrainin: rain(iss.rainfall_daily),
    eventrainin: rain(iss.rain_storm),
    monthlyrainin: rain(iss.rainfall_monthly),
    yearlyrainin: rain(iss.rainfall_year),
    solarradiation: iss.solar_rad, uv: iss.uv_index,
    baromrelin: bar.bar_sea_level, baromabsin: bar.bar_absolute,
    tempinf: inside.temp_in, humidityin: inside.hum_in,
    battout: iss.trans_battery_flag === undefined || iss.trans_battery_flag === null ? undefined : iss.trans_battery_flag ? 0 : 1,
  };
  for (const [k, v] of Object.entries(rec)) if (v === null) delete rec[k];
  return normalizeRecord(clean(rec));
}

function score(c) {
  return ['wind_speed_last', 'rainfall_daily', 'temp', 'solar_rad'].filter((k) => c[k] !== null && c[k] !== undefined).length;
}

export default {
  id: 'wll',
  label: 'Davis WeatherLink Live (local)',
  pollSeconds: 15,
  minSeconds: 10, // a box on the LAN, not a cloud API: polling it often is fine
  env: ['WLL_HOST'],
  configured: (env) => Boolean(env.WLL_HOST),
  create(env) {
    const url = `${wllBase(env.WLL_HOST)}/v1/current_conditions`;
    const info = {}; // the WLL knows nothing of names or places: set them in Tornyx
    return {
      async current() {
        const j = await getJSON(url, { label: 'WeatherLink Live' });
        if (j?.error) throw new Error(`WeatherLink Live: ${j.error.message || JSON.stringify(j.error)}`);
        return { info, record: parseWllCurrent(j) };
      },
      async history() { return []; },
    };
  },
};
