// Vortex for Android: the link to the app around the page (MainActivity's
// VortexAndroid bridge): settings, CORS-free HTTP and the phone's location.

export const bridge = window.VortexAndroid;
export const settings = bridge ? JSON.parse(bridge.getSettings()) : { exists: false, env: {}, android: {}, version: 'dev' };
settings.android ||= {};

// ------------------------------------------------------------ native HTTP
// Weather APIs mostly don't allow requests from web pages (CORS), so the
// app makes these requests itself and hands back the response.
const NATIVE_HOSTS = new Set([
  'rt.ambientweather.net', 'api.ecowitt.net', 'api.weather.com', 'api.weatherlink.com',
  'swd.weatherflow.com', 'api.open-meteo.com', 'api.weather.gov', 'api.github.com',
]);
/** Also send requests for this host (and port) through the app, e.g. the user's own Vortex server. */
export const allowNative = (host) => NATIVE_HOSTS.add(host);

const pending = new Map();
let seq = 0;
const pageFetch = window.fetch.bind(window);

window.__vortexHttp = (id, status, body, type) => {
  const p = pending.get(id);
  if (!p) return;
  pending.delete(id);
  if (status <= 0) return p.reject(new TypeError(body || 'network error'));
  const empty = status === 204 || status === 304;
  p.resolve(new Response(empty ? null : body, { status, headers: { 'content-type': type || 'application/json' } }));
};

window.fetch = (input, init = {}) => {
  const url = new URL(input instanceof Request ? input.url : String(input), location.href); // string, URL or Request
  const method = (init.method || 'GET').toUpperCase();
  if (!bridge || !/^https?:$/.test(url.protocol) || !NATIVE_HOSTS.has(url.host) || method !== 'GET') return pageFetch(input, init);
  const id = String(++seq);
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    init.signal?.addEventListener('abort', () => {
      if (pending.delete(id)) reject(init.signal.reason || new DOMException('aborted', 'AbortError'));
    });
    bridge.httpGet(id, url.href, JSON.stringify(Object.fromEntries(new Headers(init.headers || {}))));
  });
};

// ------------------------------------------------------------ location
const locating = new Map();
window.__vortexLocation = (id, lat, lon, error) => {
  const p = locating.get(id);
  if (!p) return;
  locating.delete(id);
  if (error) p.reject(new Error(error));
  else p.resolve({ latitude: lat, longitude: lon });
};

/** The phone's approximate location; asks for permission the first time. */
export function getLocation(timeoutMs = 30_000) {
  if (!bridge?.getLocation) return Promise.reject(new Error('Location isn’t available here'));
  const id = String(++seq);
  return new Promise((resolve, reject) => {
    locating.set(id, { resolve, reject });
    setTimeout(() => { if (locating.delete(id)) reject(new Error('Couldn’t get your location in time')); }, timeoutMs);
    bridge.getLocation(id);
  });
}
