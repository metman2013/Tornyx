// NOAA-style text reports on disk, as Cumulus keeps them: DATA_DIR/reports/
// NOAAMO1226.txt (one per month) and NOAAYR2026.txt (one per year), rebuilt
// from the daily records. Only files whose text changed are written.
// NOAA_NAMES=wview names them as wview does instead (NOAA-2026-12.txt,
// NOAA-2026.txt), and NOAA_NAMES=both writes each report under both names.

import fs from 'node:fs/promises';
import path from 'node:path';
import { allReports } from '../../web/js/noaa.js';

const SAFE = /^(NOAA(MO\d{4}|YR\d{4})|NOAA-\d{4}(-\d{2})?)\.txt$/;

/** wview's name for a Cumulus-style report name: NOAAMO1226.txt → NOAA-2026-12.txt, NOAAYR2026.txt → NOAA-2026.txt. */
export function wviewName(name) {
  let m = /^NOAAMO(\d{2})(\d{2})\.txt$/.exec(name);
  if (m) return `NOAA-20${m[2]}-${m[1]}.txt`;
  m = /^NOAAYR(\d{4})\.txt$/.exec(name);
  return m ? `NOAA-${m[1]}.txt` : name;
}

/** The file names to write a report under, for NOAA_NAMES (cumulus, wview or both). */
export function reportNames(name, names = 'cumulus') {
  const n = String(names || '').toLowerCase();
  if (n === 'wview') return [wviewName(name)];
  if (n === 'both') return [name, wviewName(name)];
  return [name];
}

export class ReportWriter {
  constructor({ dataDir, names = 'cumulus', log = () => {} }) {
    this.dir = path.join(dataDir, 'reports');
    this.names = names;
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
      for (const [file, text] of Object.entries(reports).flatMap(([f, t]) => reportNames(f, this.names).map((g) => [g, t]))) {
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

  /** The reports as last written: Map of file name → text. */
  texts() { return new Map(this.written); }

  /** Path of a report file, or null if the name isn't one of ours. */
  file(name) {
    return SAFE.test(name) ? path.join(this.dir, name) : null;
  }
}
