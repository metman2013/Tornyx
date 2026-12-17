// Small fetch wrapper. Error messages never include the URL, because
// provider URLs carry API keys.

export async function getJSON(url, { headers = {}, label = 'API', timeout = 15000 } = {}) {
  let res;
  try {
    res = await fetch(url, { headers: { accept: 'application/json', 'user-agent': 'Tornyx (+https://github.com/metman2013/Tornyx)', ...headers }, signal: AbortSignal.timeout(timeout) });
  } catch (e) {
    throw new Error(`${label}: network error (${e.name === 'TimeoutError' ? 'timeout' : e.message})`);
  }
  if (res.status === 401 || res.status === 403) throw new Error(`${label}: access denied (${res.status}) - check your keys`);
  if (res.status === 429) throw new Error(`${label}: rate limited (429)`);
  if (res.status === 204) return null;
  if (!res.ok) throw new Error(`${label}: HTTP ${res.status}`);
  return res.json();
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
