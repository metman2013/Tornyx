import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tvSummary } from '../server/lib/tv.js';

const NOW = Date.UTC(2026, 11, 22, 18, 0); // noon in Chicago
const config = { stationName: 'Warrensburg', units: 'imperial', latitude: 38.76, longitude: -93.74, timezone: 'America/Chicago', version: '1.7.1' };

function history() {
  const out = [];
  for (let t = NOW - 26 * 3600e3; t < NOW; t += 5 * 60e3) {
    const h = (t - NOW) / 3600e3;
    out.push({ dateutc: t, tempf: 40 + h / 2, baromrelin: 30.1 + h * 0.01, windspeedmph: 6, winddir: 290, humidity: 70, dewPoint: 30 });
  }
  return out;
}

test('TV summary: formatted current conditions, today, forecast and a 24-hour chart', () => {
  const d = { dateutc: NOW - 2 * 60e3, tempf: 41.2, feelsLike: 37.4, dewPoint: 30.1, humidity: 64, windspeedmph: 6.4, windgustmph: 11.8, winddir: 290, baromrelin: 30.1, hourlyrainin: 0, dailyrainin: 0.12, monthlyrainin: 1.5, uv: 2, solarradiation: 300 };
  const s = tvSummary({ current: d, history: history(), config, now: NOW });
  assert.equal(s.ok, true);
  assert.equal(s.station, 'Warrensburg');
  assert.equal(s.temp, '41');
  assert.equal(s.feels, '37°');
  assert.equal(s.humidity, '64%');
  assert.equal(s.wind, '6');
  assert.equal(s.gust, '12');
  assert.equal(s.windDir, 'WNW');
  assert.equal(s.rainToday, '0.12');
  assert.equal(s.pressure, '30.10');
  assert.equal(s.ageMinutes, 2);
  assert.equal(s.unit.temp, '°F');
  assert.match(s.condition, /·/);
  assert.ok(s.forecast.length > 5, 'a forecast line');
  // Today in Chicago started at 06:00 UTC: the high is now, the low at midnight.
  assert.equal(s.high, '41°');
  assert.equal(s.low, '34°');
  assert.equal(s.lowAt, '12:00 AM');
  assert.equal(s.pressureTrend, 'Rising');
  assert.equal(s.chart.length, 97);
  assert.equal(s.chart.at(-1), 41.2);
  assert.equal(s.webcam, null);
  assert.deepEqual(s.radar, { provider: 'rainviewer', zoom: 7 });
  assert.ok(s.sky.cloud >= 0 && s.sky.cloud <= 1 && s.sky.moonPhase >= 0 && s.sky.moonPhase < 1 && Number.isFinite(s.sky.sunElevation));
});

test('TV summary: metric units, a relayed webcam and no reading yet', () => {
  const metric = { ...config, units: 'metric', webcam: { title: 'Back yard', refresh: 30, src: 'webcam.jpg' } };
  const s = tvSummary({ current: { dateutc: NOW, tempf: 50, windspeedmph: 0.5, baromrelin: 29.92 }, history: [], config: metric, now: NOW });
  assert.equal(s.temp, '10');
  assert.equal(s.unit.temp, '°C');
  assert.equal(s.windDir, 'Calm');
  assert.equal(s.pressure, '1013.2');
  assert.deepEqual(s.webcam, { title: 'Back yard', refresh: 30, url: 'api/webcam.jpg' });
  assert.equal(tvSummary({ current: null, config: { ...config, radar: { enabled: false } } }).radar, null);
  assert.deepEqual(tvSummary({ current: null, config: { ...config, radar: { enabled: true, provider: 'nexrad', zoom: 8 } } }).radar, { provider: 'nexrad', zoom: 8 });

  const empty = tvSummary({ current: null, config, now: NOW });
  assert.equal(empty.ok, false);
  assert.equal(empty.station, 'Warrensburg');
});
