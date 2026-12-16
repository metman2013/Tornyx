// NOAA-style text reports on disk, as Cumulus keeps them: DATA_DIR/reports/
// NOAAMO1226.txt (one per month) and NOAAYR2026.txt (one per year), rebuilt
// from the daily records. Only files whose text changed are written.

import fs from 'node:fs/promises';
import path from 'node:path';
import { allReports } from '../../web/js/noaa.js';

const SAFE = /^NOAA(MO\d{4}|YR\d{4})\.txt$/;

export class ReportWriter {
  constructor({ dataDir, log = () => {} }) {
    this.dir = path.join(dataDir, 'reports');
    this.log = log;
    this.written = new Map(); // file -> text as on disk
    this.busy = false;
  }

  /** Writes every report that changed. o: as allReports() in web/js/noaa.js. Returns how many were written. */
  async update(o) {
    if (this.busy) return 0;
    this.busy = true;
    try {
      const reports = allReports(o);
      let n = 0;
      for (const [file, text] of Object.entries(reports)) {
        if (this.written.get(file) === text) continue;
        const full = path.join(this.dir, file);
        if (!this.written.has(file)) {
          try { if (await fs.readFile(full, 'utf8') === text) { this.written.set(file, text); continue; } } catch { /* not there yet */ }
        }
        if (!n) await fs.mkdir(this.dir, { recursive: true });
        const tmp = full + '.tmp';
        await fs.writeFile(tmp, text);
        await fs.rename(tmp, full);
        this.written.set(file, text);
        n++;
      }
      if (n) this.log(`[reports] wrote ${n} NOAA report${n === 1 ? '' : 's'} to ${this.dir}`);
      return n;
    } finally {
      this.busy = false;
    }
  }

  /** Path of a report file, or null if the name isn't one of ours. */
  file(name) {
    return SAFE.test(name) ? path.join(this.dir, name) : null;
  }
}
