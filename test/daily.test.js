import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { dayKey, summarizeDays, mergeDays, walkBack, records, totals, dayList, daysIn, better } from '../web/js/daily.js';
import { DailyStore } from '../server/lib/daily.js';
import { demoDays } from '../server/lib/demo.js';

const tz = 'America/New_York';
const STEP = 5 * 60e3;

// A fake station archive: 5-minute readings, temperature peaking mid-afternoon,
// 0.5" of rain on 2026-03-10 (dailyrainin resets at midnight).
function archive(from, to) {
  const rows = [];
  let rain = 0, lastDay = '';
  for (let t = from; t < to; t += STEP) {
    const day = dayKey(t, tz);
    if (day !== lastDay) { rain = 0; lastDay = day; }
    if (day === '2026-03-10') rain = Math.min(0.5, rain + 0.01);
    const h = Number(new Date(t).toLocaleString('en-GB', { timeZone: tz, hour: '2-digit', hourCycle: 'h23' }));
    rows.push({ dateutc: t, tempf: 40 + 10 * Math.sin(((h - 9) / 24) * 2 * Math.PI), humidity: 60, windspeedmph: 5, windgustmph: 9, winddir: 270, baromrelin: 30, dailyrainin: rain, hourlyrainin: 0 });
  }
  return rows;
}

test('dayKey follows the station time zone', () => {
  assert.equal(dayKey(Date.parse('2026-03-10T03:00:00Z'), tz), '2026-03-09');
  assert.equal(dayKey(Date.parse('2026-03-10T06:00:00Z'), tz), '2026-03-10');
});

test('summarizeDays splits at local midnight and keeps rain per day', () => {
  const rows = archive(Date.parse('2026-03-09T05:00:00Z'), Date.parse('2026-03-12T04:00:00Z'));
  const days = summarizeDays(rows, tz);
  assert.deepEqual(Object.keys(days).sort(), ['2026-03-09', '2026-03-10', '2026-03-11']);
  assert.equal(days['2026-03-10'].r, 0.5);
  assert.equal(days['2026-03-09'].r, 0);
  assert.equal(days['2026-03-10'].c, 1);
  assert.ok(Math.abs(days['2026-03-10'].th - 50) < 0.2 && Math.abs(days['2026-03-10'].tl - 30) < 0.2);
});

test('better(): a full day wins; for today the newer reading wins', () => {
  const full = { c: 1, f: 0, z: 1000e3, n: 288 };
  const part = { c: 0, f: 500e3, z: 2000e3, n: 100 };
  assert.equal(better(full, part), full);
  const later = { c: 1, f: 30e3, z: 1600e3, n: 300 };
  assert.equal(better(full, later), later);
});

test('walkBack fills in the whole archive, a day per page, and resumes', async () => {
  const now = Date.parse('2026-03-20T17:00:00Z');
  const first = Date.parse('2026-03-01T05:00:00Z');
  const all = archive(first, now);
  const fetchPage = async (end) => all.filter((r) => r.dateutc < end).slice(-288).reverse();
  const days = {};
  // Stop after 5 pages, then resume.
  let pages = 0;
  const state = {};
  await walkBack({ days, tz, fetchPage, state, now, stopped: () => pages++ >= 5 });
  assert.equal(state.done, undefined);
  assert.ok(state.cursor > first);
  await walkBack({ days, tz, fetchPage, state, now });
  assert.equal(state.done, true);
  const keys = Object.keys(days).sort();
  assert.equal(keys[0], '2026-03-01');
  assert.equal(keys.at(-1), '2026-03-20');
  assert.equal(keys.length, 20);
  for (const k of keys.slice(0, -1)) assert.equal(days[k].c, 1, k);
  for (const k of keys.slice(0, -1)) assert.ok(days[k].n >= 276, `${k}: ${days[k].n}`); // 23 h on the spring-forward day
  assert.equal(days['2026-03-10'].r, 0.5);
});

test('walkBack in catch-up mode stops at days already on file', async () => {
  const now = Date.parse('2026-03-20T17:00:00Z');
  const all = archive(Date.parse('2026-03-01T05:00:00Z'), now);
  let calls = 0;
  const fetchPage = async (end) => { calls++; return all.filter((r) => r.dateutc < end).slice(-288); };
  const days = summarizeDays(all.filter((r) => r.dateutc < Date.parse('2026-03-15T04:00:00Z')), tz);
  await walkBack({ days, tz, fetchPage, state: {}, until: 'known', now });
  assert.ok(calls <= 8, `calls ${calls}`);
  assert.equal(Object.keys(days).length, 20);
});

test('records, totals and month filters', () => {
  const list = dayList(demoDays(Date.parse('2026-12-16T12:00:00Z')));
  assert.ok(list.length > 700);
  const r = records(list);
  for (const k of ['tempHigh', 'tempLow', 'rainDay', 'gustHigh', 'dryStreak', 'wetStreak']) assert.ok(r[k], k);
  assert.ok(r.tempHigh.value > r.tempLow.value);
  assert.match(r.tempHigh.date, /^\d{4}-\d{2}-\d{2}$/);
  const july = daysIn(list, '2026-07');
  assert.equal(july.length, 31);
  const t = totals(july);
  assert.ok(t.avgHigh > 70 && t.cdd > 0);
  assert.ok(t.rain >= 0);
});

test('DailyStore saves, loads and merges live days', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'vortex-daily-'));
  const a = new DailyStore({ dataDir: dir });
  const now = Date.now();
  a.update(archive(now - 30 * 3600e3, now), tz);
  assert.ok(Object.keys(a.days).length >= 2);
  await a.save();
  const b = new DailyStore({ dataDir: dir });
  await b.load();
  assert.deepEqual(b.days, a.days);
  assert.ok(mergeDays(b.days, {}).length === 0);
  await fs.rm(dir, { recursive: true });
});
