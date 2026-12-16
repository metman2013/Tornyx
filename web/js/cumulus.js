// Import history from Cumulus (Cumulus 1 and Cumulus MX) into Tornyx's daily
// records. Pure functions: the desktop app, the server and the settings page
// in a browser all use them.
//
// Cumulus keeps, in its data folder:
//   MMMyylog.txt   one file a month, a line per logging interval:
//                  date, time, temp, humidity, dew point, wind avg, gust,
//                  bearing, rain rate, rain today, pressure, rain counter,
//                  inside temp, inside humidity, latest gust, wind chill,
//                  heat index, UV, solar, ET, annual ET, apparent temp,
//                  max solar, sunshine hours, bearing, RG-11 rain,
//                  rain since midnight (layout as in WeeWX's Cumulus importer)
//   dayfile.txt    a line per day: the day's highs and lows, measured by
//                  Cumulus at full resolution (not every logging interval)
// The units are Cumulus's settings (Cumulus.ini), the dates are dd/mm/yy in
// the PC's local time, and the separators follow the PC's regional settings
// (";" between fields where "," is the decimal point).

import { summarizeDays, mergeDays, dayKey } from './daily.js';

const fin = (v) => v !== undefined && v !== null && Number.isFinite(v);
const round = (v, d = 1) => (fin(v) ? Math.round(v * 10 ** d) / 10 ** d : undefined);

export const UNIT_CHOICES = {
  temp: { C: '°C', F: '°F' },
  wind: { ms: 'm/s', mph: 'mph', kmh: 'km/h', kn: 'knots' },
  pressure: { hPa: 'hPa / mb', inHg: 'inHg', kPa: 'kPa' },
  rain: { mm: 'mm', in: 'inches' },
};
const TO_F = { C: (v) => v * 9 / 5 + 32, F: (v) => v };
const TO_MPH = { ms: (v) => v * 2.236936, mph: (v) => v, kmh: (v) => v / 1.609344, kn: (v) => v * 1.150779 };
const TO_INHG = { hPa: (v) => v / 33.8639, inHg: (v) => v, kPa: (v) => v / 3.38639 };
const TO_IN = { mm: (v) => v / 25.4, in: (v) => v };

/** Units from Cumulus.ini ([Station] TempUnit, WindUnit, PressureUnit, RainUnit). */
export function unitsFromIni(text) {
  const get = (k) => { const m = new RegExp(`^\\s*${k}\\s*=\\s*(\\d+)`, 'mi').exec(text || ''); return m ? Number(m[1]) : undefined; };
  const u = {};
  const t = get('TempUnit'), w = get('WindUnit'), p = get('PressureUnit'), r = get('RainUnit');
  if (t !== undefined) u.temp = t === 1 ? 'F' : 'C';
  if (w !== undefined) u.wind = ['ms', 'mph', 'kmh', 'kn'][w];
  if (p !== undefined) u.pressure = p === 2 ? 'inHg' : p === 3 ? 'kPa' : 'hPa';
  if (r !== undefined) u.rain = r === 1 ? 'in' : 'mm';
  for (const k of Object.keys(u)) if (!u[k]) delete u[k];
  return u;
}

/** Splits a Cumulus line into numbers/strings, whatever the regional separators. */
export function splitLine(line) {
  const semi = line.includes(';');
  return line.trim().split(semi ? ';' : ',').map((f) => f.trim()).map((f) => (semi ? f.replace(',', '.') : f));
}
const num = (f) => (f === undefined || f === '' || f === '-' ? undefined : (Number.isFinite(Number(f)) ? Number(f) : undefined));

/** dd/mm/yy (any separator) -> [year, month, day]. */
export function parseDate(s) {
  const m = /^(\d{1,2})\D(\d{1,2})\D(\d{2}|\d{4})$/.exec(String(s || '').trim());
  if (!m) return null;
  const y = Number(m[3]) < 100 ? 2000 + Number(m[3]) : Number(m[3]);
  const mo = Number(m[2]), d = Number(m[1]);
  return mo >= 1 && mo <= 12 && d >= 1 && d <= 31 ? [y, mo, d] : null;
}

