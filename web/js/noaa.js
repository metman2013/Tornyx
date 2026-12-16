// NOAA-style climatological summaries: the plain-text monthly and yearly
// reports that Cumulus, WeeWX and Davis WeatherLink write (NOAAMO1226.txt,
// NOAAYR2026.txt). Built from Vortex's daily records (see daily.js for the
// format). Pure functions only: the server writes them to DATA_DIR/reports,
// the dashboard shows them in the Month and Year views.
//
// The layout follows the long-standing NOAA text format (fixed-width columns,
// N/A for missing values) so that website templates which read Cumulus or
// WeeWX reports can read these too.

import { compassDir } from './units.js';

const fin = (v) => v !== undefined && v !== null && Number.isFinite(v);
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const NA = 'N/A';

/** Unit set for a report: 'imperial' (°F, in, mph) or 'metric' (°C, mm, km/h). */
export function noaaUnits(system) {
  const m = system === 'metric';
  return {
    system: m ? 'metric' : 'imperial',
    temp: m ? (f) => (f - 32) * 5 / 9 : (f) => f,
    tempDelta: m ? (f) => f * 5 / 9 : (f) => f,
    rain: m ? (i) => i * 25.4 : (i) => i,
    speed: m ? (v) => v * 1.609344 : (v) => v,
    rainDec: m ? 1 : 2,
    label: m ? { temp: '°C', rain: 'mm', speed: 'km/h' } : { temp: '°F', rain: 'in', speed: 'mph' },
    // Thresholds in the report's own units, as Cumulus and WeeWX print them.
    hot: m ? 30 : 90, cold: m ? 0 : 32, veryCold: m ? -20 : 0,
    rainSteps: m ? [0.2, 2, 20] : [0.01, 0.1, 1],
    base: m ? 18.3 : 65,
  };
}

// ------------------------------------------------------------ formatting
const pad = (s, w) => String(s).padStart(w);
const num = (v, w, d) => pad(fin(v) ? v.toFixed(d) : NA, w);
const int = (v, w) => pad(fin(v) ? String(Math.round(v)) : NA, w);

const clocks = new Map();
/** "HH:MM" of time t in the station's time zone. */
function hhmm(t, tz) {
  if (!fin(t)) return '';
  const id = tz || '';
  if (!clocks.has(id)) clocks.set(id, new Intl.DateTimeFormat('en-GB', { timeZone: tz || undefined, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }));
  return clocks.get(id).format(new Date(t));
}

function dms(v, pos, neg) {
  if (!fin(v)) return NA;
  const a = Math.abs(v);
  const d = Math.floor(a), mf = (a - d) * 60, m = Math.floor(mf), s = Math.round((mf - m) * 60);
  const [mm, ss] = s === 60 ? [m + 1, 0] : [m, s];
  return `${String(d).padStart(pos === 'N' ? 2 : 3, '0')}° ${String(mm).padStart(2, '0')}' ${String(ss).padStart(2, '0')}" ${v < 0 ? neg : pos}`;
}

function header(title, { name, location, latitude, longitude, elevation }) {
  const lines = [`${' '.repeat(Math.max(0, Math.floor((80 - title.length) / 2)))}${title}`, '', ''];
  lines.push(`NAME: ${name || 'Vortex Weather'}${location ? `   CITY: ${location}` : ''}`);
  const elev = elevation ? `ELEV: ${elevation}    ` : '';
  lines.push(`${elev}LAT: ${dms(latitude, 'N', 'S')}    LONG: ${dms(longitude, 'E', 'W')}`, '', '');
  return lines;
}

// ------------------------------------------------------------ day helpers
/** Prevailing direction over several days: wind-weighted vector mean of each day's prevailing direction. */
function prevailing(list) {
  let x = 0, y = 0;
  for (const d of list) {
    if (!fin(d.wd)) continue;
    const w = fin(d.wa) && d.wa > 0 ? d.wa : 0.1;
    x += w * Math.sin(d.wd * Math.PI / 180);
    y += w * Math.cos(d.wd * Math.PI / 180);
  }
  if (!x && !y) return undefined;
  return (Math.atan2(x, y) * 180 / Math.PI + 360) % 360;
}
const dirText = (deg) => (fin(deg) ? compassDir(deg) : NA);
// Daily mean for degree days: the same as the dashboard's (high + low) / 2.
const ddMean = (d) => (fin(d.th) && fin(d.tl) ? (d.th + d.tl) / 2 : d.ta);
const avgOf = (list, f) => { const v = list.map(f).filter(fin); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : undefined; };
const sumOf = (list, f) => { const v = list.map(f).filter(fin); return v.length ? v.reduce((a, b) => a + b, 0) : undefined; };
const gust = (d) => (fin(d.gh) ? d.gh : d.wh);
const gustT = (d) => (fin(d.gh) ? d.ghT : d.whT);

