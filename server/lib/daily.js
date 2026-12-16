// Daily records kept on disk (DATA_DIR/daily.json): one summary per day for
// as long as the station has data. Today's and yesterday's summaries follow
// the live readings; older days come from the provider's history, fetched
// slowly in the background ("backfill"). See web/js/daily.js for the format.

import fs from 'node:fs/promises';
import path from 'node:path';
import { summarizeDays, mergeDays, walkBack } from '../../web/js/daily.js';
import { sleep } from './http.js';

const DAY_KEYS = ['n', 'c', 'f', 'z', 'th', 'thT', 'tl', 'tlT', 'ta', 'fh', 'fl', 'dh', 'dl', 'da', 'hh', 'hl', 'ha', 'bh', 'bl', 'ba',
  'wa', 'wh', 'whT', 'gh', 'ghT', 'wd', 'r', 'rr', 'sh', 'uh', 'ih', 'il'];

export class DailyStore {
  constructor({ dataDir }) {
    this.file = path.join(dataDir, 'daily.json');
    this.dataDir = dataDir;
    this.days = {};
    this.backfill = { cursor: 0, done: false, station: '' };
    this.dirty = false;
    this.running = false;
  }

  async load() {
    try {
      const j = JSON.parse(await fs.readFile(this.file, 'utf8'));
      if (j.days && typeof j.days === 'object') this.days = j.days;
      if (j.backfill) this.backfill = { ...this.backfill, ...j.backfill };
    } catch (e) {
      if (e.code !== 'ENOENT') console.warn('[daily] could not read daily.json:', e.message);
    }
  }

  async save() {
    if (!this.dirty) return;
    this.dirty = false;
    await fs.mkdir(this.dataDir, { recursive: true });
    const tmp = this.file + '.tmp';
    await fs.writeFile(tmp, JSON.stringify({ version: 1, backfill: this.backfill, days: this.days }));
    await fs.rename(tmp, this.file);
  }

  /** Refreshes the days covered by recent readings (today, yesterday). */
  update(history, tz) {
    if (!history.length) return;
    if (mergeDays(this.days, summarizeDays(history, tz)).length) this.dirty = true;
  }

  /**
   * Adds days from elsewhere (a Cumulus import). Where a day is already here,
   * the fuller summary wins (see better() in web/js/daily.js). Returns how many
   * days were added or replaced.
   */
  importDays(days) {
    const clean = {};
    for (const [k, d] of Object.entries(days || {})) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(k) || !d || typeof d !== 'object') continue;
      const c = {};
      for (const f of DAY_KEYS) if (Number.isFinite(d[f])) c[f] = d[f];
      if (!Number.isFinite(c.f) || !Number.isFinite(c.z)) continue;
      if (typeof d.src === 'string') c.src = d.src.slice(0, 20);
      clean[k] = c;
    }
    const n = mergeDays(this.days, clean).length;
    if (n) this.dirty = true;
    return n;
  }

  /** What /api/daily.json answers. */
  toJSON() {
    return { days: this.days, backfill: { done: this.backfill.done, oldest: Object.keys(this.days).sort()[0] || null, running: this.running } };
  }

  /**
   * Fills in past days from the provider's history, a page at a time, a couple
   * of seconds apart (Ambient allows one request a second, and the live poll
   * needs some too). Picks up where it stopped after a restart.
   */
  async runBackfill({ fetchPage, tz, station = '', log = () => {}, pauseMs = 2000 }) {
    if (this.running) return;
    this.running = true;
    // A different station starts over.
    if (station && this.backfill.station && this.backfill.station !== station) {
      this.days = {};
      this.backfill = { cursor: 0, done: false, station };
    }
    this.backfill.station = station;
    const pause = () => { this.dirty = true; return this.save().catch(() => {}).then(() => sleep(pauseMs)); };
    const page = async (end) => {
      for (let tries = 0; ; tries++) {
        try { return await fetchPage(end); } catch (e) {
          if (tries >= 5) throw e;
          log(`backfill: ${e.message}; retrying`);
          await sleep(pauseMs * 5 * (tries + 1));
        }
      }
    };
    try {
      // Catch up on days missed while Vortex was off, back to the days we already have.
      if (this.backfill.cursor) {
        const n = await walkBack({ days: this.days, tz, fetchPage: page, state: {}, until: 'known', pause, log });
        if (n) log(`backfill: caught up ${n} day(s)`);
      }
      if (!this.backfill.done) {
        log(this.backfill.cursor ? `backfill: continuing from ${new Date(this.backfill.cursor).toISOString().slice(0, 10)}` : 'backfill: starting; this runs in the background and can take a while');
        const n = await walkBack({ days: this.days, tz, fetchPage: page, state: this.backfill, until: 'end', pause, log });
        log(`backfill: ${this.backfill.done ? 'done' : 'paused'} (${n} day(s) added; ${Object.keys(this.days).length} on file)`);
      }
    } catch (e) {
      log('backfill stopped:', e.message);
    } finally {
      this.running = false;
      this.dirty = true;
      await this.save().catch(() => {});
    }
  }
}
