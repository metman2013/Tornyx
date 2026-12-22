// Tornyx for Android: answers the dashboard's api/*.json requests from inside
// the app. Which data depends on Settings and on the dashboard's 📍 button:
//   My station: this phone polls the station's cloud service (device-backend.js)
//               or reads the user's Tornyx server or website (remote-backend.js);
//   Here:       the National Weather Service for the phone's location or a
//               chosen place (nws-backend.js).

import { settings } from './native.js';
import { startAutoCheck } from './updates.js';

startAutoCheck(); // "new version available" banner

const VIEW_KEY = 'vortex.view';
const a = settings.android;
const connect = a.connect || 'device'; // device | server | none
const num = (v) => (v === '' || v === undefined || v === null || !isFinite(v) ? undefined : Number(v));
const place = num(a.hereLat) !== undefined && num(a.hereLon) !== undefined
  ? { name: a.hereName || '', latitude: num(a.hereLat), longitude: num(a.hereLon) } : null;

const stationAvailable = connect !== 'none';
let view = localStorage.getItem(VIEW_KEY) || (stationAvailable ? 'station' : 'here');
if (!stationAvailable) view = 'here';
// The TV screen (tv.html) shows the station.
if (stationAvailable && location.pathname.endsWith('/tv.html')) view = 'station';

const backend = (async () => {
  if (view === 'here') {
    const m = await import('./nws-backend.js');
    return m.create({ place, gps: a.hereGps === true || !place, env: settings.env, version: settings.version });
  }
  if (connect === 'server') {
    const m = await import('./remote-backend.js');
    try {
      return m.create(a.serverUrl);
    } catch (e) {
      return { api: async (name) => { if (name.startsWith('current.json')) return { data: null, error: e.message }; return {}; } };
    }
  }
  return import('./device-backend.js');
})();

export async function api(name) {
  return (await backend).api(name);
}

let resolved = null;
backend.then(async (b) => { await b.ready; resolved = b; });
/** Where the server serves a file under api/ (the webcam picture), if the data comes from a server. */
export function assetUrl(name) {
  return resolved?.assetUrl ? resolved.assetUrl(name) : null;
}

/** The views the dashboard's switch offers (none when there's only one). */
export function views() {
  if (!stationAvailable) return null;
  return {
    current: view,
    options: [
      { id: 'station', label: 'My station', icon: '🏠' },
      { id: 'here', label: 'Here', icon: '📍' },
    ],
  };
}

export function setView(id) {
  localStorage.setItem(VIEW_KEY, id);
  location.reload();
}
