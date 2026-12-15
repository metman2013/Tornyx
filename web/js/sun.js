// Sunrise / sunset (NOAA solar position approximation). Returns Date objects.

const rad = Math.PI / 180;

/** altitude: -0.833 for sunrise/sunset, -6 for civil dawn/dusk. */
export function sunTimes(date, lat, lon, altitude = -0.833) {
  if (!isFinite(lat) || !isFinite(lon)) return null;
  // Use the calendar day at the station's longitude (local solar time).
  const solar = new Date(date.getTime() + (lon / 360) * 86400000);
  const ms = Date.UTC(solar.getUTCFullYear(), solar.getUTCMonth(), solar.getUTCDate(), 12);
  const J = ms / 86400000 + 2440587.5;
  const n = Math.round(J - 2451545.0 + 0.0008);
  const Jstar = n - lon / 360;
  const M = (357.5291 + 0.98560028 * Jstar) % 360;
  const C = 1.9148 * Math.sin(M * rad) + 0.02 * Math.sin(2 * M * rad) + 0.0003 * Math.sin(3 * M * rad);
  const L = (M + C + 180 + 102.9372) % 360;
  const Jtransit = 2451545.0 + Jstar + 0.0053 * Math.sin(M * rad) - 0.0069 * Math.sin(2 * L * rad);
  const dec = Math.asin(Math.sin(L * rad) * Math.sin(23.4397 * rad));
  const cosH = (Math.sin(altitude * rad) - Math.sin(lat * rad) * Math.sin(dec)) / (Math.cos(lat * rad) * Math.cos(dec));
  const toDate = (j) => new Date((j - 2440587.5) * 86400000);
  if (cosH > 1) return { polar: 'night', noon: toDate(Jtransit) };
  if (cosH < -1) return { polar: 'day', noon: toDate(Jtransit) };
  const H = Math.acos(cosH) / rad;
  return { sunrise: toDate(Jtransit - H / 360), sunset: toDate(Jtransit + H / 360), noon: toDate(Jtransit) };
}

export function isDaytime(now, lat, lon) {
  const s = sunTimes(now, lat, lon);
  if (!s) { const h = now.getHours(); return h >= 7 && h < 19; }
  if (s.polar) return s.polar === 'day';
  return now >= s.sunrise && now < s.sunset;
}

/** Sun elevation and azimuth in degrees (low-precision, fine for visuals). */
export function sunPosition(date, lat, lon) {
  if (!isFinite(lat) || !isFinite(lon)) return null;
  const d = date.getTime() / 86400000 + 2440587.5 - 2451545.0;
  const g = (357.529 + 0.98560028 * d) * rad;
  const q = 280.459 + 0.98564736 * d;
  const L = (q + 1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g)) * rad;
  const e = (23.439 - 0.00000036 * d) * rad;
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L));
  const dec = Math.asin(Math.sin(e) * Math.sin(L));
  const gmst = (18.697374558 + 24.06570982441908 * d) % 24;
  const H = ((gmst * 15 + lon) * rad) - ra;
  const la = lat * rad;
  const elev = Math.asin(Math.sin(la) * Math.sin(dec) + Math.cos(la) * Math.cos(dec) * Math.cos(H));
  const az = Math.atan2(-Math.sin(H), Math.tan(dec) * Math.cos(la) - Math.sin(la) * Math.cos(H));
  return { elevation: elev / rad, azimuth: ((az / rad) + 360) % 360 };
}

/** Moon age as a fraction of the synodic month (0 = new, 0.5 = full). */
export function moonPhase(date) {
  const jd = date.getTime() / 86400000 + 2440587.5;
  return (((jd - 2451550.1) / 29.530588853) % 1 + 1) % 1;
}
