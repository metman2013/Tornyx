// Ambient Weather Network cloud API.
// Keys: https://ambientweather.net/account -> API Keys
import { AmbientClient } from './ambient-client.js';
import { normalizeRecord } from '../lib/normalize.js';
import { sleep } from '../lib/http.js';

export default {
  id: 'ambient',
  label: 'Ambient Weather (cloud)',
  pollSeconds: 60,
  env: ['AMBIENT_API_KEY', 'AMBIENT_APPLICATION_KEY', 'AMBIENT_MAC_ADDRESS'],
  configured: (env) => Boolean(env.AMBIENT_API_KEY && env.AMBIENT_APPLICATION_KEY),
  create(env) {
    const client = new AmbientClient({ apiKey: env.AMBIENT_API_KEY, applicationKey: env.AMBIENT_APPLICATION_KEY, macAddress: env.AMBIENT_MAC_ADDRESS });
    let mac = null;
    return {
      async current() {
        const dev = await client.device();
        mac = dev.macAddress;
        const c = dev.info?.coords || {};
        return {
          info: { name: dev.info?.name, location: c.location, latitude: c.coords?.lat, longitude: c.coords?.lon, elevation: c.elevation, timezone: dev.lastData?.tz },
          record: dev.lastData ? normalizeRecord(dev.lastData) : null,
        };
      },
      async history() {
        if (!mac) { await this.current(); await sleep(1100); } // API: max 1 request/second
        const rows = await client.history(mac, 288);
        return Array.isArray(rows) ? rows.map(normalizeRecord) : [];
      },
      /** One page (a day of 5-minute readings) before endMs, for the daily records backfill. */
      async historyBefore(endMs) {
        if (!mac) { await this.current(); await sleep(1100); }
        const rows = await client.history(mac, 288, endMs);
        return Array.isArray(rows) ? rows.map(normalizeRecord) : [];
      },
      get station() { return mac || ''; },
    };
  },
};
