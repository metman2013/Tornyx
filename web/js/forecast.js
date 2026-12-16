// A short local forecast worked out from the station's own readings, in the
// spirit of the one-line forecasts weather consoles show: barometric pressure
// and its 3-hour trend do most of the work, helped by the wind direction,
// humidity and temperature. It looks about 12 hours ahead and is a rough
// guide, not an official forecast.
//
// Everything is imperial in (°F, mph, inHg) like the rest of the station data.

const fin = (v) => v !== undefined && v !== null && isFinite(v);
const HPA = 33.8639;
const POINTS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

/** Vector average of wind directions (degrees), ignoring calm readings. */
export function meanDirection(rows) {
  let x = 0, y = 0, n = 0;
  for (const r of rows) {
    if (!fin(r.winddir) || (fin(r.windspeedmph) && r.windspeedmph < 1)) continue;
    const w = fin(r.windspeedmph) ? r.windspeedmph : 1;
    x += w * Math.sin(r.winddir * Math.PI / 180);
    y += w * Math.cos(r.winddir * Math.PI / 180);
    n++;
  }
  if (!n || Math.hypot(x, y) < 1e-6) return undefined;
  return (Math.atan2(x, y) * 180 / Math.PI + 360) % 360;
}

const point = (deg) => Math.round(deg / 45) % 8;
// Is the wind coming from the cold (poleward) or warm (equatorward) side?
// In the north: N, NW, W, NE are cold; S, SE, SW, E are warm. Mirrored south.
function side(deg, south) {
  const p = point(south ? (540 - deg) % 360 : deg); // mirror north/south
  if ([0, 1, 6, 7].includes(p)) return 'cold';
  if ([3, 4, 5].includes(p)) return 'warm';
  return 'east';
}

/**
 * o: {
 *   pressure:   sea-level pressure now (inHg)
 *   change3h:   pressure change over the last 3 hours (inHg)
 *   windDir:    average wind direction (degrees), optional
 *   wind, gust: mph, optional
 *   tempf, dewPoint, humidity, rainRate (in/h), optional
 *   latitude:   for the hemisphere (defaults to north)
 * }
 * Returns { text, outlook } or null when there isn't enough to go on.
 */
export function stationForecast(o = {}) {
  if (!fin(o.pressure) || !fin(o.change3h)) return null;
  const P = o.pressure * HPA, dP = o.change3h * HPA;
  const south = fin(o.latitude) && o.latitude < 0;
  const falling = dP <= -0.5, rising = dP >= 0.5;
  const fast = Math.abs(dP) >= 3.5;
  const dir = fin(o.windDir) ? o.windDir : undefined;
  const from = dir === undefined ? undefined : side(dir, south);

  // How unsettled is it? 0 = fine and settled, 10 = stormy.
  let s = P >= 1030 ? 0 : P >= 1022 ? 1 : P >= 1015 ? 2.5 : P >= 1009 ? 4 : P >= 1002 ? 5.5 : 7;
  if (falling) s += Math.min(4, -dP * 0.9);
  if (rising) s -= Math.min(3, dP * 0.8);
  if (falling && from === 'warm') s += 0.75;   // warm, moist air ahead of a low
  if (falling && from === 'east') s += 0.5;
  if (rising && from === 'cold') s -= 0.5;     // drier air behind a front
  const spread = fin(o.tempf) && fin(o.dewPoint) ? o.tempf - o.dewPoint : undefined;
  if ((fin(o.humidity) && o.humidity >= 90) || (fin(spread) && spread <= 3)) s += 1;
  else if (fin(o.humidity) && o.humidity <= 40) s -= 0.75;
  const raining = fin(o.rainRate) && o.rainRate > 0;
  if (raining && !rising) s = Math.max(s, 6.5);
  s = Math.max(0, Math.min(10, s));

  // Sky
  let sky;
  if (raining && rising) sky = 'Clearing';
  else if (s < 1.5) sky = 'Mostly clear';
  else if (s < 3) sky = rising ? 'Mostly clear' : 'Partly cloudy';
  else if (s < 4.5) sky = falling ? 'Increasing clouds' : rising ? 'Partly cloudy' : 'Partly to mostly cloudy';
  else if (s < 6) sky = falling ? 'Increasing clouds' : 'Mostly cloudy';
  else sky = 'Mostly cloudy';

  // Temperature: cold air follows rising pressure with a poleward wind, warm
  // air comes ahead of a low on an equatorward one.
  let temp = '';
  // A rise from low pressure while the wind is still on the warm side is a
  // cold front going through: colder air and a wind shift are on the way.
  if (rising && dP >= 1 && (from === 'cold' || (P < 1012 && from === 'warm'))) temp = 'cooler';
  else if (falling && dP <= -1 && from === 'warm') temp = 'warmer';
  const first = temp ? `${sky} and ${temp}` : sky;

  // Precipitation
  const cold = fin(o.tempf) && o.tempf <= 34;
  const muggy = fin(o.tempf) && o.tempf >= 70 && fin(o.dewPoint) && o.dewPoint >= 60;
  let precip = '';
  if (s >= 6.5) precip = cold ? 'Precipitation likely, possibly snow' : 'Precipitation likely';
  else if (s >= 5) precip = cold ? 'Snow possible' : 'Precipitation possible';
  else if (s >= 4 && falling) precip = 'Precipitation possible within 12 hours';
  if (precip && muggy && falling && !cold) precip += '. Thunderstorms possible';

  // Wind: a fast pressure change means a tight gradient; a front passing
  // turns the wind clockwise in the north (anticlockwise in the south).
  const breezy = (fin(o.gust) && o.gust >= 25) || (fin(o.wind) && o.wind >= 15);
  let wind = fast || breezy ? (fast && falling && !breezy ? 'Increasing winds' : 'Windy') : '';
  if (dir !== undefined && Math.abs(dP) >= 1.6 && (falling || (P < 1015 && from !== 'cold'))) {
    const p = point(dir), step = south ? -1 : 1;
    const next = [1, 2, 3].map((k) => POINTS[(p + step * k + 8) % 8]);
    const shift = `possible wind shift to the ${next[0]}, ${next[1]}, or ${next[2]}`;
    wind = wind ? `${wind} with ${shift}` : shift[0].toUpperCase() + shift.slice(1);
  }

  const parts = [first, precip, wind].filter(Boolean);
  const outlook = s >= 6.5 ? 'wet' : s >= 4.5 ? 'unsettled' : s >= 3 ? 'fair' : 'fine';
  return { text: parts.map((t) => `${t}.`).join(' '), outlook };
}