/** Converted per-day values for one day record, in the report's units. */
function dayValues(d, u) {
  const mean = ddMean(d);
  return {
    mean: fin(d.ta) ? u.temp(d.ta) : fin(mean) ? u.temp(mean) : undefined,
    high: fin(d.th) ? u.temp(d.th) : undefined,
    low: fin(d.tl) ? u.temp(d.tl) : undefined,
    hdd: fin(mean) ? u.tempDelta(Math.max(0, 65 - mean)) : undefined,
    cdd: fin(mean) ? u.tempDelta(Math.max(0, mean - 65)) : undefined,
    rain: fin(d.r) ? u.rain(d.r) : undefined,
    wind: fin(d.wa) ? u.speed(d.wa) : undefined,
    gust: fin(gust(d)) ? u.speed(gust(d)) : undefined,
  };
}

/** Month statistics, used by both reports. list: day records with .date, sorted. */
function monthStats(list, u) {
  const v = list.map((d) => ({ d, x: dayValues(d, u) }));
  const best = (key, better) => v.reduce((b, e) => (fin(e.x[key]) && (!b || better(e.x[key], b.x[key])) ? e : b), null);
  const hi = best('high', (a, b) => a > b), lo = best('low', (a, b) => a < b);
  const wet = best('rain', (a, b) => a > b), gu = best('gust', (a, b) => a > b);
  const cnt = (f) => v.filter(f).length;
  const [r1, r2, r3] = u.rainSteps;
  const hasTemp = v.some((e) => fin(e.x.high) || fin(e.x.low) || fin(e.x.mean));
  return {
    hasTemp, hasRain: v.some((e) => fin(e.x.rain)), hasWind: v.some((e) => fin(e.x.wind) || fin(e.x.gust)),
    meanMax: avgOf(v, (e) => e.x.high), meanMin: avgOf(v, (e) => e.x.low), mean: avgOf(v, (e) => e.x.mean),
    hdd: sumOf(v, (e) => e.x.hdd), cdd: sumOf(v, (e) => e.x.cdd),
    hi: hi && { value: hi.x.high, date: hi.d.date }, lo: lo && { value: lo.x.low, date: lo.d.date },
    maxGe: cnt((e) => fin(e.x.high) && e.x.high >= u.hot), maxLe: cnt((e) => fin(e.x.high) && e.x.high <= u.cold),
    minLe: cnt((e) => fin(e.x.low) && e.x.low <= u.cold), minLe2: cnt((e) => fin(e.x.low) && e.x.low <= u.veryCold),
    rain: sumOf(v, (e) => e.x.rain), wet: wet && { value: wet.x.rain, date: wet.d.date },
    rainDays: [r1, r2, r3].map((s) => cnt((e) => fin(e.x.rain) && e.x.rain >= s - 1e-9)),
    wind: avgOf(v, (e) => e.x.wind), gust: gu && { value: gu.x.gust, date: gu.d.date },
    dir: prevailing(list),
  };
}

const dayOf = (date) => Number(date.slice(8, 10));
const sortDays = (days, prefix) => Object.keys(days || {}).filter((k) => k.startsWith(prefix)).sort().map((date) => ({ date, ...days[date] }));
const daysInMonth = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();

// ------------------------------------------------------------ monthly
/**
 * Monthly climatological summary as text.
 * o: { days, year, month (1-12), units: 'imperial'|'metric', tz, name, location, latitude, longitude, elevation }
 */
