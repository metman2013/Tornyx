// Relays the webcam's still picture at /api/webcam.jpg, for pictures a
// visitor's browser can't load itself: a camera on the home network, or a
// file the camera software saves on this computer (see webcamConfig() in
// config.js). Only pictures are passed on (checked by their first bytes), so
// a wrong setting can't publish some other file. A picture is fetched at most
// once every few seconds however many people are watching.

import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { isFilePath } from './config.js';

const MAX = 15 * 1024 * 1024;

/** The picture type from its first bytes, or null if it isn't a JPEG, PNG, GIF or WebP. */
export function imageType(b) {
  if (!b || b.length < 12) return null;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b[0] === 0x89 && b.toString('latin1', 1, 4) === 'PNG') return 'image/png';
  if (b.toString('latin1', 0, 4) === 'GIF8') return 'image/gif';
  if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

export class WebcamRelay {
  /** source: WEBCAM_URL; maxAgeMs: how long one copy is reused. */
  constructor({ source, maxAgeMs = 5000, fetchImpl = fetch }) {
    this.source = String(source || '').trim();
    this.maxAgeMs = maxAgeMs;
    this.fetch = fetchImpl;
    this.cache = null; // { at, body, type, modified }
    this.pending = null;
  }

  /** The latest picture: { body, type, modified }. Throws if there is none. */
  async get() {
    if (!this.source) throw Object.assign(new Error('no webcam picture is set up'), { status: 404 });
    if (this.cache && Date.now() - this.cache.at < this.maxAgeMs) return this.cache;
    this.pending ??= this.load().finally(() => { this.pending = null; });
    return this.pending;
  }

  async load() {
    let body, modified;
    if (isFilePath(this.source)) {
      const file = this.source.startsWith('file:') ? fileURLToPath(this.source) : this.source;
      const st = await fs.stat(file);
      if (st.size > MAX) throw new Error('webcam picture is too large');
      if (this.cache && this.cache.mtime === st.mtimeMs) { this.cache.at = Date.now(); return this.cache; }
      body = await fs.readFile(file);
      modified = st.mtime;
      if (!imageType(body)) throw new Error('the webcam file is not a JPEG, PNG, GIF or WebP picture');
      this.cache = { at: Date.now(), body, type: imageType(body), modified, mtime: st.mtimeMs };
      return this.cache;
    }
    const res = await this.fetch(this.source, { signal: AbortSignal.timeout(15_000), headers: { accept: 'image/*' } });
    if (!res.ok) throw new Error(`the webcam answered ${res.status}`);
    body = Buffer.from(await res.arrayBuffer());
    if (body.length > MAX) throw new Error('webcam picture is too large');
    const type = imageType(body);
    if (!type) throw new Error('the webcam did not send a JPEG, PNG, GIF or WebP picture');
    const lm = res.headers.get('last-modified');
    modified = lm && !Number.isNaN(Date.parse(lm)) ? new Date(lm) : new Date();
    this.cache = { at: Date.now(), body, type, modified };
    return this.cache;
  }
}
