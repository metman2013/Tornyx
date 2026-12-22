// Davis Vantage Pro, Pro2 and Vue consoles, read directly like Cumulus and
// WeeWX do: through the console's data logger on a USB or serial cable
// (6510USB, 6510SER and the like), or a WeatherLink IP logger (6555) on the
// network, all of which speak Davis's serial protocol.
//
//   VANTAGE_PORT=COM3                 Windows (the logger's virtual COM port)
//   VANTAGE_PORT=/dev/ttyUSB0         Linux, Raspberry Pi, Docker (pass the device in)
//   VANTAGE_PORT=192.168.1.60         WeatherLink IP logger (port 22222)
//
// Live readings come from LOOP and LOOP2 packets every few seconds; on start
// the logger's archive memory fills in the last day or so (DMPAFT). Packet
// layouts follow Davis's "Vantage Serial Protocol" document as used by
// WeeWX's vantage driver. Everything is °F, mph, inHg; rain counts bucket tips.

// node:net, node:fs, node:tty and node:child_process are loaded when a logger is opened, not here:
// this file is also bundled in the Android app (via providers/index.js), where they don't exist.
import { normalizeRecord } from '../lib/normalize.js';
import { clean } from '../lib/convert.js';
import { localClock } from '../../web/js/cumulus.js';
import { dayKey } from '../../web/js/daily.js';

const ACK = 0x06, NAK = 0x21, RESEND = 0x15, ESC = 0x1b;
const TIP = [0.01, 0.2 / 25.4, 0.1 / 25.4]; // inches per tip: 0.01", 0.2 mm, 0.1 mm

// ------------------------------------------------------------ CRC (CCITT, as Davis uses)
const CRC_TABLE = (() => {
  const t = new Uint16Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i << 8;
    for (let j = 0; j < 8; j++) c = c & 0x8000 ? ((c << 1) ^ 0x1021) & 0xffff : (c << 1) & 0xffff;
    t[i] = c;
  }
  return t;
})();
export function crc16(buf, crc = 0) {
  for (const b of buf) crc = (CRC_TABLE[(crc >> 8) ^ b] ^ (crc << 8)) & 0xffff;
  return crc;
}
/** Data followed by its CRC, most significant byte first (how the console wants it). */
export function withCrc(data) {
  const c = crc16(data);
  return Buffer.concat([Buffer.from(data), Buffer.from([c >> 8, c & 0xff])]);
}

// ------------------------------------------------------------ packets
const u8 = (b, o, dash = 0xff) => (b[o] === dash ? undefined : b[o]);
const u16 = (b, o, dash = 0x7fff) => { const v = b.readUInt16LE(o); return v === dash ? undefined : v; };
const s16 = (b, o, dash = 0x7fff) => { const v = b.readInt16LE(o); return v === dash ? undefined : v; };
const div = (v, d) => (v === undefined ? undefined : v / d);
const dir = (v) => (v === undefined || v === 0 || v === 0x7fff ? undefined : v === 360 ? 0 : v);
const rain = (v, tip) => (v === undefined || v === 0xffff ? undefined : Math.round(v * tip * 1000) / 1000);
// Whole-degree temperatures in LOOP2 use 255 in the low byte for "no reading".
const deg = (b, o) => { const v = b.readInt16LE(o); return (v & 0xff) === 0xff ? undefined : v; };

/** One LOOP (type 0) or LOOP2 (type 1) packet -> Tornyx fields. */
export function parseLoop(b, tip = 0.01) {
  if (b.length < 99 || b.toString('latin1', 0, 3) !== 'LOO' || crc16(b.subarray(0, 99)) !== 0) return null;
  const common = {
    baromrelin: div(u16(b, 7, 0), 1000), tempf: div(s16(b, 12), 10), humidity: u8(b, 33),
    winddir: dir(b.readUInt16LE(16)), hourlyrainin: rain(b.readUInt16LE(41), tip),
    uv: div(u8(b, 43), 10), solarradiation: u16(b, 44), eventrainin: rain(b.readUInt16LE(46), tip),
    dailyrainin: rain(b.readUInt16LE(50), tip),
  };
  if (b[4] === 0) {
    return {
      ...common, type: 1,
      tempinf: div(s16(b, 9), 10), humidityin: u8(b, 11), windspeedmph: u8(b, 14), _wind10: u8(b, 15),
      monthlyrainin: rain(b.readUInt16LE(52), tip), yearlyrainin: rain(b.readUInt16LE(54), tip),
      battout: b[86] & 1 ? 0 : 1,
    };
  }
  if (b[4] === 1) {
    return {
      ...common, type: 2,
      windspeedmph: div(u16(b, 20, 0xffff), 10) ?? u8(b, 14), // 2-minute average
      windgustmph: u16(b, 22, 0xff),
      dewPoint: deg(b, 30), _heat: deg(b, 35), _chill: deg(b, 37),
    };
  }
  return null;
}

