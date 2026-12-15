// Almanac: dawn, sunrise, solar noon, sunset, dusk, day length, and the moon's
// rise, set, phase and illumination for the station's location and time zone.
// Moon formulas: low-precision lunar theory as popularised by SunCalc
// (Vladimir Agafonkin, BSD-2); accurate to a few minutes, plenty for a dashboard.

import { sunTimes } from './sun.js';

const rad = Math.PI / 180;
const DAY = 86400e3;
const HOUR = 3600e3;
const OBLIQUITY = rad * 23.4397;

// ------------------------------------------------------------ time zones
/** Offset of time zone tz from UTC at time t, in ms (e.g. -6 h for Chicago in winter). */
export function tzOffset(t, tz) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric',
  }).formatToParts(new Date(t)).map((x) => [x.type, x.value]));
  return Date.UTC(p.year, p.month - 1, p.day, p.hour % 24, p.minute, p.second) - Math.floor(t / 1000) * 1000;
}

/** Midnight at the start of the day containing t, in time zone tz (the browser's if blank). */
export function startOfDay(t, tz) {
  if (!tz) { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); }
  const local = t + tzOffset(t, tz);
  const midnightLocal = Math.floor(local / DAY) * DAY;
  let guess = midnightLocal - tzOffset(t, tz);
  guess = midnightLocal - tzOffset(guess, tz); // daylight-saving changes
  return guess > t ? startOfDay(t - HOUR * 3, tz) : guess;
}

// ------------------------------------------------------------ moon
const toDays = (t) => t / DAY + 2440587.5 - 2451545;
const rightAscension = (l, b) => Math.atan2(Math.sin(l) * Math.cos(OBLIQUITY) - Math.tan(b) * Math.sin(OBLIQUITY), Math.cos(l));
const declination = (l, b) => Math.asin(Math.sin(b) * Math.cos(OBLIQUITY) + Math.cos(b) * Math.sin(OBLIQUITY) * Math.sin(l));

function moonCoords(d) {
  const L = rad * (218.316 + 13.176396 * d);
  const M = rad * (134.963 + 13.064993 * d);
  const F = rad * (93.272 + 13.229350 * d);
  const l = L + rad * 6.289 * Math.sin(M);
  const b = rad * 5.128 * Math.sin(F);
  return { ra: rightAscension(l, b), dec: declination(l, b), dist: 385001 - 20905 * Math.cos(M) };
}

function sunCoords(d) {
  const M = rad * (357.5291 + 0.98560028 * d);
  const C = rad * (1.9148 * Math.sin(M) + 0.02 * Math.sin(2 * M) + 0.0003 * Math.sin(3 * M));
  const L = M + C + rad * 102.9372 + Math.PI;
  return { ra: rightAscension(L, 0), dec: declination(L, 0) };
}

function moonAltitude(t, lat, lon) {
  const d = toDays(t);
  const c = moonCoords(d);
  const H = rad * (280.16 + 360.9856235 * d) + rad * lon - c.ra;
  const phi = rad * lat;
  let h = Math.asin(Math.sin(phi) * Math.sin(c.dec) + Math.cos(phi) * Math.cos(c.dec) * Math.cos(H));
  const hr = Math.max(h, 0);
  h += 0.0002967 / Math.tan(hr + 0.00312536 / (hr + 0.08901179)); // refraction
  return h;
}

/** Moonrise and moonset during the day starting at dayStart (ms); either may be missing. */
export function moonTimes(dayStart, lat, lon) {
  const hc = 0.133 * rad;
  const alt = (h) => moonAltitude(dayStart + h * HOUR, lat, lon) - hc;
  let rise, set, h0 = alt(0);
  for (let i = 1; i <= 24; i += 2) {
    const h1 = alt(i), h2 = alt(i + 1);
    const a = (h0 + h2) / 2 - h1, b = (h2 - h0) / 2;
    const xe = -b / (2 * a), ye = (a * xe + b) * xe + h1, disc = b * b - 4 * a * h1;
    let roots = 0, x1 = 0, x2 = 0;
    if (disc >= 0) {
      const dx = Math.sqrt(disc) / (Math.abs(a) * 2);
      x1 = xe - dx; x2 = xe + dx;
      if (Math.abs(x1) <= 1) roots++;
      if (Math.abs(x2) <= 1) roots++;
      if (x1 < -1) x1 = x2;
    }
    if (roots === 1) { if (h0 < 0) rise = i + x1; else set = i + x1; }
    else if (roots === 2) { rise = i + (ye < 0 ? x2 : x1); set = i + (ye < 0 ? x1 : x2); }
    if (rise !== undefined && set !== undefined) break;
    h0 = h2;
  }
  const at = (h) => (h === undefined ? null : new Date(dayStart + h * HOUR));
  return { rise: at(rise), set: at(set) };
}

