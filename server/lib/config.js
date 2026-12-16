// Reads configuration from environment variables. Only fields returned by
// publicConfig() are ever sent to the browser.

function num(v, d) { const n = Number(v); return v !== undefined && v !== '' && isFinite(n) ? n : d; }
function bool(v, d) { return v === undefined || v === '' ? d : /^(1|true|yes|on)$/i.test(v); }

export function loadConfig(env = process.env) {
  return {
    port: num(env.PORT, 8080),
    dataDir: env.DATA_DIR || './data',
    // Seconds between cloud polls; 0 = the provider's default.
    pollSeconds: num(env.POLL_SECONDS, num(env.AMBIENT_POLL_SECONDS, 0)),
    ingestPasskey: env.INGEST_PASSKEY || '',
    historyHours: Math.min(168, Math.max(6, num(env.HISTORY_HOURS, 48))),
    corsOrigin: env.CORS_ORIGIN || '*',
    public: {
      stationName: env.STATION_NAME || '',
      tagline: env.STATION_TAGLINE || '',
      latitude: num(env.LATITUDE, undefined),
      longitude: num(env.LONGITUDE, undefined),
      timezone: env.TIMEZONE || env.TZ || '',
      units: (env.UNITS || 'imperial').toLowerCase(), // imperial | metric
      radar: {
        enabled: bool(env.RADAR_ENABLED, true),
        provider: (env.RADAR_PROVIDER || 'rainviewer').toLowerCase(), // rainviewer | nexrad
        zoom: num(env.RADAR_ZOOM, 7),
      },
      nwsAlerts: bool(env.NWS_ALERTS, true),
      nwsForecast: bool(env.NWS_FORECAST, true),
      theme: (env.THEME || 'auto').toLowerCase(),
      // weather: animated scene matching current conditions | temperature: colour by temperature | minimal
      background: (env.BACKGROUND || 'weather').toLowerCase(),
      // Use Open-Meteo (free, no key) for cloud cover / fog / snow, which stations can't measure.
      skyData: bool(env.SKY_DATA, true),
      // Decimal places of lat/lon shown publicly (2 ≈ 1 km). Radar/forecast don't need more.
      coordPrecision: Math.min(5, Math.max(0, num(env.COORD_PRECISION, 2))),
      // Camera card: a YouTube live stream. Off unless CAMERA_ENABLED is on and CAMERA_URL is set.
      camera: bool(env.CAMERA_ENABLED, false) && env.CAMERA_URL
        ? { url: String(env.CAMERA_URL).trim(), title: env.CAMERA_TITLE || '' } : null,
      links: (env.FOOTER_LINKS || '').split(',').map((s) => s.trim()).filter(Boolean).map((s) => {
        const [label, url] = s.split('|');
        return url ? { label, url } : { label: s, url: s };
      }),
    },
  };
}

/**
 * Station info merged with config, safe for the browser.
 * info: { name, location, latitude, longitude, elevation, timezone } from the provider.
 */
export function publicConfig(cfg, info = {}, extra = {}) {
  const p = structuredClone(cfg.public);
  info = info || {};
  if (p.latitude === undefined && isFinite(info.latitude)) p.latitude = Number(info.latitude);
  if (p.longitude === undefined && isFinite(info.longitude)) p.longitude = Number(info.longitude);
  if (!p.stationName) p.stationName = info.name || 'Vortex Weather';
  if (!p.tagline && info.location) p.tagline = info.location;
  if (!p.timezone && info.timezone) p.timezone = info.timezone;
  if (p.elevation === undefined && isFinite(info.elevation)) p.elevation = Math.round(info.elevation);
  const f = 10 ** p.coordPrecision;
  if (p.latitude !== undefined) p.latitude = Math.round(p.latitude * f) / f;
  if (p.longitude !== undefined) p.longitude = Math.round(p.longitude * f) / f;
  delete p.coordPrecision;
  return { ...p, ...extra };
}