/** One 52-byte archive record (rev B) -> Tornyx fields, or null if unused / old format. */
export function parseArchive(b, tip, clock) {
  if (b.length < 52 || b[42] !== 0x00) return null;
  const ds = b.readUInt16LE(0), ts = b.readUInt16LE(2);
  if (ds === 0xffff || ds === 0) return null;
  const y = (ds >> 9) + 2000, mo = (ds >> 5) & 0x0f, d = ds & 0x1f, hh = Math.floor(ts / 100), mm = ts % 100;
  if (!mo || mo > 12 || !d || hh > 23 || mm > 59) return null;
  return {
    dateutc: clock(y, mo, d, hh, mm),
    tempf: div(s16(b, 4), 10), _rain: b.readUInt16LE(10) === 0xffff ? 0 : b.readUInt16LE(10) * tip, hourlyrainin: rain(b.readUInt16LE(12), tip),
    baromrelin: div(u16(b, 14, 0), 1000), solarradiation: u16(b, 16), tempinf: div(s16(b, 20), 10),
    humidityin: u8(b, 22), humidity: u8(b, 23), windspeedmph: u8(b, 24), windgustmph: b[25],
    winddir: b[27] === 0xff ? undefined : b[27] * 22.5, uv: div(u8(b, 28), 10),
  };
}

const finish = (r) => { const o = {}; for (const [k, v] of Object.entries(r)) if (!k.startsWith('_') && k !== 'type' && v !== undefined) o[k] = v; return normalizeRecord(clean(o)); };

/** Archive records -> history, with a daily rain total that resets at local midnight. */
export function archiveToHistory(recs, tz) {
  recs = recs.filter(Boolean).sort((a, b) => a.dateutc - b.dateutc);
  let day = '', total = 0;
  return recs.map((r) => {
    const k = dayKey(r.dateutc, tz);
    if (k !== day) { day = k; total = 0; }
    total += r._rain || 0;
    return finish({ ...r, dailyrainin: Math.round(total * 1000) / 1000 });
  });
}

// ------------------------------------------------------------ connection
/** "192.168.1.60", "logger.lan:22222" -> { host, port }; "COM3", "/dev/ttyUSB0" -> null. */
export function networkAddress(s) {
  s = String(s || '').trim().replace(/^tcp:\/\//i, '');
  if (/^com\d+$/i.test(s) || s.startsWith('/') || s.startsWith('\\\\')) return null;
  const m = /^\[?([^\]]+?)\]?(?::(\d+))?$/.exec(s);
  return m ? { host: m[1], port: Number(m[2] || 22222) } : null;
}

async function openSerial(path) {
  // The desktop app hands over the serialport module; a server with it installed can use it too.
  let SerialPort = globalThis.__vortexSerialPort;
  if (!SerialPort) { try { ({ SerialPort } = await import('serialport')); } catch { /* not installed */ } }
  if (SerialPort) {
    const port = new SerialPort({ path, baudRate: 19200, autoOpen: false });
    await new Promise((ok, fail) => port.open((e) => (e ? fail(e) : ok())));
    return { on: (fn) => port.on('data', fn), onClose: (fn) => { port.on('close', fn); port.on('error', fn); }, write: (b) => port.write(b), close: () => port.close(() => {}) };
  }
  if (process.platform === 'win32' || process.platform === 'darwin') {
    throw new Error('reading a serial port needs the Tornyx desktop app on this computer');
  }
  // Linux (Raspberry Pi, VM, Docker with the device passed in): set the line up with stty.
  const [{ spawnSync }, { default: fs }, { default: tty }] = await Promise.all([import('node:child_process'), import('node:fs'), import('node:tty')]);
  const r = spawnSync('stty', ['-F', path, '19200', 'raw', '-echo']); // raw: 8 bits, no parity, no flow control
  if (r.error || r.status !== 0) throw new Error(`can't set up ${path}: ${(r.stderr || '').toString().trim() || r.error?.message || 'stty failed'} (is the device passed to the container, and may Tornyx use it? See the Davis section of the README)`);
  for (const opt of ['clocal', '-cstopb', '-crtscts']) spawnSync('stty', ['-F', path, opt]); // not every stty knows all of these
  const fd = fs.openSync(path, fs.constants.O_RDWR | (fs.constants.O_NOCTTY || 0));
  const rs = new tty.ReadStream(fd);
  rs.setRawMode?.(true);
  return {
    on: (fn) => rs.on('data', fn),
    onClose: (fn) => { rs.on('close', fn); rs.on('error', fn); },
    write: (b) => fs.writeSync(fd, b),
    close: () => { try { rs.destroy(); } catch { /* closed */ } },
  };
}

