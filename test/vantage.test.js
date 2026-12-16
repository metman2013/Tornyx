import test from 'node:test';
import assert from 'node:assert/strict';
import { crc16, withCrc, parseLoop, networkAddress } from '../server/providers/vantage.js';
import { fakeConsole, loop1, arc } from './fake-vantage.js';
import { PROVIDERS, resolveSource } from '../server/providers/index.js';

test('CRC as the console computes it', () => {
  assert.equal(crc16(withCrc(Buffer.from('hello'))), 0);
  assert.equal(crc16(Buffer.from('123456789')), 0x31c3); // CRC-16/XMODEM check value
  assert.equal(parseLoop(Buffer.alloc(99)), null);
  const bad = loop1(); bad[20] ^= 1;
  assert.equal(parseLoop(bad), null);
});

test('where the console is', () => {
  assert.deepEqual(networkAddress('192.168.1.60'), { host: '192.168.1.60', port: 22222 });
  assert.deepEqual(networkAddress('tcp://logger.lan:4000'), { host: 'logger.lan', port: 4000 });
  assert.equal(networkAddress('COM3'), null);
  assert.equal(networkAddress('/dev/ttyUSB0'), null);
  assert.equal(resolveSource({ VANTAGE_PORT: 'COM3' }).provider, 'vantage');
  assert.equal(resolveSource({ DATA_SOURCE: 'davis-usb' }).provider, 'vantage');
});

test('Vantage console: LOOP + LOOP2 readings, rain collector size from the console', async () => {
  const { srv, port, log } = await fakeConsole();
  const api = PROVIDERS.vantage.create({ VANTAGE_PORT: `127.0.0.1:${port}` });
  try {
    const { record: r } = await api.current();
    assert.equal(r.tempf, -3.5);
    assert.equal(r.baromrelin, 29.872);
    assert.equal(r.humidity, 81);
    assert.equal(r.tempinf, 71.2);
    assert.equal(r.windspeedmph, 6.4);   // 2-minute average from LOOP2
    assert.equal(r.windgustmph, 18);
    assert.equal(r.winddir, 270);
    assert.equal(r.dewPoint, -9);
    assert.equal(r.feelsLike, -14);      // the console's wind chill
    assert.equal(r.uv, undefined);
    assert.equal(r.solarradiation, undefined);
    assert.equal(r.dailyrainin, Math.round(20 * 0.2 / 25.4 * 1000) / 1000);
    assert.equal(r.monthlyrainin, Math.round(100 * 0.2 / 25.4 * 1000) / 1000);
    assert.equal(r.battout, 1);
    // a second poll reuses the connection
    await api.current();
    api.close();
    assert.equal(log.filter((c) => c === 'EEBRD 2B 01').length, 1);
  } finally { srv.close(); }
});

test('older consoles without LPS fall back to LOOP', async () => {
  const { srv, port, log } = await fakeConsole({ lps: false });
  try {
    const api = PROVIDERS.vantage.create({ VANTAGE_PORT: `127.0.0.1:${port}` });
    const { record: r } = await api.current();
    api.close();
    assert.equal(r.tempf, -3.5);
    assert.equal(r.windspeedmph, 9);
    assert.ok(log.includes('LOOP 1'));
  } finally { srv.close(); }
});

test('archive download fills in history, with rain reset at midnight', async () => {
  const now = new Date();
  const y = new Date(now.getTime() - 86400e3);
  const recs = [];
  for (let h = 20; h < 24; h++) recs.push(arc(y.getFullYear(), y.getMonth() + 1, y.getDate(), h, 0, 50 + h, 2));
  for (let h = 0; h < 3; h++) recs.push(arc(now.getFullYear(), now.getMonth() + 1, now.getDate(), h, 0, 40 + h, 1));
  recs.push(arc(2020, 1, 1, 0, 0, 10, 0)); // old record after the wrap: the end
  const { srv, port } = await fakeConsole({ records: recs });
  try {
    const api = PROVIDERS.vantage.create({ VANTAGE_PORT: `127.0.0.1:${port}` });
    const h = await api.history();
    api.close();
    assert.equal(h.length, 7);
    assert.equal(h[0].tempf, 70);
    assert.equal(h[0].winddir, 270);
    assert.equal(h[0].windgustmph, 12);
    assert.equal(h[0].baromrelin, 30.01);
    assert.equal(h[3].dailyrainin, Math.round(8 * 0.2 / 25.4 * 1000) / 1000);
    assert.equal(h[4].dailyrainin, Math.round(0.2 / 25.4 * 1000) / 1000); // new day
    assert.equal(new Date(h[4].dateutc).getHours(), 0);
  } finally { srv.close(); }
});
