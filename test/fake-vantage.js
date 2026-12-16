// A pretend Davis Vantage console for tests: LOOP/LOOP2 packets, the
// rain-collector EEPROM byte and DMPAFT archive pages, over TCP like a
// WeatherLink IP logger.
import net from 'node:net';
import { crc16, withCrc } from '../server/providers/vantage.js';

const seal = (b) => { const c = crc16(b.subarray(0, 97)); b[97] = c >> 8; b[98] = c & 0xff; return b; };

// LOOP / LOOP2 packets as a Vantage Pro2 sends them (0.2 mm rain collector).
export function loop1() {
  const b = Buffer.alloc(99, 0);
  b.write('LOO', 0, 'latin1'); b[3] = 0; b[4] = 0;
  b.writeUInt16LE(29872, 7);   // 29.872 inHg
  b.writeInt16LE(712, 9);      // inside 71.2 °F
  b[11] = 38;
  b.writeInt16LE(-35, 12);     // outside -3.5 °F
  b[14] = 9; b[15] = 7;
  b.writeUInt16LE(270, 16);
  b[33] = 81;
  b.writeUInt16LE(10, 41);     // 10 tips/h
  b[43] = 0xff;                // no UV sensor
  b.writeUInt16LE(0x7fff, 44); // no solar sensor
  b.writeUInt16LE(25, 46);     // storm
  b.writeUInt16LE(20, 50);     // day: 20 tips = 4 mm
  b.writeUInt16LE(100, 52); b.writeUInt16LE(1000, 54);
  b[86] = 0;                   // transmitter battery fine
  b[95] = 0x0a; b[96] = 0x0d;
  return seal(b);
}
function loop2() {
  const b = Buffer.alloc(99, 0);
  b.write('LOO', 0, 'latin1'); b[4] = 1;
  b.writeUInt16LE(29872, 7); b.writeInt16LE(-35, 12); b[14] = 9;
  b.writeUInt16LE(270, 16);
  b.writeUInt16LE(72, 18); b.writeUInt16LE(64, 20);  // 10-min 7.2, 2-min 6.4 mph
  b.writeUInt16LE(18, 22); b.writeUInt16LE(280, 24); // gust 18 mph
  b.writeInt16LE(-9, 30);                            // dew point
  b[33] = 81;
  b.writeInt16LE(0x00ff, 35);                        // heat index: none
  b.writeInt16LE(-14, 37);                           // wind chill
  b.writeUInt16LE(10, 41); b[43] = 0xff; b.writeUInt16LE(0x7fff, 44);
  b.writeUInt16LE(25, 46); b.writeUInt16LE(20, 50);
  b[95] = 0x0a; b[96] = 0x0d;
  return seal(b);
}
// An archive record (rev B) at local y-m-d hh:mm.
export function arc(y, m, d, hh, mm, temp, tips) {
  const b = Buffer.alloc(52, 0);
  b.writeUInt16LE(d + m * 32 + (y - 2000) * 512, 0); b.writeUInt16LE(hh * 100 + mm, 2);
  b.writeInt16LE(temp * 10, 4); b.writeUInt16LE(tips, 10); b.writeUInt16LE(0, 12);
  b.writeUInt16LE(30010, 14); b.writeUInt16LE(0x7fff, 16); b.writeInt16LE(700, 20);
  b[22] = 40; b[23] = 75; b[24] = 5; b[25] = 12; b[26] = 4; b[27] = 12; b[28] = 0xff; b[42] = 0;
  return b;
}

/** A pretend console on a TCP port, like a WeatherLink IP logger. */
export function fakeConsole({ lps = true, records = [] } = {}) {
  const log = [];
  const srv = net.createServer((s) => {
    let buf = '', mode = 'cmd', pages = [], page = 0;
    s.on('data', (d) => {
      if (mode === 'stamp') { // DMPAFT date + CRC
        if (crc16(d) !== 0) { s.write(Buffer.from([0x21])); return; }
        s.write(Buffer.from([0x06]));
        for (let i = 0; i < records.length; i += 5) {
          const p = Buffer.alloc(267, 0xff); p[0] = i / 5;
          records.slice(i, i + 5).forEach((r, j) => r.copy(p, 1 + 52 * j));
          const c = crc16(p.subarray(0, 265)); p[265] = c >> 8; p[266] = c & 0xff;
          pages.push(p);
        }
        s.write(withCrc(Buffer.from([pages.length, 0, 0, 0])));
        mode = 'pages'; return;
      }
      if (mode === 'pages') { if (d[0] === 0x06 && page < pages.length) s.write(pages[page++]); if (d[0] === 0x1b) mode = 'cmd'; if (page >= pages.length) mode = 'cmd'; return; }
      buf += d.toString('latin1');
      while (buf.includes('\n')) {
        const i = buf.indexOf('\n'); const cmd = buf.slice(0, i); buf = buf.slice(i + 1);
        log.push(cmd);
        if (cmd === '') s.write('\n\r');
        else if (cmd === 'EEBRD 2B 01') s.write(Buffer.concat([Buffer.from([0x06]), withCrc(Buffer.from([0x10]))])); // 0.2 mm
        else if (cmd === 'LPS 3 2') { if (lps) { s.write(Buffer.from([0x06])); s.write(loop1()); setTimeout(() => s.write(loop2()), 30); } else s.write(Buffer.from([0x21])); }
        else if (cmd === 'LOOP 1') { s.write(Buffer.from([0x06])); s.write(loop1()); }
        else if (cmd === 'DMPAFT') { s.write(Buffer.from([0x06])); mode = 'stamp'; }
      }
    });
  });
  return new Promise((r) => srv.listen(0, '127.0.0.1', () => r({ srv, port: srv.address().port, log })));
}

