// Daily records: one compact summary per day (midnight to midnight in the
// station's time zone), kept for as long as the station has data. The server
// and the Android app keep them; the dashboard's Month, Year, Records and
// Trends views read them. Pure functions only: no files, no network.
//
// A day looks like (keys kept short, there can be thousands of them):
//   { n: readings, c: 1 if the day is covered from midnight, f/z: first/last reading,
//     th/thT, tl/tlT, ta: temperature high (and when), low, average,
//     fh, fl: feels-like high/low, dh, dl, da: dew point, hh, hl, ha: humidity,
//     bh, bl, ba: pressure, wa: average wind, wh/whT: highest wind, gh/ghT: highest gust,
//     wd: prevailing direction, r: rain, rr: highest rain rate,
//     sh: highest solar radiation, uh: highest UV, ih, il: indoor high/low }

import { summarize } from './daystats.js';
import { startOfDay } from './almanac.js';

const fin = (v) => v !== undefined && v !== null && Number.isFinite(v);
const round = (v, d = 1) => (fin(v) ? Math.round(v * 10 ** d) / 10 ** d : undefined);

const keyFormats = new Map();
/** "YYYY-MM-DD" of time t in time zone tz (the runtime's own if blank). */
export function dayKey(t, tz) {
  const id = tz || '';
  if (!keyFormats.has(id)) keyFormats.set(id, new Intl.DateTimeFormat('en-CA', { timeZone: tz || undefined, year: 'numeric', month: '2-digit', day: '2-digit' }));
  return keyFormats.get(id).format(new Date(t));
}

/** [start, end) of the day containing t. */
export function dayBounds(t, tz) {
  const start = startOfDay(t, tz);
  return [start, startOfDay(start + 30 * 3600e3, tz)];
}

/** Compact day record from a daystats summary. */
export function dayRecord(s) {
  if (!s) return null;
  const d = { n: s.count, c: s.complete ? 1 : 0, f: s.from, z: s.to };
  const put = (hi, lo, avg, key, dec = 1, times = false) => {
    const e = s[key];
    if (!e) return;
    if (hi) { d[hi] = round(e.hi.value, dec); if (times) d[hi + 'T'] = e.hi.at; }
    if (lo) { d[lo] = round(e.lo.value, dec); if (times) d[lo + 'T'] = e.lo.at; }
    if (avg) d[avg] = round(e.avg, dec);
  };
  put('th', 'tl', 'ta', 'tempf', 1, true);
  put('fh', 'fl', null, 'feelsLike');
  put('dh', 'dl', 'da', 'dewPoint');
  put('hh', 'hl', 'ha', 'humidity', 0);
  put('bh', 'bl', 'ba', 'baromrelin', 3);
  put('wh', null, 'wa', 'windspeedmph', 1, true);
  put('gh', null, null, 'windgustmph', 1, true);
  put('sh', null, null, 'solarradiation', 0);
  put('uh', null, null, 'uv', 0);
  put('ih', 'il', null, 'tempinf');
  if (fin(s.dominantDir)) d.wd = s.dominantDir;
  if (s.rain) {
    d.r = round(s.rain.total, 2);
    if (s.rain.maxRate) d.rr = round(s.rain.maxRate.value, 2);
  }
  return d;
}

/** Which of two summaries of the same day to keep: a full day beats a partial one, then the one that reaches later. */
export function better(a, b) {
  if (!a) return b;
  if (!b) return a;
  if (a.c !== b.c) return a.c ? a : b;
  if (!a.c) { const la = a.z - a.f, lb = b.z - b.f; if (la !== lb) return la > lb ? a : b; }
  // Both start near midnight: the one that reaches later (e.g. today, still going), then the denser one.
  if (Math.abs(a.z - b.z) > 2 * 60e3) return a.z > b.z ? a : b;
  return a.n >= b.n ? a : b;
}

/**
 * Summaries of every day that `records` touch. Days the records don't cover
 * from midnight come back marked incomplete (c: 0).
 */
