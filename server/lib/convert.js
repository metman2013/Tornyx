// Unit conversions into Tornyx's canonical (imperial, Ambient-style) units.
const ok = (v) => v !== undefined && v !== null && v !== '' && isFinite(Number(v));
const r = (v, d = 2) => Math.round(v * 10 ** d) / 10 ** d;

export const n = (v) => (ok(v) ? Number(v) : undefined);
export const cToF = (c) => (ok(c) ? r(Number(c) * 9 / 5 + 32, 1) : undefined);
export const msToMph = (v) => (ok(v) ? r(Number(v) * 2.236936, 1) : undefined);
export const kmhToMph = (v) => (ok(v) ? r(Number(v) / 1.609344, 1) : undefined);
export const mbToInHg = (v) => (ok(v) ? r(Number(v) / 33.8639, 3) : undefined);
export const mmToIn = (v) => (ok(v) ? r(Number(v) / 25.4, 3) : undefined);
export const kmToMi = (v) => (ok(v) ? r(Number(v) / 1.609344, 1) : undefined);
export const mToFt = (v) => (ok(v) ? r(Number(v) * 3.28084, 0) : undefined);

/** Station pressure (mb) to sea-level pressure (mb) given elevation (m) and temp (°C). */
export function seaLevelMb(stationMb, elevM, tempC = 15) {
  if (!ok(stationMb) || !ok(elevM)) return undefined;
  const h = Number(elevM);
  return Number(stationMb) * Math.pow(1 - (0.0065 * h) / (Number(tempC) + 0.0065 * h + 273.15), -5.257);
}

/** Drop undefined values. */
export function clean(o) {
  for (const k of Object.keys(o)) if (o[k] === undefined) delete o[k];
  return o;
}
