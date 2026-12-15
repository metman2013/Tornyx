// Summaries of one day of readings (midnight to midnight in the station's
// time zone): highs and lows with their times, averages, rain totals.

const fin = (v) => v !== undefined && v !== null && Number.isFinite(v);

/** Records with dateutc in [start, end), sorted. */
export function slice(history, start, end) {
  return history.filter((r) => r.dateutc >= start && r.dateutc < end).sort((a, b) => a.dateutc - b.dateutc);
}

function extremes(recs, key) {
  let hi = null, lo = null, sum = 0, n = 0;
  for (const r of recs) {
    const v = r[key];
    if (!fin(v)) continue;
    if (!hi || v > hi.value) hi = { value: v, at: r.dateutc };
    if (!lo || v < lo.value) lo = { value: v, at: r.dateutc };
    sum += v; n++;
  }
  return n ? { hi, lo, avg: sum / n, first: recs.find((r) => fin(r[key]))?.[key], last: [...recs].reverse().find((r) => fin(r[key]))?.[key] } : null;
}

/** Rain that fell between the records, from the station's daily total (which resets at midnight). */
export function rainBetween(recs) {
  let total = 0, prev = null, lastWet = null;
  for (const r of recs) {
    const v = r.dailyrainin;
    if (!fin(v)) continue;
    if (prev !== null) {
      const inc = v >= prev ? v - prev : v; // a drop means the counter reset
      if (inc > 0.0001) { total += inc; lastWet = r.dateutc; }
    }
    prev = v;
  }
  return { total, lastWet };
}

// Most common wind direction (eight compass points), weighted by speed.
function dominantDir(recs) {
  const bins = new Array(8).fill(0);
  for (const r of recs) if (fin(r.winddir) && fin(r.windspeedmph) && r.windspeedmph > 0) bins[Math.round(r.winddir / 45) % 8] += r.windspeedmph;
  const max = Math.max(...bins);
  return max > 0 ? bins.indexOf(max) * 45 : null;
}

/**
 * Summary of [start, end). `complete` is false when the readings don't
 * reach back to the start of the day (e.g. Vortex was started mid-day).
 */
export function summarize(history, start, end) {
  const recs = slice(history, start, end);
  if (!recs.length) return null;
  const out = {
    start, end, count: recs.length,
    from: recs[0].dateutc, to: recs[recs.length - 1].dateutc,
    complete: recs[0].dateutc - start < 30 * 60e3,
  };
  for (const k of ['tempf', 'feelsLike', 'dewPoint', 'humidity', 'baromrelin', 'windspeedmph', 'windgustmph', 'solarradiation', 'uv', 'tempinf', 'humidityin', 'hourlyrainin', 'pm25']) {
    const e = extremes(recs, k);
    if (e) out[k] = e;
  }
  out.dominantDir = dominantDir(recs);
  // Rain: the station's daily total at the end of the day, if it has one;
  // otherwise what the increments add up to.
  const dr = extremes(recs, 'dailyrainin');
  if (dr) {
    const { total, lastWet } = rainBetween(recs);
    out.rain = { total: out.complete ? Math.max(dr.hi.value, total) : total, lastWet, maxRate: out.hourlyrainin?.hi || null };
  }
  return out;
}

/** Rain in the last `ms` before now, from history plus the latest reading. */
export function recentRain(history, current, ms, now = Date.now()) {
  const recs = slice(history, now - ms - 5 * 60e3, now + 1);
  if (current?.dateutc && (!recs.length || current.dateutc > recs[recs.length - 1].dateutc)) recs.push(current);
  const inWindow = recs.filter((r) => r.dateutc >= now - ms);
  const before = recs.filter((r) => r.dateutc < now - ms).pop();
  return rainBetween(before ? [before, ...inWindow] : inWindow);
}