// Local wall-clock time in tz -> UTC ms. Offsets are cached per hour.
export function localClock(tz) {
  const fmt = tz ? new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' }) : null;
  const cache = new Map();
  const offset = (t) => {
    const h = Math.floor(t / 3600e3);
    if (!cache.has(h)) {
      if (!fmt) cache.set(h, -new Date(h * 3600e3).getTimezoneOffset() * 60e3);
      else {
        const p = Object.fromEntries(fmt.formatToParts(new Date(h * 3600e3)).map((x) => [x.type, x.value]));
        cache.set(h, Date.UTC(p.year, p.month - 1, p.day, p.hour % 24, p.minute) - h * 3600e3);
      }
    }
    return cache.get(h);
  };
  return (y, mo, d, hh = 0, mm = 0) => {
    const wall = Date.UTC(y, mo - 1, d, hh, mm);
    let t = wall - offset(wall);
    t = wall - offset(t); // across a daylight-saving change
    return t;
  };
}
const hhmm = (s) => { const m = /^(\d{1,2})[:.](\d{2})/.exec(String(s || '')); return m ? [Number(m[1]), Number(m[2])] : null; };

/** Readings (Tornyx field names, imperial) from one monthly log file. */
export function parseMonthlyLog(text, units, tz, clock = localClock(tz)) {
  const T = TO_F[units.temp], W = TO_MPH[units.wind], P = TO_INHG[units.pressure], R = TO_IN[units.rain];
  const out = [];
  for (const line of String(text).split(/\r?\n/)) {
    if (!line.trim()) continue;
    const f = splitLine(line);
    const date = parseDate(f[0]), time = hhmm(f[1]);
    if (!date || !time) continue;
    const v = (i, conv) => { const n = num(f[i]); return fin(n) ? conv(n) : undefined; };
    const tempf = v(2, T), heat = v(16, T), chill = v(15, T);
    const r = {
      dateutc: clock(...date, ...time),
      tempf, humidity: num(f[3]), dewPoint: v(4, T),
      windspeedmph: v(5, W), windgustmph: v(6, W), winddir: num(f[7]),
      hourlyrainin: v(8, R), baromrelin: v(10, P),
      tempinf: v(12, T), humidityin: num(f[13]),
      uv: num(f[17]), solarradiation: num(f[18]),
      // rain since midnight (newer versions), else rain in Cumulus's rain day
      _rain: fin(num(f[26])) ? v(26, R) : v(9, R),
    };
    r.feelsLike = fin(heat) && fin(tempf) && heat > tempf + 0.5 ? heat : fin(chill) && fin(tempf) && chill < tempf - 0.5 ? chill : tempf;
    for (const k of Object.keys(r)) if (!fin(r[k])) delete r[k];
    if (Object.keys(r).length > 2) out.push(r);
  }
  out.sort((a, b) => a.dateutc - b.dateutc);
  // Rain: Cumulus's daily total may reset at 9 am; make Tornyx's own, reset at local midnight.
  let day = '', total = 0, prev = null;
  for (const r of out) {
    const k = dayKey(r.dateutc, tz);
    if (k !== day) { day = k; total = 0; }
    if (fin(r._rain)) {
      if (prev !== null) total += r._rain >= prev ? r._rain - prev : r._rain;
      prev = r._rain;
    }
    r.dailyrainin = Math.round(total * 1000) / 1000;
    delete r._rain;
  }
  return out;
}

/**
 * Highs and lows per day from dayfile.txt, keyed YYYY-MM-DD, in the
 * daily-record format (see daily.js).
 */
export function parseDayfile(text, units, tz, clock = localClock(tz)) {
  const T = TO_F[units.temp], W = TO_MPH[units.wind], P = TO_INHG[units.pressure], R = TO_IN[units.rain];
  const days = {};
  for (const line of String(text).split(/\r?\n/)) {
    const f = splitLine(line);
    const date = parseDate(f[0]);
    if (!date || f.length < 15) continue;
    const v = (i, conv = (x) => x) => { const n = num(f[i]); return fin(n) ? conv(n) : undefined; };
    const at = (i) => { const t = hhmm(f[i]); return t ? clock(...date, ...t) : undefined; };
    const d = {
      th: round(v(6, T)), thT: at(7), tl: round(v(4, T)), tlT: at(5), ta: round(v(15, T)),
      gh: round(v(1, W)), ghT: at(3), wh: round(v(17, W)), whT: at(18),
      bh: round(v(10, P), 3), bl: round(v(8, P), 3),
      r: round(v(14, R), 2), rr: round(v(12, R), 2),
      hl: v(19), hh: v(21),
      dh: round(v(35, T)), dl: round(v(37, T)),
      wd: v(39), sh: v(42), uh: round(v(44), 0),
    };
    for (const k of Object.keys(d)) if (!fin(d[k])) delete d[k];
    days[`${date[0]}-${String(date[1]).padStart(2, '0')}-${String(date[2]).padStart(2, '0')}`] = d;
  }
  return days;
}

