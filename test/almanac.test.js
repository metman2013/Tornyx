import test from 'node:test';
import assert from 'node:assert/strict';
import { almanac, startOfDay, moonIllumination } from '../web/js/almanac.js';
import { summarize, recentRain } from '../web/js/daystats.js';
import { youtubeEmbed } from '../web/js/camera.js';
import { loadConfig, publicConfig } from '../server/lib/config.js';

const hhmm = (d, tz) => d.toLocaleTimeString('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit' });
const near = (a, b, minutes) => {
  const [ah, am] = a.split(':').map(Number), [bh, bm] = b.split(':').map(Number);
  return Math.abs(ah * 60 + am - (bh * 60 + bm)) <= minutes;
};

test('almanac matches published times (Whitehall NY, 15 Dec 2026)', () => {
  const tz = 'America/New_York';
  const a = almanac(new Date('2026-12-15T20:00:00Z'), 43.9253, -73.6783, tz);
  for (const [k, want] of [['dawn', '06:49'], ['sunrise', '07:22'], ['sunset', '16:18'], ['dusk', '16:51']]) {
    assert.ok(near(hhmm(a[k], tz), want, 2), `${k} ${hhmm(a[k], tz)} vs ${want}`);
  }
  assert.ok(Math.abs(a.dayLength / 60e3 - (8 * 60 + 56)) <= 2);
  assert.ok(a.change < 0, 'days are shortening in mid-December');
  assert.ok(near(hhmm(a.moon.rise, tz), '11:20', 10));
  assert.equal(a.moon.name, 'Waxing crescent');
});

test('startOfDay follows the time zone, including daylight-saving days', () => {
  assert.equal(new Date(startOfDay(Date.parse('2026-12-15T03:00:00Z'), 'America/Chicago')).toISOString(), '2026-12-14T06:00:00.000Z');
  assert.equal(new Date(startOfDay(Date.parse('2026-03-08T12:00:00Z'), 'America/Chicago')).toISOString(), '2026-03-08T06:00:00.000Z');
  assert.equal(new Date(startOfDay(Date.parse('2026-11-01T12:00:00Z'), 'America/Chicago')).toISOString(), '2026-11-01T05:00:00.000Z');
});

test('moon illumination at a known full moon', () => {
  const m = moonIllumination(Date.parse('2026-12-24T01:28:00Z'));
  assert.ok(m.fraction > 0.99);
  assert.equal(m.name, 'Full moon');
});

test('day summary: highs and lows with times, rain across a counter reset', () => {
  const t0 = Date.parse('2026-12-15T05:00:00Z');
  const recs = [
    { dateutc: t0, tempf: 40, dailyrainin: 0 },
    { dateutc: t0 + 3600e3, tempf: 35, dailyrainin: 0.1 },
    { dateutc: t0 + 7200e3, tempf: 50, dailyrainin: 0.25 },
  ];
  const s = summarize(recs, t0, t0 + 86400e3);
  assert.equal(s.tempf.hi.value, 50);
  assert.equal(s.tempf.hi.at, t0 + 7200e3);
  assert.equal(s.tempf.lo.value, 35);
  assert.ok(Math.abs(s.rain.total - 0.25) < 1e-9);
  const reset = recentRain([{ dateutc: 0, dailyrainin: 0.5 }, { dateutc: 10, dailyrainin: 0.6 }, { dateutc: 20, dailyrainin: 0.05 }], null, 100, 25);
  assert.ok(Math.abs(reset.total - 0.15) < 1e-9);
});

test('camera: YouTube links become embeds; off unless enabled', () => {
  assert.match(youtubeEmbed('https://youtu.be/dQw4w9WgXcQ'), /embed\/dQw4w9WgXcQ/);
  assert.match(youtubeEmbed('https://www.youtube.com/channel/UCabcdefghijklmnopqrstuv'), /live_stream\?.*channel=UCabcdefghijklmnopqrstuv/);
  assert.equal(youtubeEmbed('https://www.youtube.com/@someone'), null);
  assert.equal(publicConfig(loadConfig({ CAMERA_URL: 'https://youtu.be/dQw4w9WgXcQ' })).camera, null);
  assert.equal(publicConfig(loadConfig({ CAMERA_ENABLED: 'true', CAMERA_URL: 'https://youtu.be/dQw4w9WgXcQ' })).camera.url, 'https://youtu.be/dQw4w9WgXcQ');
});