async function openTcp({ host, port }) {
  const { default: net } = await import('node:net');
  const sock = net.connect({ host, port });
  await new Promise((ok, fail) => { sock.once('connect', ok); sock.once('error', fail); sock.setTimeout(10_000, () => sock.destroy(new Error('connection timed out'))); });
  sock.setTimeout(0);
  sock.setNoDelay(true);
  return { on: (fn) => sock.on('data', fn), onClose: (fn) => { sock.on('close', fn); sock.on('error', fn); }, write: (b) => sock.write(b), close: () => sock.destroy() };
}

/** A byte stream with "read exactly n bytes (or time out)". */
export class Link {
  constructor(io) {
    this.io = io; this.buf = Buffer.alloc(0); this.wait = null; this.closed = false;
    io.on((chunk) => { this.buf = Buffer.concat([this.buf, chunk]); this.wait?.(); });
    io.onClose(() => { this.closed = true; this.wait?.(); });
  }
  flush() { this.buf = Buffer.alloc(0); }
  write(b) { if (this.closed) throw new Error('connection closed'); this.io.write(typeof b === 'string' ? Buffer.from(b, 'latin1') : b); }
  async read(n, ms = 4000) {
    const end = Date.now() + ms;
    while (this.buf.length < n) {
      if (this.closed) throw new Error('connection closed');
      const left = end - Date.now();
      if (left <= 0) throw new Error('the console did not answer');
      await new Promise((ok) => { const t = setTimeout(ok, left); this.wait = () => { clearTimeout(t); ok(); }; });
      this.wait = null;
    }
    const out = this.buf.subarray(0, n);
    this.buf = this.buf.subarray(n);
    return out;
  }
  close() { this.closed = true; this.io.close(); }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** The protocol: wake-up, LOOP/LOOP2, EEPROM and archive download. */
export class Console {
  constructor(link) { this.link = link; this.lps = true; this.tip = undefined; }

  async wake() {
    for (let i = 0; i < 3; i++) {
      this.link.flush();
      this.link.write('\n');
      try {
        const r = await this.link.read(2, 1200);
        if (r[0] === 0x0a && r[1] === 0x0d) return;
      } catch { /* try again */ }
      await sleep(300);
    }
    throw new Error('the console did not wake up (check the cable, the port, and that no other program is using it)');
  }

  async ack(ms = 2000) {
    const end = Date.now() + ms;
    for (;;) {
      const b = (await this.link.read(1, Math.max(1, end - Date.now())))[0];
      if (b === ACK) return true;
      if (b === NAK) return false;
    }
  }

  async rainTip() {
    if (this.tip !== undefined) return this.tip;
    await this.wake();
    this.link.write('EEBRD 2B 01\n');
    this.tip = 0.01;
    if (await this.ack()) {
      const b = await this.link.read(3);
      if (crc16(b) === 0) this.tip = TIP[(b[0] & 0x30) >> 4] ?? 0.01;
    }
    return this.tip;
  }