export function noaaMonth(o) {
  const u = noaaUnits(o.units);
  const { year: y, month: m, tz } = o;
  const prefix = `${y}-${String(m).padStart(2, '0')}`;
  const list = sortDays(o.days, prefix);
  const byDay = new Map(list.map((d) => [dayOf(d.date), d]));
  const L = header(`MONTHLY CLIMATOLOGICAL SUMMARY for ${MON[m - 1].toUpperCase()} ${y}`, o);
  L.push(`${' '.repeat(19)}TEMPERATURE (${u.label.temp}), RAIN (${u.label.rain}), WIND SPEED (${u.label.speed})`, '');
  L.push('                                         HEAT   COOL         AVG');
  L.push('      MEAN                               DEG    DEG          WIND                   DOM');
  L.push('DAY   TEMP   HIGH   TIME    LOW   TIME   DAYS   DAYS   RAIN  SPEED   HIGH   TIME    DIR');
  const rule = '-'.repeat(87);
  L.push(rule);
  const R = u.rainDec;
  for (let day = 1; day <= daysInMonth(y, m); day++) {
    const d = byDay.get(day);
    if (!d) { L.push(pad(day, 3)); continue; }
    const x = dayValues(d, u);
    L.push([
      pad(day, 3), num(x.mean, 6, 1), num(x.high, 6, 1), pad(fin(x.high) ? hhmm(d.thT, tz) : '', 6), num(x.low, 6, 1), pad(fin(x.low) ? hhmm(d.tlT, tz) : '', 6),
      num(x.hdd, 6, 1), num(x.cdd, 6, 1), num(x.rain, 6, R), num(x.wind, 6, 1), num(x.gust, 6, 1), pad(fin(x.gust) ? hhmm(gustT(d), tz) : '', 6), pad(dirText(d.wd), 6),
    ].join(' ').replace(/\s+$/, ''));
  }
  L.push(rule);
  const s = monthStats(list, u);
  const dd = (e) => pad(e ? dayOf(e.date) : '', 6);
  L.push([
    '   ', num(s.mean, 6, 1), num(s.hi?.value, 6, 1), dd(s.hi), num(s.lo?.value, 6, 1), dd(s.lo),
    num(s.hdd, 6, 1), num(s.cdd, 6, 1), num(s.rain, 6, R), num(s.wind, 6, 1), num(s.gust?.value, 6, 1), dd(s.gust), pad(dirText(s.dir), 6),
  ].join(' ').replace(/\s+$/, ''), '');
  const th = (v) => v.toFixed(1).padStart(6);
  L.push(`Max >= ${th(u.hot)}: ${pad(s.maxGe, 3)}`);
  L.push(`Max <= ${th(u.cold)}: ${pad(s.maxLe, 3)}`);
  L.push(`Min <= ${th(u.cold)}: ${pad(s.minLe, 3)}`);
  L.push(`Min <= ${th(u.veryCold)}: ${pad(s.minLe2, 3)}`);
  L.push(`Max Rain: ${s.wet ? `${s.wet.value.toFixed(R)} on day ${dayOf(s.wet.date)}` : NA}`);
  L.push(`Days of Rain: ${s.rainDays[0]} (>= ${u.rainSteps[0]} ${u.label.rain})  ${s.rainDays[1]} (>= ${u.rainSteps[1]} ${u.label.rain})  ${s.rainDays[2]} (>= ${u.rainSteps[2]} ${u.label.rain})`);
  L.push(`Heat Base: ${u.base.toFixed(1)}  Cool Base: ${u.base.toFixed(1)}  Method: (High + Low) / 2`);
  return L.join('\n') + '\n';
}