export function summarizeDays(records, tz) {
  const recs = records.filter((r) => fin(r?.dateutc)).sort((a, b) => a.dateutc - b.dateutc);
  const out = {};
  let i = 0;
  while (i < recs.length) {
    const [start, end] = dayBounds(recs[i].dateutc, tz);
    let j = i;
    while (j < recs.length && recs[j].dateutc < end) j++;
    const rec = dayRecord(summarize(recs.slice(i, j), start, end));
    if (rec) out[dayKey(start + 12 * 3600e3, tz)] = rec;
    i = j;
  }
  return out;
}

/** Merges new day summaries into `days` (an object keyed by date); returns the keys that changed. */
export function mergeDays(days, fresh) {
  const changed = [];
  for (const [k, d] of Object.entries(fresh)) {
    const keep = better(days[k], d);
    if (keep !== days[k]) { days[k] = keep; changed.push(k); }
  }
  return changed;
}

// ------------------------------------------------------------ backfill
const DAY = 86400e3;
export const BACKFILL_LIMIT_YEARS = 15;

/**
 * Walks a station's past readings backwards, one page at a time, and turns
 * each finished day into a summary. `fetchPage(endMs)` returns readings
 * before endMs (newest first or any order). `state` ({ cursor, done }) is
 * kept by the caller so the walk picks up where it stopped after a restart.
 *
 *   until: 'end'      keep going until the station has no older data
 *          'known'    stop at the first finished day that was already complete
 * Returns the number of days added or improved.
 */
export async function walkBack({ days, tz, fetchPage, state, until = 'end', pause = () => Promise.resolve(), now = Date.now(), log = () => {}, stopped = () => false }) {
  // Resuming: fetch the day we stopped in again from its end, so it's summarized whole.
  let cursor = state.cursor ? Math.min(now, dayBounds(state.cursor, tz)[1]) : now;
  let buffer = [];
  let added = 0;
  const floor = now - BACKFILL_LIMIT_YEARS * 365 * DAY;
  let emptyPages = 0;
  while (!stopped()) {
    const rows = (await fetchPage(cursor)).filter((r) => fin(r?.dateutc) && r.dateutc < cursor);
    if (!rows.length) {
      // Ambient can skip a gap (station offline for a while): jump back a day and try again a few times.
      flush(-Infinity); // nothing older right before these: they're as complete as they get
      if (++emptyPages > 7 || cursor < floor) {
        if (until === 'end') state.done = true;
        break;
      }
      cursor -= DAY;
      if (until === 'end') state.cursor = cursor;
      await pause();
      continue;
    }
    emptyPages = 0;
    buffer.push(...rows);
    const oldest = Math.min(...rows.map((r) => r.dateutc));
    cursor = oldest;
    // Every day after the one holding the oldest reading so far is now complete.
    const stopHere = flush(oldest);
    if (until === 'end') state.cursor = cursor;
    if (stopHere && until === 'known') break;
    if (cursor < floor) { if (until === 'end') state.done = true; break; }
    await pause();
  }
  return added;

  // Summarize the days that are fully fetched (start >= limit), drop their readings.
  function flush(limit) {
    if (!buffer.length) return false;
    let dayStart = -Infinity;
    if (limit !== -Infinity) { const [s, e] = dayBounds(limit, tz); dayStart = limit === s ? s : e; }
    const ready = buffer.filter((r) => r.dateutc >= dayStart);
    buffer = buffer.filter((r) => r.dateutc < dayStart);
    if (!ready.length) return false;
    const fresh = summarizeDays(ready, tz);
    let sawKnown = false;
    for (const [k, d] of Object.entries(fresh)) {
      const old = days[k];
      if (old?.c && k < dayKey(now - DAY, tz)) sawKnown = true;
      if (better(old, d) !== old) { days[k] = d; added++; }
    }
    if (Object.keys(fresh).length) log(`backfill: ${Object.keys(fresh).sort()[0]}`);
    return sawKnown;
  }
}

