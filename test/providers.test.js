import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PROVIDERS, resolveSource } from '../server/providers/index.js';

const NOW = Math.floor(Date.now() / 1000) - 60;
let routes = [];
globalThis.fetch = async (url, opts) => {
  const u = String(url);
  const r = routes.find(([re]) => re.test(u));
  if (!r) return new Response('nope', { status: 404 });
  return new Response(JSON.stringify(typeof r[1] === 'function' ? r[1](u, opts) : r[1]), { status: 200 });
};
const near = (a, b, tol = 0.15) => assert.ok(Math.abs(a - b) <= tol, `${a} != ${b}`);

test('resolveSource picks configured providers and honours aliases', () => {
  assert.equal(resolveSource({ TEMPEST_TOKEN: 'x', TEMPEST_STATION_ID: '1' }).provider, 'tempest');
  assert.equal(resolveSource({ DATA_SOURCE: 'davis' }).provider, 'weatherlink');
  assert.deepEqual(resolveSource({}), { provider: null, local: true });
  assert.equal(resolveSource({ DATA_SOURCE: 'both' }).local, true);
  assert.equal(resolveSource({ DATA_SOURCE: 'ecowitt', LOCAL_INGEST: 'true' }).local, true);
  assert.throws(() => resolveSource({ DATA_SOURCE: 'nope' }));
});

test('Ecowitt cloud', async () => {
  const v = (value, unit = '') => ({ time: String(NOW), unit, value: String(value) });
  routes = [
    [/device\/info/, { code: 0, msg: 'success', data: { name: 'Garden', latitude: '51.5', longitude: '-0.12', date_zone_id: 'Europe/London' } }],
    [/device\/real_time/, (u) => {
      assert.match(u, /temp_unitid=2/);
      return { code: 0, msg: 'success', data: {
        outdoor: { temperature: v(50.2, '℉'), humidity: v(80, '%'), dew_point: v(44.3) },
        wind: { wind_speed: v(5.1), wind_gust: v(8), wind_direction: v(270) },
        pressure: { relative: v(29.9), absolute: v(29.7) },
        rainfall: { rain_rate: v(0.1), daily: v(0.4) },
        solar_and_uvi: { solar: v(120), uvi: v(1) },
        lightning: { distance: v(16, 'km'), count: v(3) },
      } };
    }],
    [/device\/history/, { code: 0, msg: 'success', data: { outdoor: { temperature: { unit: '℉', list: { [NOW - 600]: '49', [NOW - 300]: '50' } } }, wind: { wind_speed: { list: { [NOW - 300]: '4' } } } } }],
  ];
  const api = PROVIDERS.ecowitt.create({ ECOWITT_APPLICATION_KEY: 'a', ECOWITT_API_KEY: 'b', ECOWITT_MAC: 'c' });
  const { info, record } = await api.current();
  assert.equal(info.timezone, 'Europe/London');
  assert.equal(record.tempf, 50.2);
  assert.equal(record.winddir, 270);
  assert.equal(record.dailyrainin, 0.4);
  near(record.lightning_distance, 9.9);
  assert.equal(record.dateutc, NOW * 1000);
  const h = await api.history();
  assert.equal(h.length, 2);
  assert.equal(h.find((r) => r.dateutc === (NOW - 300) * 1000).windspeedmph, 4);
});

test('Weather Underground', async () => {
  routes = [
    [/observations\/current/, { observations: [{ stationID: 'KNJTEST1', neighborhood: 'Town', country: 'US', lat: 40.1, lon: -74.2, epoch: NOW, humidity: 60, winddir: 90, solarRadiation: 300, uv: 3,
      imperial: { temp: 72, dewpt: 57, heatIndex: 72, windChill: 72, windSpeed: 6, windGust: 9, pressure: 30.05, precipRate: 0, precipTotal: 0.02 } }] }],
    [/observations\/all\/1day/, { observations: [{ epoch: NOW - 300, humidityAvg: 61, winddirAvg: 80, imperial: { tempAvg: 71.5, windspeedAvg: 5, windgustHigh: 8, dewptAvg: 56, pressureMax: 30.04, precipRate: 0, precipTotal: 0.02 } }] }],
  ];
  const api = PROVIDERS.wunderground.create({ WU_API_KEY: 'k', WU_STATION_ID: 'KNJTEST1' });
  const { info, record } = await api.current();
  assert.equal(info.name, 'KNJTEST1');
  assert.equal(record.tempf, 72);
  assert.equal(record.baromrelin, 30.05);
  assert.equal(record.feelsLike, 72);
  const h = await api.history();
  assert.equal(h[0].tempf, 71.5);
});

