// Minimal Ambient Weather REST API client (https://ambientweather.docs.apiary.io).
// Uses the global fetch available in Node 18+.

const BASE = 'https://rt.ambientweather.net/v1';

export class AmbientClient {
  constructor({ apiKey, applicationKey, macAddress } = {}) {
    if (!apiKey || !applicationKey) throw new Error('AMBIENT_API_KEY and AMBIENT_APPLICATION_KEY are required');
    this.apiKey = apiKey;
    this.applicationKey = applicationKey;
    this.macAddress = macAddress || '';
  }

  async #get(path, params = {}) {
    const url = new URL(BASE + path);
    url.searchParams.set('apiKey', this.apiKey);
    url.searchParams.set('applicationKey', this.applicationKey);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, String(v));
    const res = await fetch(url, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(15000) });
    if (res.status === 429) throw new Error('Ambient API rate limit hit (429)');
    if (!res.ok) throw new Error(`Ambient API ${res.status} ${res.statusText}`);
    return res.json();
  }

  /** Returns [{ macAddress, info, lastData }] for every station on the account. */
  devices() { return this.#get('/devices'); }

  /** Picks the configured station (or the first one) and returns it. */
  async device() {
    const list = await this.devices();
    if (!Array.isArray(list) || list.length === 0) throw new Error('No stations found on this Ambient Weather account');
    if (!this.macAddress) return list[0];
    const want = this.macAddress.toLowerCase();
    const found = list.find((d) => String(d.macAddress).toLowerCase() === want);
    if (!found) throw new Error(`Station ${this.macAddress} not found on this account`);
    return found;
  }

  /** Up to 288 records (5-minute resolution), newest first; with endDate (ms), those before it. */
  async history(mac, limit = 288, endDate) {
    const params = { limit };
    if (endDate) params.endDate = new Date(endDate).toISOString();
    return this.#get(`/devices/${encodeURIComponent(mac)}`, params);
  }
}