// ------------------------------------------------------------ views
/** Days sorted oldest first as [{ date, ...day }]. */
export function dayList(days) {
  return Object.keys(days).sort().map((date) => ({ date, ...days[date] }));
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const monthName = (m) => MONTHS[m - 1];

/** Records over a list of days: highs and lows with the date they happened. */
export function records(list) {
  const out = {};
  const hi = (name, key, timeKey) => {
    for (const d of list) {
      if (!fin(d[key])) continue;
      if (!out[name] || d[key] > out[name].value) out[name] = { value: d[key], date: d.date, at: timeKey ? d[timeKey] : undefined };
    }
  };
  const lo = (name, key, timeKey) => {
    for (const d of list) {
      if (!fin(d[key])) continue;
      if (!out[name] || d[key] < out[name].value) out[name] = { value: d[key], date: d.date, at: timeKey ? d[timeKey] : undefined };
    }
  };
  hi('tempHigh', 'th', 'thT');
  lo('tempLow', 'tl', 'tlT');
  lo('lowestHigh', 'th');
  hi('highestLow', 'tl');
  hi('feelsHigh', 'fh');
  lo('feelsLow', 'fl');
  hi('dewHigh', 'dh');
  lo('dewLow', 'dl');
  hi('humidityHigh', 'hh');
  lo('humidityLow', 'hl');
  hi('pressureHigh', 'bh');
  lo('pressureLow', 'bl');
  hi('windHigh', 'wh', 'whT');
  hi('gustHigh', 'gh', 'ghT');
  hi('rainDay', 'r');
  hi('rainRate', 'rr');
  hi('solarHigh', 'sh');
  hi('uvHigh', 'uh');
  // Range within one day.
  for (const d of list) if (fin(d.th) && fin(d.tl)) {
    const v = round(d.th - d.tl);
    if (!out.tempRange || v > out.tempRange.value) out.tempRange = { value: v, date: d.date };
  }
  // Longest dry and wet spells (days with ≥ 0.01").
  let dry = 0, wet = 0, prev = null;
  for (const d of list) {
    if (!fin(d.r)) { dry = wet = 0; prev = null; continue; }
    const next = prev && dateAdd(prev, 1) === d.date;
    if (d.r >= 0.01) { wet = next ? wet + 1 : 1; dry = 0; } else { dry = next ? dry + 1 : 1; wet = 0; }
    if (dry && (!out.dryStreak || dry > out.dryStreak.value)) out.dryStreak = { value: dry, date: d.date };
    if (wet && (!out.wetStreak || wet > out.wetStreak.value)) out.wetStreak = { value: wet, date: d.date };
    prev = d.date;
  }
  return out;
}

/** Totals and averages over a list of days (a month, a year). */
export function totals(list) {
  const avg = (k) => { const v = list.map((d) => d[k]).filter(fin); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : undefined; };
  const sum = (k) => { const v = list.map((d) => d[k]).filter(fin); return v.length ? v.reduce((a, b) => a + b, 0) : undefined; };
  const count = (f) => list.filter(f).length;
  return {
    days: list.length,
    avgHigh: avg('th'), avgLow: avg('tl'), avgTemp: avg('ta'),
    avgDew: avg('da'), avgHumidity: avg('ha'), avgPressure: avg('ba'), avgWind: avg('wa'),
    rain: sum('r'), rainDays: count((d) => d.r >= 0.01),
    frostDays: count((d) => fin(d.tl) && d.tl <= 32), iceDays: count((d) => fin(d.th) && d.th <= 32),
    hotDays: count((d) => fin(d.th) && d.th >= 90),
    // Degree days from the daily mean (base 65 °F).
    hdd: sum2(list, (d) => Math.max(0, 65 - mean(d))), cdd: sum2(list, (d) => Math.max(0, mean(d) - 65)),
  };
}
const mean = (d) => (fin(d.th) && fin(d.tl) ? (d.th + d.tl) / 2 : d.ta);
function sum2(list, f) { let s = 0, n = 0; for (const d of list) { const m = mean(d); if (fin(m)) { s += f(d); n++; } } return n ? s : undefined; }

/** "YYYY-MM-DD" plus n days. */
export function dateAdd(date, n) {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/** Days of one month ("YYYY-MM") or year ("YYYY"). */
export const daysIn = (list, prefix) => list.filter((d) => d.date.startsWith(prefix));
