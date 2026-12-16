// Registry of cloud data providers. Each provider exports:
//   { id, label, pollSeconds, env: [names], configured(env), create(env) -> { current(), history() } }
// current() resolves to { info: { name, location, latitude, longitude, elevation, timezone }, record }
// history() resolves to an array of normalized records (may be empty).
import ambient from './ambient.js';
import ecowitt from './ecowitt.js';
import wunderground from './wunderground.js';
import weatherlink from './weatherlink.js';
import wll from './wll.js';
import vantage from './vantage.js';
import tempest from './tempest.js';
import openmeteo from './openmeteo.js';

export const PROVIDERS = { ambient, ecowitt, wunderground, weatherlink, wll, vantage, tempest, openmeteo };

const ALIASES = { wu: 'wunderground', weatherunderground: 'wunderground', davis: 'weatherlink', weatherlinklive: 'wll', 'weatherlink-live': 'wll', 'davis-local': 'wll', 'davis-serial': 'vantage', 'davis-usb': 'vantage', serial: 'vantage', weatherflow: 'tempest', 'open-meteo': 'openmeteo', none: 'openmeteo' };

/** Pick the provider named by DATA_SOURCE, or the first one with credentials set. */
export function resolveSource(env) {
  let s = (env.DATA_SOURCE || '').toLowerCase().trim();
  s = ALIASES[s] || s;
  if (s === 'both') return { provider: 'ambient', local: true };
  if (s === 'local' || s === 'demo') return { provider: null, local: s === 'local', demo: s === 'demo' };
  if (s && !PROVIDERS[s]) throw new Error(`Unknown DATA_SOURCE "${env.DATA_SOURCE}". Use one of: ${Object.keys(PROVIDERS).join(', ')}, local, demo`);
  if (!s) s = ['ambient', 'ecowitt', 'wll', 'vantage', 'weatherlink', 'tempest', 'wunderground'].find((id) => PROVIDERS[id].configured(env)) || '';
  return { provider: s || null, local: !s || /^(1|true|yes|on)$/i.test(env.LOCAL_INGEST || '') };
}