test('Davis WeatherLink', async () => {
  routes = [
    [/v2\/stations\//, { stations: [{ station_name: 'Vantage', city: 'Austin', region: 'TX', latitude: 30.2, longitude: -97.7, time_zone: 'America/Chicago' }] }],
    [/v2\/current\//, (u, opts) => {
      assert.equal(opts.headers['X-Api-Secret'], 's');
      return { sensors: [
        { sensor_type: 45, data: [{ ts: NOW, temp: 88.1, hum: 45, dew_point: 64, wind_speed_last: 7, wind_dir_last: 180, wind_speed_hi_last_10_min: 15, rain_rate_last_in: 0, rainfall_daily_in: 0, solar_rad: 800, uv_index: 8.2 }] },
        { sensor_type: 242, data: [{ ts: NOW, bar_sea_level: 29.95, bar_absolute: 29.0 }] },
        { sensor_type: 243, data: [{ ts: NOW, temp_in: 73, hum_in: 40 }] },
      ] };
    }],
    [/v2\/historic\//, { sensors: [{ data: [{ ts: NOW - 900, temp_avg: 87, hum_last: 46, wind_speed_avg: 6, bar_sea_level: 29.96 }] }] }],
  ];
  const api = PROVIDERS.weatherlink.create({ WEATHERLINK_API_KEY: 'k', WEATHERLINK_API_SECRET: 's', WEATHERLINK_STATION_ID: '123' });
  const { info, record } = await api.current();
  assert.equal(info.timezone, 'America/Chicago');
  assert.equal(record.tempf, 88.1);
  assert.equal(record.windgustmph, 15);
  assert.equal(record.baromrelin, 29.95);
  assert.equal(record.tempinf, 73);
  assert.ok(record.feelsLike > 88); // heat index computed
  const h = await api.history();
  assert.equal(h[0].tempf, 87);
});

test('Davis WeatherLink: no station ID, AirLink listed first, console field names', async () => {
  routes = [
    [/v2\/stations\?/, { stations: [{ station_id: 777, station_name: 'Vantage Pro2' }] }],
    [/v2\/stations\/777/, { stations: [{ station_name: 'Vantage Pro2', city: 'Springfield', region: 'MO' }] }],
    [/v2\/current\/777/, { sensors: [
      { sensor_type: 323, data: [{ ts: NOW, temp: 71, hum: 30, pm_2p5: 4 }] }, // AirLink indoors
      { sensor_type: 37, data: [{ ts: NOW, temp: 41.5, hum: 88, wind_speed_last: 12, wind_dir_last: 225, wind_speed_hi_last_2_min: 21,
        rain_rate_last_in: 0.12, rainfall_day_in: 0.34, rainfall_month_in: 1.2, rainfall_year_in: 30.1 }] },
      { sensor_type: 242, data: [{ ts: NOW, bar_sea_level: 29.71 }] },
    ] }],
  ];
  assert.ok(PROVIDERS.weatherlink.configured({ WEATHERLINK_API_KEY: 'k', WEATHERLINK_API_SECRET: 's' }));
  const api = PROVIDERS.weatherlink.create({ WEATHERLINK_API_KEY: 'k', WEATHERLINK_API_SECRET: 's' });
  const { info, record } = await api.current();
  assert.equal(info.location, 'Springfield, MO');
  assert.equal(record.tempf, 41.5);
  assert.equal(record.humidity, 88);
  assert.equal(record.pm25, 4);
  assert.equal(record.dailyrainin, 0.34);
  assert.equal(record.monthlyrainin, 1.2);
  assert.equal(record.windgustmph, 21);
});

test('Davis WeatherLink Live on the local network', async () => {
  const { parseWllCurrent, wllBase } = await import('../server/providers/wll.js');
  assert.equal(wllBase('192.168.1.50'), 'http://192.168.1.50');
  assert.equal(wllBase('http://wll.lan/'), 'http://wll.lan');
  assert.equal(resolveSource({ WLL_HOST: '192.168.1.50' }).provider, 'wll');
  assert.equal(resolveSource({ DATA_SOURCE: 'weatherlinklive' }).provider, 'wll');
  routes = [[/192\.168\.1\.50\/v1\/current_conditions/, { data: { did: '001D0A', ts: NOW, conditions: [
    { lsid: 2, data_structure_type: 1, txid: 2, temp: 30.2, hum: 70, dew_point: 21.9, wind_speed_last: 4, wind_dir_last: 10, rain_size: 1 }, // extra T/H only
    { lsid: 1, data_structure_type: 1, txid: 1, temp: 62.1, hum: 81, dew_point: 56.2, wind_speed_last: 9, wind_speed_avg_last_1_min: 8,
      wind_dir_last: 200, wind_dir_scalar_avg_last_1_min: 205, wind_dir_scalar_avg_last_10_min: 210, wind_speed_hi_last_2_min: 17,
      rain_size: 2, rain_rate_last: 127, rainfall_daily: 50, rainfall_monthly: 254, rainfall_year: 1270, rain_storm: 60,
      solar_rad: 310, uv_index: 2.1, trans_battery_flag: 0 },
    { lsid: 3, data_structure_type: 3, bar_sea_level: 29.88, bar_absolute: 28.9, bar_trend: -0.05 },
    { lsid: 4, data_structure_type: 4, temp_in: 70.5, hum_in: 38 },
  ] }, error: null }]];
  const api = PROVIDERS.wll.create({ WLL_HOST: '192.168.1.50' });
  const { record } = await api.current();
  assert.equal(record.tempf, 62.1);          // the ISS with wind and rain, not the extra sensor
  assert.equal(record.windspeedmph, 8);
  assert.equal(record.winddir, 205);
  assert.equal(record.windgustmph, 17);
  assert.equal(record.baromrelin, 29.88);
  assert.equal(record.tempinf, 70.5);
  assert.equal(record.battout, 1);
  // 0.2 mm tips: 50 tips = 10 mm = 0.394 in
  assert.ok(Math.abs(record.dailyrainin - 10 / 25.4) < 1e-9);
  assert.ok(Math.abs(record.hourlyrainin - 127 * 0.2 / 25.4) < 1e-9);
  assert.ok(Math.abs(record.eventrainin - 12 / 25.4) < 1e-9);
  assert.equal(record.dateutc, NOW * 1000);
  assert.equal(parseWllCurrent({ data: { ts: NOW, conditions: [{ data_structure_type: 1, rain_size: 1, rainfall_daily: 34 }] } }).dailyrainin, 0.34);
  assert.deepEqual(await api.history(), []);
});

test('WeatherFlow Tempest', async () => {
  routes = [
    [/observations\/station\//, { station_name: 'Roof', public_name: 'My Tempest', latitude: 45.5, longitude: -122.6, elevation: 50, timezone: 'America/Los_Angeles',
      obs: [{ timestamp: NOW, air_temperature: 10, relative_humidity: 90, feels_like: 9, dew_point: 8.4, wind_avg: 2, wind_gust: 4.5, wind_direction: 200,
        sea_level_pressure: 1013.25, station_pressure: 1007, precip: 0.05, precip_accum_local_day: 5.08, solar_radiation: 50, uv: 0.5,
        lightning_strike_count_last_1hr: 0, lightning_strike_count_last_3hr: 2, lightning_strike_last_distance: 10 }] }],
    [/rest\/stations\//, { stations: [{ devices: [{ device_id: 9, device_type: 'HB' }, { device_id: 77, device_type: 'ST' }] }] }],
    [/observations\/device\/77/, { obs: Array.from({ length: 10 }, (_, i) => [NOW - (10 - i) * 60, 1, 2, 3, 180, 3, 1007, 10, 90, 1000, 0.5, 50, 0, 0, 0, 0, 2.6, 1, 2.54]) }],
  ];
  const api = PROVIDERS.tempest.create({ TEMPEST_TOKEN: 't', TEMPEST_STATION_ID: '5' });
  const { info, record } = await api.current();
  assert.equal(info.name, 'My Tempest');
  assert.equal(record.tempf, 50);
  near(record.windspeedmph, 4.5);
  near(record.baromrelin, 29.92, 0.01);
  near(record.dailyrainin, 0.2, 0.001);
  near(record.hourlyrainin, 0.118, 0.001);
  near(record.lightning_distance, 6.2);
  const h = await api.history();
  assert.equal(h.length, 2); // every 5th of 10
  near(h[0].baromrelin, 29.92, 0.05); // sea-level corrected from 1007 mb at 50 m
});

test('Open-Meteo virtual station', async () => {
  const t0 = Math.floor(Date.now() / 3600e3) * 3600 - 3 * 3600;
  routes = [[/open-meteo/, { timezone: 'Europe/Berlin', utc_offset_seconds: 3600,
    current: { time: NOW, temperature_2m: 35, relative_humidity_2m: 95, apparent_temperature: 30, dew_point_2m: 33.6, precipitation: 0.02, weather_code: 73, cloud_cover: 100, pressure_msl: 1000, wind_speed_10m: 10, wind_direction_10m: 45, wind_gusts_10m: 20, shortwave_radiation: 10, uv_index: 0 },
    hourly: { time: [t0, t0 + 3600, t0 + 7200, t0 + 3 * 86400], temperature_2m: [34, 34.5, 35, 99], precipitation: [0.01, 0.02, 0.03, 9], weather_code: [71, 73, 73, 0], cloud_cover: [100, 100, 100, 0] } }]];
  const api = PROVIDERS.openmeteo.create({ LATITUDE: '52.5', LONGITUDE: '13.4' });
  const { info, record } = await api.current();
  assert.equal(info.timezone, 'Europe/Berlin');
  assert.equal(record.weather_code, 73);
  assert.equal(record.cloud_cover, 100);
  near(record.baromrelin, 29.53, 0.01);
  const h = await api.history();
  assert.equal(h.length, 3); // the future hour is dropped
  assert.ok(record.dailyrainin >= 0 && record.dailyrainin <= 0.06);
});
