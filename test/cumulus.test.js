import test from 'node:test';
import assert from 'node:assert/strict';
import { importCumulus, parseMonthlyLog, parseDayfile, unitsFromIni, guessUnits, splitLine, isMonthlyLog } from '../web/js/cumulus.js';

const tz = 'Europe/London';
const metric = { temp: 'C', wind: 'kmh', pressure: 'hPa', rain: 'mm' };
const pad = (n) => String(n).padStart(2, '0');

// Two days of 10-minute lines, regional format with ";" and decimal commas.
// Rain: 5 mm falls 07:00-08:00 on day 1; Cumulus's "rain today" resets at 9 am.
function monthlyLog() {
  const lines = [];
  for (let day = 1; day <= 2; day++) for (let m = 0; m < 1440; m += 10) {
    const hh = Math.floor(m / 60), mm = m % 60;
    const t = 10 + 6 * Math.sin((m / 1440 - 0.375) * 2 * Math.PI); // 4..16 °C, peak 15:00
    const rainSince9 = day === 1 && hh >= 8 && hh < 9 ? 5 : day === 1 && hh === 7 ? (mm / 60) * 5 : 0;
    const f = [`${pad(day)}/03/24`, `${pad(hh)}:${pad(mm)}`, t.toFixed(1), 80, (t - 3).toFixed(1), 10, 20, 225, 0, rainSince9.toFixed(1), 1013.2, 0, 20, 45, 18, t.toFixed(1), t.toFixed(1), 1, 200, 0, 0, t.toFixed(1)];
    lines.push(f.map((x) => String(x).replace('.', ',')).join(';'));
  }
  return lines.join('\r\n');
}

test('separators, dates and units', () => {
  assert.deepEqual(splitLine('01/03/24;12:00;10,5;80'), ['01/03/24', '12:00', '10.5', '80']);
  assert.deepEqual(splitLine('01/03/24,12:00,10.5,80'), ['01/03/24', '12:00', '10.5', '80']);
  assert.deepEqual(unitsFromIni('[Station]\r\nTempUnit=1\r\nWindUnit=1\r\nPressureUnit=2\r\nRainUnit=1\r\n'), { temp: 'F', wind: 'mph', pressure: 'inHg', rain: 'in' });
  assert.deepEqual(unitsFromIni('TempUnit=0\nWindUnit=2\nPressureUnit=1\nRainUnit=0'), metric);
  assert.equal(guessUnits(monthlyLog()).pressure, 'hPa');
  assert.equal(guessUnits(monthlyLog()).temp, 'C');
  assert.ok(isMonthlyLog('Mar24log.txt') && isMonthlyLog('C:\\Cumulus\\data\\Jan05log.txt') && !isMonthlyLog('dayfile.txt') && !isMonthlyLog('ExtraLogMar24.txt'));
});

test('monthly log -> readings in imperial, local time, rain reset at midnight', () => {
  const recs = parseMonthlyLog(monthlyLog(), metric, tz);
  assert.equal(recs.length, 288);
  const noon = recs.find((r) => r.dateutc === Date.UTC(2024, 2, 1, 12, 0));
  assert.ok(noon);
  assert.ok(Math.abs(noon.baromrelin - 29.92) < 0.01);
  assert.ok(Math.abs(noon.windspeedmph - 6.21) < 0.01);
  // after 9 am Cumulus's counter drops to 0, ours keeps the day's 5 mm
  const evening = recs.find((r) => r.dateutc === Date.UTC(2024, 2, 1, 20, 0));
  assert.ok(Math.abs(evening.dailyrainin - 5 / 25.4) < 0.001);
  const nextDay = recs.find((r) => r.dateutc === Date.UTC(2024, 2, 2, 12, 0));
  assert.equal(nextDay.dailyrainin, 0);
});

test('import: days from logs, highs from dayfile, dayfile-only days', () => {
  const dayfile = [
    // date;gust;bearing;time;min;time;max;time;minP;time;maxP;time;maxRate;time;rain;avg;windrun;hiAvg;time;loH;time;hiH;time
    '01/03/24;45,0;230;14:22;3,8;04:10;16,4;15:05;1010,1;03:00;1015,0;22:00;12,0;07:30;5,0;10,1;200;25,0;14:20;60;15:00;95;05:00',
    '02/03/24;30,0;200;11:00;4,0;05:00;16,0;15:00;1012,0;03:00;1014,0;22:00;0,0;00:00;0,0;10,0;150;20,0;11:00;62;15:00;90;05:00',
    '15/02/24;50,0;180;10:00;-2,0;06:00;8,0;14:00;990,0;03:00;1001,0;22:00;3,0;09:00;7,6;3,0;300;30,0;10:00;70;14:00;99;06:00',
  ].join('\n');
  const { days, stats } = importCumulus({ logs: [monthlyLog()], dayfile, units: metric, tz });
  assert.equal(stats.fromLogs, 2);
  assert.equal(stats.fromDayfile, 1);
  assert.ok(stats.usedDayfile);
  const d1 = days['2024-03-01'];
  assert.equal(d1.c, 1);
  assert.equal(d1.th, 61.5);               // 16.4 °C from dayfile, not the logged 16.0
  assert.equal(d1.thT, Date.UTC(2024, 2, 1, 15, 5));
  assert.equal(d1.gh, 28);                 // 45 km/h
  assert.equal(d1.r, 0.2);                 // 5 mm
  assert.equal(d1.src, 'cumulus');
  const feb = days['2024-02-15'];
  assert.equal(feb.c, 1);
  assert.equal(feb.tl, 28.4);
  assert.equal(feb.r, 0.3);
  assert.throws(() => importCumulus({ logs: [], units: { temp: 'C' }, tz }), /wind unit/);
});

test('a dayfile with a different layout is ignored', () => {
  const bad = ['01/03/24;1;2;3;4;5;6;7;8;9;10;11;12;13;14;15', '02/03/24;1;2;3;4;5;6;7;8;9;10;11;12;13;14;15'].join('\n');
  const { stats, days } = importCumulus({ logs: [monthlyLog()], dayfile: bad, units: metric, tz });
  assert.equal(stats.usedDayfile, false);
  assert.ok(days['2024-03-01'].th > 60 && days['2024-03-01'].th < 61);
  assert.deepEqual(Object.keys(parseDayfile('garbage\n', metric, tz)), []);
});
