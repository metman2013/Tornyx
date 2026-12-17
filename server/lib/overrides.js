// Settings saved on the server's settings page (/admin/), kept in
// DATA_DIR/settings.json. They take the place of the matching environment
// variables, so they must be applied before anything reads process.env:
// server/index.js imports this module first.

import fs from 'node:fs';
import path from 'node:path';

/** Environment variables the settings page may set. Not PORT or DATA_DIR: those wire up the container. */
export const EDITABLE = [
  'DATA_SOURCE', 'LOCAL_INGEST', 'INGEST_PASSKEY', 'POLL_SECONDS',
  'AMBIENT_API_KEY', 'AMBIENT_APPLICATION_KEY', 'AMBIENT_MAC_ADDRESS',
  'ECOWITT_APPLICATION_KEY', 'ECOWITT_API_KEY', 'ECOWITT_MAC',
  'WU_API_KEY', 'WU_STATION_ID',
  'WEATHERLINK_API_KEY', 'WEATHERLINK_API_SECRET', 'WEATHERLINK_STATION_ID', 'WLL_HOST', 'VANTAGE_PORT',
  'TEMPEST_TOKEN', 'TEMPEST_STATION_ID',
  'STATION_NAME', 'STATION_TAGLINE', 'LATITUDE', 'LONGITUDE', 'COORD_PRECISION', 'TIMEZONE',
  'UNITS', 'THEME', 'BACKGROUND', 'SKY_DATA', 'RADAR_ENABLED', 'RADAR_PROVIDER', 'RADAR_ZOOM',
  'NWS_ALERTS', 'NWS_FORECAST', 'FOOTER_LINKS',
  'CAMERA_ENABLED', 'CAMERA_URL', 'CAMERA_TITLE', 'WEBCAM_ENABLED', 'WEBCAM_URL', 'WEBCAM_TITLE', 'WEBCAM_REFRESH',
  'HISTORY_HOURS', 'DAILY_BACKFILL', 'CORS_ORIGIN',
  'NOAA_REPORTS', 'NOAA_NAMES', 'NOAA_INTERVAL',
  'NOAA_UPLOAD_URL', 'NOAA_UPLOAD_USER', 'NOAA_UPLOAD_PASSWORD', 'NOAA_UPLOAD_KEY', 'NOAA_COPY_DIR', 'NOAA_UPLOAD_INTERVAL',
];
const EDITABLE_SET = new Set(EDITABLE);

/** What a blank setting means (so saving the form unchanged saves nothing). */
export const DEFAULTS = {
  LOCAL_INGEST: 'false', UNITS: 'imperial', THEME: 'auto', BACKGROUND: 'weather', SKY_DATA: 'true',
  RADAR_ENABLED: 'true', RADAR_PROVIDER: 'rainviewer', RADAR_ZOOM: '7', NWS_ALERTS: 'true', NWS_FORECAST: 'true',
  CAMERA_ENABLED: 'false', WEBCAM_ENABLED: 'false', WEBCAM_REFRESH: '60', DAILY_BACKFILL: 'true', HISTORY_HOURS: '48', COORD_PRECISION: '2', CORS_ORIGIN: '*',
  NOAA_REPORTS: 'true', NOAA_NAMES: 'cumulus', NOAA_INTERVAL: '10', NOAA_UPLOAD_INTERVAL: '5',
};
const BOOL = /^(1|true|yes|on|0|false|no|off)$/i;
const CASELESS = new Set(['UNITS', 'THEME', 'BACKGROUND', 'RADAR_PROVIDER', 'NOAA_NAMES']);
/** Whether two values of setting k mean the same (blank = the default; "TRUE" = "true"). */
export function sameValue(k, a, b) {
  const isBool = BOOL.test(DEFAULTS[k] || '');
  const norm = (v) => {
    v = String(v ?? '').trim() || DEFAULTS[k] || '';
    if (isBool && BOOL.test(v)) return String(/^(1|true|yes|on)$/i.test(v));
    return CASELESS.has(k) ? v.toLowerCase() : v;
  };
  return norm(a) === norm(b);
}

/** Keys whose values are never sent back to the browser. */
export const isSecret = (k) => /(_KEY|_SECRET|_TOKEN|PASSKEY|_PASSWORD)$/.test(k) && k !== 'NOAA_UPLOAD_KEY'; // NOAA_UPLOAD_KEY is a file path

/** The environment as the container / service started it, before saved settings. */
export const containerEnv = Object.fromEntries(EDITABLE.map((k) => [k, process.env[k] ?? '']));

export const settingsFile = path.join(process.env.DATA_DIR || './data', 'settings.json');

/** Saved settings: { KEY: value } for keys changed on the settings page. */
export const saved = (() => {
  if (process.env.VORTEX_EMBEDDED === 'true') return {}; // the desktop app has its own settings
  try {
    const j = JSON.parse(fs.readFileSync(settingsFile, 'utf8'));
    return Object.fromEntries(Object.entries(j.env || {}).filter(([k, v]) => EDITABLE_SET.has(k) && typeof v === 'string'));
  } catch (e) {
    if (e.code !== 'ENOENT') console.warn('[settings] could not read settings.json:', e.message);
    return {};
  }
})();

for (const [k, v] of Object.entries(saved)) process.env[k] = v;

export function isEditable(k) { return EDITABLE_SET.has(k); }