  /** Current conditions from one LOOP and (if the console has it) one LOOP2 packet. */
  async current() {
    const tip = await this.rainTip();
    await this.wake();
    let n = 1;
    if (this.lps) {
      this.link.write('LPS 3 2\n'); // one LOOP and one LOOP2
      if (await this.ack().catch(() => false)) n = 2;
      else { this.lps = false; await this.wake(); }
    }
    if (n === 1) { this.link.write('LOOP 1\n'); if (!(await this.ack())) throw new Error('the console refused LOOP'); }
    const got = {};
    for (let i = 0; i < n; i++) {
      const p = parseLoop(await this.link.read(99, 5000), tip);
      if (!p) throw new Error('a packet from the console failed its check');
      got[p.type] = p;
    }
    const l1 = got[1] || {}, l2 = got[2] || {};
    const r = { ...l1, ...Object.fromEntries(Object.entries(l2).filter(([, v]) => v !== undefined)) };
    if (r.windgustmph === undefined && l1.windspeedmph !== undefined) r.windgustmph = l1.windspeedmph;
    if (l2.type) {
      // The console's own heat index / wind chill as "feels like".
      const t = r.tempf;
      if (l2._heat !== undefined && t !== undefined && l2._heat > t + 0.5) r.feelsLike = l2._heat;
      else if (l2._chill !== undefined && t !== undefined && l2._chill < t - 0.5) r.feelsLike = l2._chill;
    }
    r.dateutc = Date.now();
    return finish(r);
  }

  /** Archive records logged after a local time (y, mo, d, hh, mm), as parsed records. */
  async archiveSince([y, mo, d, hh, mm], clock) {
    const tip = await this.rainTip();
    await this.wake();
    this.link.write('DMPAFT\n');
    if (!(await this.ack())) throw new Error('the console refused DMPAFT');
    const stamp = Buffer.alloc(4);
    stamp.writeUInt16LE(d + mo * 32 + (y - 2000) * 512, 0);
    stamp.writeUInt16LE(hh * 100 + mm, 2);
    this.link.write(withCrc(stamp));
    if (!(await this.ack())) throw new Error('the console refused the archive date');
    const head = await this.link.read(6);
    if (crc16(head) !== 0) throw new Error('archive header failed its check');
    const pages = head.readUInt16LE(0);
    let first = head.readUInt16LE(2);
    const out = [];
    let last = 0;
    for (let p = 0; p < pages; p++) {
      this.link.write(Buffer.from([ACK]));
      let page = await this.link.read(267, 5000);
      for (let tries = 0; crc16(page) !== 0 && tries < 3; tries++) { this.link.write(Buffer.from([RESEND])); page = await this.link.read(267, 5000); }
      if (crc16(page) !== 0) { this.link.write(Buffer.from([ESC])); throw new Error('archive page failed its check'); }
      for (let i = first; i < 5; i++) {
        const rec = parseArchive(page.subarray(1 + 52 * i, 53 + 52 * i), tip, clock);
        if (!rec || rec.dateutc < last - 2 * 3600e3) { // unused memory, or wrapped round to old records
          if (p < pages - 1) this.link.write(Buffer.from([ESC]));
          return out;
        }
        last = rec.dateutc;
        out.push(rec);
      }
      first = 0;
    }
    return out;
  }
}

export default {
  id: 'vantage',
  label: 'Davis Vantage console (data logger)',
  pollSeconds: 10,
  minSeconds: 5,
  env: ['VANTAGE_PORT'],
  configured: (env) => Boolean(env.VANTAGE_PORT),
  create(env) {
    const where = String(env.VANTAGE_PORT).trim();
    const tz = env.TIMEZONE || undefined;
    let cons = null, opening = null, queue = Promise.resolve();
    const connect = async () => {
      if (cons && !cons.link.closed) return cons;
      opening ??= (async () => {
        const addr = networkAddress(where);
        const io = addr ? await openTcp(addr) : await openSerial(where);
        cons = new Console(new Link(io));
        return cons;
      })().finally(() => { opening = null; });
      return opening;
    };
    // One conversation with the console at a time; a failure closes the line so the next try reopens it.
    const run = (fn) => {
      const p = queue.then(async () => {
        const c = await connect();
        try { return await fn(c); } catch (e) { c.link.close(); cons = null; throw new Error(`Davis console on ${where}: ${e.message}`); }
      });
      queue = p.catch(() => {});
      return p;
    };
    return {
      async current() { return { info: {}, record: await run((c) => c.current()) }; },
      async history() {
        // From midnight yesterday, so yesterday's and today's rain totals are whole.
        const clock = localClock(tz);
        const y = dayKey(Date.now() - 86400e3, tz).split('-').map(Number);
        const recs = await run((c) => c.archiveSince([y[0], y[1], y[2], 0, 0], clock));
        return archiveToHistory(recs, tz);
      },
      /** Lets go of the port (another program can use it). */
      close() { cons?.link.close(); cons = null; },
    };
  },
};