const PHASES = ['New moon', 'Waxing crescent', 'First quarter', 'Waxing gibbous', 'Full moon', 'Waning gibbous', 'Last quarter', 'Waning crescent'];

/** fraction lit (0–1), phase (0 new, .25 first quarter, .5 full, .75 last quarter) and its name. */
export function moonIllumination(t) {
  const d = toDays(t);
  const s = sunCoords(d), m = moonCoords(d);
  const sdist = 149598000;
  const phi = Math.acos(Math.sin(s.dec) * Math.sin(m.dec) + Math.cos(s.dec) * Math.cos(m.dec) * Math.cos(s.ra - m.ra));
  const inc = Math.atan2(sdist * Math.sin(phi), m.dist - sdist * Math.cos(phi));
  const angle = Math.atan2(Math.cos(s.dec) * Math.sin(s.ra - m.ra), Math.sin(s.dec) * Math.cos(m.dec) - Math.cos(s.dec) * Math.sin(m.dec) * Math.cos(s.ra - m.ra));
  const phase = 0.5 + 0.5 * inc * (angle < 0 ? -1 : 1) / Math.PI;
  const fraction = (1 + Math.cos(inc)) / 2;
  // Name: the four principal phases get a window of about a day either side.
  const idx = fraction < 0.03 ? 0 : fraction > 0.97 ? 4 : Math.abs(fraction - 0.5) < 0.04 ? (phase < 0.5 ? 2 : 6) : phase < 0.5 ? (fraction < 0.5 ? 1 : 3) : (fraction > 0.5 ? 5 : 7);
  return { fraction, phase, name: PHASES[idx] };
}

/** The next time the moon is new (target 0) or full (target .5), searched hour by hour. */
export function nextPhase(t, target) {
  const dist = (x) => { const p = moonIllumination(x).phase; return ((p - target + 1.5) % 1) - 0.5; };
  let prev = dist(t);
  for (let x = t + 6 * HOUR; x < t + 31 * DAY; x += 6 * HOUR) {
    const cur = dist(x);
    if (prev < 0 && cur >= 0) {
      let lo = x - 6 * HOUR, hi = x; // refine to about a minute
      while (hi - lo > 60e3) { const mid = (lo + hi) / 2; if (dist(mid) < 0) lo = mid; else hi = mid; }
      return new Date(hi);
    }
    prev = cur;
  }
  return null;
}

/** SVG of the moon as seen at this phase (mirrored in the southern hemisphere). */
export function moonSvg(phase, lat = 45) {
  const r = 46;
  const lit = phase <= 0.5 ? 'right' : 'left';
  const k = Math.cos(phase * 2 * Math.PI); // 1 new, 0 quarter, -1 full
  const rx = Math.abs(k) * r;
  // Lit limb: half circle on the lit side; terminator: half ellipse.
  const sweepLimb = lit === 'right' ? 1 : 0;
  const sweepTerm = (lit === 'right') === (k > 0) ? 0 : 1;
  const d = `M50 ${50 - r} A${r} ${r} 0 0 ${sweepLimb} 50 ${50 + r} A${rx.toFixed(2)} ${r} 0 0 ${sweepTerm} 50 ${50 - r}Z`;
  const flip = lat < 0 ? ' transform="rotate(180 50 50)"' : '';
  return `<svg viewBox="0 0 100 100" class="moon" aria-hidden="true"><circle cx="50" cy="50" r="${r}" class="moon-dark"/><g${flip}><path d="${d}" class="moon-lit"/></g></svg>`;
}

// ------------------------------------------------------------ everything for one day
export function almanac(now, lat, lon, tz) {
  if (!isFinite(lat) || !isFinite(lon)) return null;
  const t = now.getTime();
  const dayStart = startOfDay(t, tz);
  const noonish = new Date(dayStart + 12 * HOUR);
  const sun = sunTimes(noonish, lat, lon);
  const civil = sunTimes(noonish, lat, lon, -6);
  const prev = sunTimes(new Date(dayStart - 12 * HOUR), lat, lon);
  const len = (s) => (s?.sunrise && s?.sunset ? s.sunset - s.sunrise : s?.polar === 'day' ? DAY : s?.polar === 'night' ? 0 : null);
  const dayLength = len(sun);
  const prevLength = len(prev);
  const illum = moonIllumination(t);
  return {
    dawn: civil?.sunrise || null, dusk: civil?.sunset || null,
    sunrise: sun?.sunrise || null, sunset: sun?.sunset || null, noon: sun?.noon || null, polar: sun?.polar || null,
    dayLength, daylight: civil?.sunrise && civil?.sunset ? civil.sunset - civil.sunrise : null,
    change: dayLength !== null && prevLength !== null ? dayLength - prevLength : null,
    moon: { ...moonTimes(dayStart, lat, lon), ...illum, nextFull: nextPhase(t, 0.5), nextNew: nextPhase(t, 0) },
  };
}
