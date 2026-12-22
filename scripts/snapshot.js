#!/usr/bin/env node
// Builds a static snapshot of station data for GitHub Pages (or any static
// host). Writes <outDir>/api/{config,current,history,daily}.json.
// daily.json (the records views) comes from REMOTE_API_URL's server when set,
// since only a running server collects years of daily records.
// Uses whichever provider DATA_SOURCE (or the credentials present) selects;
// with none configured it writes demo data instead.
// Usage: node scripts/snapshot.js [outDir]   (default: ./web)

import fs from 'node:fs/promises';
import path from 'node:path';
import { loadConfig, publicConfig } from '../server/lib/config.js';
import { slimForHistory } from '../server/lib/normalize.js';
import { findBackgrounds, lookupTimezone } from '../server/lib/site.js';
import { PROVIDERS, resolveSource } from '../server/providers/index.js';
import { sleep } from '../server/lib/http.js';
import { demoDataset, demoConfig } from './demo-data.js';
import { demoDays } from '../server/lib/demo.js';
import { summarizeDays } from '../web/js/daily.js';
import { tvSummary } from '../server/lib/tv.js';

const outDir = path.resolve(process.argv[2] || 'web');
const apiDir = path.join(outDir, 'api');
const cfg = loadConfig();
const write = (name, obj) => fs.writeFile(path.join(apiDir, name), JSON.stringify(obj));

async function main() {
  await fs.mkdir(apiDir, { recursive: true });
  const backgrounds = await findBackgrounds(path.join(outDir, 'backgrounds'));
  const src = resolveSource(process.env);
  const now = Date.now();
  const def = src.provider && PROVIDERS[src.provider];

  if (!def || !def.configured(process.env)) {
    if (def) console.warn(`::warning::${def.label} selected but ${def.env.join(', ')} not all set; publishing demo data`);
    else console.log('No weather provider configured; publishing demo data');
    const { current, history } = demoDataset(now);
    const pub = publicConfig(cfg, {}, { backgrounds });
    for (const [k, v] of Object.entries(demoConfig)) if (pub[k] === undefined || pub[k] === '' || pub[k] === 'Tornyx') pub[k] = v;
    await write('config.json', { ...pub, mode: 'demo', source: 'demo', generated: now });
    await write('current.json', { data: current, updated: now, source: 'demo' });
    await write('history.json', { data: history.map(slimForHistory) });
    await write('daily.json', { days: demoDays(now), backfill: { done: true }, timezone: demoConfig.timezone });
    await write('tv.json', tvSummary({ current, history, config: pub, now }));
    return;
  }

  const api = def.create(process.env);
  const { info, record } = await api.current();
  if (!record) throw new Error(`${def.label} returned no current reading`);
  await sleep(1100); // be gentle with per-second rate limits
  let history = [];
  try { history = await api.history(); } catch (e) { console.warn(`History unavailable: ${e.message}`); }
  history = history.filter((r) => r?.dateutc && r.dateutc >= now - 26 * 3600e3).map(slimForHistory).sort((a, b) => a.dateutc - b.dateutc);

  const pub = publicConfig(cfg, info, { backgrounds });
  if (!pub.timezone) pub.timezone = (await lookupTimezone(pub.latitude, pub.longitude)) || '';
  await write('config.json', { ...pub, version: process.env.VORTEX_VERSION || 'pages', mode: 'snapshot', source: def.label, generated: now });
  await write('current.json', { data: record, updated: now, source: def.id });
  await write('history.json', { data: history });
  await write('daily.json', await dailySnapshot(history, pub.timezone));
  await write('tv.json', tvSummary({ current: record, history, config: pub, now })); // the Roku app
  console.log(`${def.label}: snapshot written to ${apiDir} (${history.length} history points, latest ${new Date(record.dateutc).toISOString()})`);
}

// The live server's daily records, or what the last day of history shows.
async function dailySnapshot(history, tz) {
  const remote = process.env.REMOTE_API_URL;
  if (remote) {
    try {
      const url = new URL('daily.json', remote.endsWith('/') ? remote : remote + '/');
      const res = await fetch(url, { signal: AbortSignal.timeout(20_000) });
      if (!res.ok) throw new Error(`${res.status}`);
      const j = await res.json();
      if (j?.days) { console.log(`Daily records: ${Object.keys(j.days).length} days from ${url.host}`); return j; }
    } catch (e) {
      console.warn(`Daily records unavailable from REMOTE_API_URL (${e.message}); publishing recent days only`);
    }
  }
  return { days: summarizeDays(history, tz || undefined), backfill: { done: false }, timezone: tz || null };
}

main().catch((e) => {
  console.error('Snapshot failed:', e.message);
  process.exit(1);
});