// ------------------------------------------------------------ yearly
/** Yearly climatological summary as text. o: as noaaMonth, without month. */
export function noaaYear(o) {
  const u = noaaUnits(o.units);
  const y = o.year;
  const all = sortDays(o.days, String(y));
  const months = [];
  for (let m = 1; m <= 12; m++) {
    const list = all.filter((d) => Number(d.date.slice(5, 7)) === m);
    months.push({ m, list, s: list.length ? monthStats(list, u) : null });
  }
  const ys = monthStats(all, u);
  const R = u.rainDec;
  const yrmo = (m) => `${String(y % 100).padStart(2, '0').padStart(3)} ${pad(m, 3)}`;
  const monOf = (e) => (e ? pad(MON[Number(e.date.slice(5, 7)) - 1], 4) : pad('', 4));
  const dOf = (e) => (e ? pad(dayOf(e.date), 4) : pad(NA, 4));

  const L = header(`CLIMATOLOGICAL SUMMARY for year ${y}`, o);
  L.push(`${' '.repeat(39)}TEMPERATURE (${u.label.temp})`, '');
  L.push('                              HEAT    COOL                              MAX    MAX    MIN    MIN');
  L.push('          MEAN   MEAN         DEG     DEG                                >=     <=     <=     <=');
  L.push(` YR  MO   MAX    MIN    MEAN  DAYS    DAYS      HI  DAY     LOW  DAY ${[u.hot, u.cold, u.cold, u.veryCold].map((v) => pad(v, 6)).join(' ')}`);
  let rule = '-'.repeat(96);
  L.push(rule);
  for (const { m, s } of months) {
    if (!s?.hasTemp) { L.push(yrmo(m)); continue; }
    L.push(`${yrmo(m)} ${num(s.meanMax, 6, 1)} ${num(s.meanMin, 6, 1)} ${num(s.mean, 6, 1)} ${num(s.hdd, 6, 1)} ${num(s.cdd, 6, 1)}  ${num(s.hi?.value, 6, 1)} ${dOf(s.hi)}  ${num(s.lo?.value, 6, 1)} ${dOf(s.lo)} ${int(s.maxGe, 6)} ${int(s.maxLe, 6)} ${int(s.minLe, 6)} ${int(s.minLe2, 6)}`);
  }
  if (ys.hasTemp) {
    L.push(rule);
    L.push(`        ${num(ys.meanMax, 6, 1)} ${num(ys.meanMin, 6, 1)} ${num(ys.mean, 6, 1)} ${num(ys.hdd, 6, 1)} ${num(ys.cdd, 6, 1)}  ${num(ys.hi?.value, 6, 1)} ${monOf(ys.hi)}  ${num(ys.lo?.value, 6, 1)} ${monOf(ys.lo)} ${int(ys.maxGe, 6)} ${int(ys.maxLe, 6)} ${int(ys.minLe, 6)} ${int(ys.minLe2, 6)}`);
  }

  L.push('', '', `${' '.repeat(18)}PRECIPITATION (${u.label.rain})`, '');
  L.push('                  MAX         ---DAYS OF RAIN---');
  L.push('                  OBS.               OVER');
  L.push(` YR  MO  TOTAL    DAY  DATE ${u.rainSteps.map((v) => num(v, 6, 2)).join(' ')}`);
  rule = '-'.repeat(48);
  L.push(rule);
  for (const { m, s } of months) {
    if (!s?.hasRain) { L.push(yrmo(m)); continue; }
    L.push(`${yrmo(m)} ${num(s.rain, 6, R)} ${num(s.wet?.value, 6, R)}  ${dOf(s.wet)} ${s.rainDays.map((n) => int(n, 6)).join(' ')}`);
  }
  if (ys.hasRain) {
    L.push(rule);
    L.push(`        ${num(ys.rain, 6, R)} ${num(ys.wet?.value, 6, R)}  ${monOf(ys.wet)} ${ys.rainDays.map((n) => int(n, 6)).join(' ')}`);
  }

  L.push('', '', `${' '.repeat(11)}WIND SPEED (${u.label.speed})`, '');
  L.push('                                DOM');
  L.push(' YR  MO    AVG     HI   DATE    DIR');
  rule = '-'.repeat(35);
  L.push(rule);
  for (const { m, s } of months) {
    if (!s?.hasWind) { L.push(yrmo(m)); continue; }
    L.push(`${yrmo(m)} ${num(s.wind, 6, 1)} ${num(s.gust?.value, 6, 1)}   ${dOf(s.gust)} ${pad(dirText(s.dir), 6)}`);
  }
  if (ys.hasWind) {
    L.push(rule);
    L.push(`        ${num(ys.wind, 6, 1)} ${num(ys.gust?.value, 6, 1)}   ${monOf(ys.gust)} ${pad(dirText(ys.dir), 6)}`);
  }
  return L.join('\n') + '\n';
}

// ------------------------------------------------------------ files
/** Cumulus's file names: NOAAMO1226.txt (month, MMYY) and NOAAYR2026.txt. */
export const monthFile = (y, m) => `NOAAMO${String(m).padStart(2, '0')}${String(y % 100).padStart(2, '0')}.txt`;
export const yearFile = (y) => `NOAAYR${y}.txt`;

/** Months ("YYYY-MM") and years that have at least one day on record, oldest first. */
export function reportPeriods(days) {
  const keys = Object.keys(days || {}).filter((k) => /^\d{4}-\d{2}-\d{2}$/.test(k));
  return {
    months: [...new Set(keys.map((k) => k.slice(0, 7)))].sort(),
    years: [...new Set(keys.map((k) => k.slice(0, 4)))].sort(),
  };
}

/** Every report as { file: text }. o: as noaaMonth, without year/month. */
export function allReports(o) {
  const out = {};
  const { months, years } = reportPeriods(o.days);
  for (const ym of months) {
    const [y, m] = ym.split('-').map(Number);
    out[monthFile(y, m)] = noaaMonth({ ...o, year: y, month: m });
  }
  for (const y of years) out[yearFile(Number(y))] = noaaYear({ ...o, year: Number(y) });
  return out;
}