// A dayfile line that makes sense (catches a different column layout).
const sane = (d) => fin(d.th) && fin(d.tl) && d.th >= d.tl && d.th < 140 && d.tl > -80
  && (!fin(d.bh) || (d.bh > 25 && d.bh < 33)) && (!fin(d.r) || (d.r >= 0 && d.r < 40)) && (!fin(d.gh) || (d.gh >= 0 && d.gh < 250));

function checkUnits(units) {
  for (const k of ['temp', 'wind', 'pressure', 'rain']) if (!UNIT_CHOICES[k][units?.[k]]) throw new Error(`choose the ${k} unit Cumulus used`);
}

/** Adds one monthly log's days to `days`; returns how many readings it had. */
export function addMonthlyLog(days, text, units, tz, clock = localClock(tz)) {
  checkUnits(units);
  const recs = parseMonthlyLog(text, units, tz, clock);
  mergeDays(days, summarizeDays(recs, tz));
  return recs.length;
}

/**
 * Puts dayfile.txt's highs and lows over the days from the logs (Cumulus
 * samples far more often than it logs) and adds days whose logs are gone.
 * Checks the columns first: if they don't match what the logs say, the
 * dayfile isn't used. Returns { used, added }.
 */
export function applyDayfile(days, text, units, tz, clock = localClock(tz)) {
  checkUnits(units);
  const df = parseDayfile(text, units, tz, clock);
  const entries = Object.entries(df).filter(([, d]) => sane(d));
  const both = entries.filter(([k]) => days[k] && fin(days[k].th));
  const agree = both.filter(([k, d]) => Math.abs(days[k].th - d.th) < 6 && Math.abs(days[k].tl - d.tl) < 6).length;
  const used = entries.length > 0 && (both.length < 10 ? entries.length >= Object.keys(df).length * 0.9 : agree >= both.length * 0.8);
  let added = 0;
  if (used) {
    for (const [k, d] of entries) {
      if (days[k]) Object.assign(days[k], d);
      else {
        const [y, m, dd] = k.split('-').map(Number);
        days[k] = { n: 0, c: 1, f: clock(y, m, dd), z: clock(y, m, dd, 23, 59), ...d };
        added++;
      }
    }
  }
  return { used, added };
}

/**
 * Daily records from Cumulus files.
 *   logs:    texts of the monthly log files
 *   dayfile: text of dayfile.txt (optional)
 *   units:   { temp, wind, pressure, rain } (see UNIT_CHOICES)
 *   tz:      the station's time zone
 * Returns { days, stats } where days is keyed YYYY-MM-DD.
 */
export function importCumulus({ logs = [], dayfile = '', units, tz, onProgress = () => {} }) {
  checkUnits(units);
  const clock = localClock(tz);
  const days = {};
  let readings = 0;
  logs.forEach((text, i) => { readings += addMonthlyLog(days, text, units, tz, clock); onProgress(i + 1, logs.length); });
  const fromLogs = Object.keys(days).length;
  const df = dayfile ? applyDayfile(days, dayfile, units, tz, clock) : { used: false, added: 0 };
  return { days: finish(days), stats: { ...summaryOf(days), fromLogs, fromDayfile: df.added, readings, usedDayfile: df.used } };
}

/** Marks the days as imported. */
export function finish(days) { for (const d of Object.values(days)) d.src = 'cumulus'; return days; }
/** Count and date range. */
export function summaryOf(days) { const k = Object.keys(days).sort(); return { days: k.length, first: k[0] || null, last: k[k.length - 1] || null }; }

/** Guesses for units Cumulus.ini didn't give, from the log lines. */
export function guessUnits(logText) {
  const lines = String(logText || '').split(/\r?\n/).filter((l) => l.trim()).slice(0, 2000).map(splitLine);
  const col = (i) => lines.map((f) => num(f[i])).filter(fin);
  const press = col(10), temp = col(2);
  const u = {};
  const pm = press.length ? press.reduce((a, b) => a + b) / press.length : NaN;
  if (pm > 800) u.pressure = 'hPa'; else if (pm > 80) u.pressure = 'kPa'; else if (pm > 20) u.pressure = 'inHg';
  if (temp.length) u.temp = Math.max(...temp) > 55 || (u.pressure === 'inHg' && Math.max(...temp) > 40) ? 'F' : 'C';
  if (u.pressure === 'inHg') { u.rain = 'in'; u.wind = 'mph'; }
  return u;
}

/** Monthly log file names (Jan24log.txt, ...), as opposed to the other files in the folder. */
export const isMonthlyLog = (name) => /^[^\d\\/]{3}\d{2}log\.txt$/i.test(String(name).split(/[\\/]/).pop());
