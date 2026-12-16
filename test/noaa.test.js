import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { noaaMonth, noaaYear, monthFile, yearFile, reportPeriods, allReports } from '../web/js/noaa.js';
import { ReportWriter } from '../server/lib/reports.js';

const tz = 'America/Chicago';
const at = (date, hh, mm = 0) => new Date(`${date}T${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:00-06:00`).getTime();

// Three days in January, one in March.
const days = {
  '2026-01-01': { n: 288, c: 1, f: at('2026-01-01', 0), z: at('2026-01-01', 23, 55), th: 40, thT: at('2026-01-01', 14, 5), tl: 20, tlT: at('2026-01-01', 6, 30), ta: 29, r: 0, wa: 5, wh: 12, gh: 25, ghT: at('2026-01-01', 13, 10), wd: 315 },
  '2026-01-02': { n: 288, c: 1, f: at('2026-01-02', 0), z: at('2026-01-02', 23, 55), th: 95, thT: at('2026-01-02', 15, 0), tl: -2, tlT: at('2026-01-02', 5, 0), ta: 45, r: 1.25, wa: 3, gh: 18, ghT: at('2026-01-02', 9, 0), wd: 300 },
  '2026-01-04': { n: 100, c: 0, f: at('2026-01-04', 12), z: at('2026-01-04', 20), th: 30, thT: at('2026-01-04', 13, 0), tl: 28, tlT: at('2026-01-04', 20, 0), ta: 29, r: 0.05, wa: 8, gh: 30, ghT: at('2026-01-04', 16, 45), wd: 330 },
  '2026-03-10': { n: 288, c: 1, f: at('2026-03-10', 0), z: at('2026-03-10', 23, 55), th: 60, thT: at('2026-03-10', 15, 0), tl: 40, tlT: at('2026-03-10', 6, 0), ta: 50, r: 0, wa: 6, gh: 22, ghT: at('2026-03-10', 14, 0), wd: 180 },
};
const meta = { days, tz, name: 'Test Station', location: 'Warrensburg', latitude: 38.76, longitude: -93.74 };
const row = (text, day) => text.split('\n').find((l) => new RegExp(`^ {0,2}${day} `).test(l) || l.trim() === String(day));

test('file names match Cumulus', () => {
  assert.equal(monthFile(2026, 1), 'NOAAMO0126.txt');
  assert.equal(monthFile(2026, 12), 'NOAAMO1226.txt');
  assert.equal(yearFile(2026), 'NOAAYR2026.txt');
});

test('monthly report: one row per day, values, times in the station time zone', () => {
  const t = noaaMonth({ ...meta, year: 2026, month: 1 });
  assert.match(t, /MONTHLY CLIMATOLOGICAL SUMMARY for JAN 2026/);
  assert.match(t, /NAME: Test Station {3}CITY: Warrensburg/);
  assert.match(t, /LAT: 38° 45' 36" N {4}LONG: 093° 44' 24" W/);
  assert.match(t, /TEMPERATURE \(°F\), RAIN \(in\), WIND SPEED \(mph\)/);
  const r1 = row(t, 1).trim().split(/\s+/);
  // day mean high time low time hdd cdd rain wind gust time dir
  assert.deepEqual(r1, ['1', '29.0', '40.0', '14:05', '20.0', '06:30', '35.0', '0.0', '0.00', '5.0', '25.0', '13:10', 'NW']);
  const r2 = row(t, 2).trim().split(/\s+/);
  assert.equal(r2[2], '95.0');
  assert.equal(r2[4], '-2.0');
  assert.equal(r2[8], '1.25');
  assert.equal(row(t, 3).trim(), '3'); // no record: just the day number
  assert.equal(t.split('\n').filter((l) => /^ {0,2}\d{1,2}( |$)/.test(l)).length, 31);
  // Summary line: mean of means, extremes with their day, totals.
  const lines = t.split('\n');
  const sum = lines[lines.findLastIndex((l) => /^-+$/.test(l)) + 1].trim().split(/\s+/);
  assert.equal(sum[0], (Math.round((29 + 45 + 29) / 3 * 10) / 10).toFixed(1));
  assert.deepEqual(sum.slice(1, 5), ['95.0', '2', '-2.0', '2']);
  assert.equal(sum[7], '1.30');
  assert.deepEqual(sum.slice(9, 11), ['30.0', '4']);
  assert.match(t, /Max >= {3}90\.0: {3}1/);
  assert.match(t, /Max <= {3}32\.0: {3}1/);
  assert.match(t, /Min <= {3}32\.0: {3}3/);
  assert.match(t, /Min <= {4}0\.0: {3}1/);
  assert.match(t, /Max Rain: 1\.25 on day 2/);
  assert.match(t, /Days of Rain: 2 \(>= 0\.01 in\) {2}1 \(>= 0\.1 in\) {2}1 \(>= 1 in\)/);
});

test('monthly report in metric units', () => {
  const t = noaaMonth({ ...meta, units: 'metric', year: 2026, month: 1 });
  assert.match(t, /TEMPERATURE \(°C\), RAIN \(mm\), WIND SPEED \(km\/h\)/);
  const r2 = row(t, 2).trim().split(/\s+/);
  assert.equal(r2[2], '35.0'); // 95 °F
  assert.equal(r2[8], '31.8'); // 1.25 in
  assert.match(t, /Heat Base: 18\.3/);
});

test('yearly report: a line per month, totals, the month of each extreme', () => {
  const t = noaaYear({ ...meta, year: 2026 });
  assert.match(t, /CLIMATOLOGICAL SUMMARY for year 2026/);
  const jan = t.split('\n').filter((l) => /^ 26 {3}1 /.test(l));
  assert.equal(jan.length, 3); // temperature, rain, wind sections
  assert.deepEqual(jan[1].trim().split(/\s+/), ['26', '1', '1.30', '1.25', '2', '2', '1', '1']);
  assert.ok(t.split('\n').some((l) => l.trim().split(/\s+/).join(' ') === '26 2')); // February: no data
  assert.match(t, / 95\.0 {2}Jan /);
  assert.match(t, /30\.0 {4}Jan/);
});

test('reportPeriods and allReports cover every month and year on record', () => {
  assert.deepEqual(reportPeriods(days), { months: ['2026-01', '2026-03'], years: ['2026'] });
  assert.deepEqual(Object.keys(allReports(meta)).sort(), ['NOAAMO0126.txt', 'NOAAMO0326.txt', 'NOAAYR2026.txt']);
});

test('ReportWriter writes changed reports only and refuses other names', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'vortex-noaa-'));
  try {
    const w = new ReportWriter({ dataDir: dir });
    assert.equal(await w.update(meta), 3);
    assert.equal(await w.update(meta), 0);
    const text = await fs.readFile(path.join(dir, 'reports', 'NOAAMO0126.txt'), 'utf8');
    assert.match(text, /JAN 2026/);
    // A fresh writer (a restart) leaves identical files alone.
    assert.equal(await new ReportWriter({ dataDir: dir }).update(meta), 0);
    const more = { ...meta, days: { ...days, '2026-03-11': { ...days['2026-03-10'] } } };
    assert.equal(await w.update(more), 2); // March and the year
    assert.equal(w.file('../daily.json'), null);
    assert.equal(w.file('NOAAMO0126.txt'), path.join(dir, 'reports', 'NOAAMO0126.txt'));
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
