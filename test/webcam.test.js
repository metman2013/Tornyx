import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { webcamConfig, isPublicHttps, isFilePath, loadConfig, publicConfig } from '../server/lib/config.js';
import { WebcamRelay, imageType } from '../server/lib/webcam.js';
import { bust } from '../web/js/webcam.js';

const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(40, 1)]);
const PNG = Buffer.concat([Buffer.from([0x89]), Buffer.from('PNG\r\n\x1a\n'), Buffer.alloc(40)]);

test('webcam: internet pictures load directly, others go through the server', () => {
  assert.deepEqual(webcamConfig({ WEBCAM_URL: 'https://www.southbaybridge.com/webcam.jpg?current', WEBCAM_TITLE: 'Bridge' }),
    { title: 'Bridge', refresh: 60, url: 'https://www.southbaybridge.com/webcam.jpg?current' });
  for (const u of ['http://192.168.1.50/snap.jpg', 'https://192.168.1.5/a.jpg', 'https://cam.local/a.jpg', 'https://user:pw@cam.example.com/a.jpg',
    'C:\\Webcam\\webcam.jpg', '/data/webcam.jpg', '\\\\nas\\cam\\a.jpg', 'http://example.com/a.jpg']) {
    assert.equal(webcamConfig({ WEBCAM_URL: u }).src, 'webcam.jpg', u);
    assert.equal(webcamConfig({ WEBCAM_URL: u }).url, undefined, u); // the address stays on the server
  }
  assert.equal(webcamConfig({ WEBCAM_URL: 'https://x.example/a.jpg', WEBCAM_REFRESH: '5' }).refresh, 10);
  assert.ok(isFilePath('C:/Webcam/a.jpg') && isFilePath('file:///tmp/a.jpg') && !isFilePath('https://a.example/x.jpg'));
  assert.ok(isPublicHttps('https://a.example/x.jpg') && !isPublicHttps('https://10.0.0.2/x.jpg') && !isPublicHttps('https://[fd00::1]/x.jpg'));
});

test('webcam and YouTube camera can both be on', () => {
  const pub = publicConfig(loadConfig({ CAMERA_ENABLED: 'true', CAMERA_URL: 'https://youtu.be/dQw4w9WgXcQ', WEBCAM_ENABLED: 'true', WEBCAM_URL: '/data/webcam.jpg' }));
  assert.equal(pub.camera.url, 'https://youtu.be/dQw4w9WgXcQ');
  assert.deepEqual(pub.webcam, { title: '', refresh: 60, src: 'webcam.jpg' });
  assert.equal(publicConfig(loadConfig({ WEBCAM_URL: '/data/webcam.jpg' })).webcam, null); // off unless enabled
});

test('imageType knows pictures by their first bytes', () => {
  assert.equal(imageType(JPEG), 'image/jpeg');
  assert.equal(imageType(PNG), 'image/png');
  assert.equal(imageType(Buffer.from('{"ADMIN_PASSWORD":"x","more":"text"}')), null);
});

test('WebcamRelay: a file, re-read when it changes, never a non-picture', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'tornyx-webcam-'));
  try {
    const file = path.join(dir, 'webcam.jpg');
    await fs.writeFile(file, JPEG);
    const r = new WebcamRelay({ source: file, maxAgeMs: 0 });
    const a = await r.get();
    assert.equal(a.type, 'image/jpeg');
    await fs.writeFile(file, PNG);
    await fs.utimes(file, new Date(), new Date(Date.now() + 5000));
    assert.equal((await r.get()).type, 'image/png');
    const secret = path.join(dir, 'settings.jpg');
    await fs.writeFile(secret, '{"ADMIN_PASSWORD":"hunter2","x":1}');
    await assert.rejects(new WebcamRelay({ source: secret }).get(), /not a JPEG/);
    await assert.rejects(new WebcamRelay({ source: '' }).get(), (e) => e.status === 404);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('WebcamRelay: a camera address, fetched once for many viewers', async () => {
  let calls = 0;
  const fetchImpl = async () => { calls++; await new Promise((r) => setTimeout(r, 20)); return new Response(JPEG, { headers: { 'last-modified': 'Thu, 17 Dec 2026 12:00:00 GMT' } }); };
  const r = new WebcamRelay({ source: 'http://192.168.1.50/snap.jpg', fetchImpl });
  const [a, b] = await Promise.all([r.get(), r.get()]);
  await r.get();
  assert.equal(calls, 1);
  assert.equal(a, b);
  assert.equal(a.modified.toISOString(), '2026-12-17T12:00:00.000Z');
  const html = new WebcamRelay({ source: 'http://x/', fetchImpl: async () => new Response('<html>login</html>') });
  await assert.rejects(html.get(), /did not send/);
});

test('bust keeps the picture address’s own query', () => {
  assert.equal(bust('https://a.example/webcam.jpg?current', 5), 'https://a.example/webcam.jpg?current&_=5');
  assert.equal(bust('api/webcam.jpg', 5), 'api/webcam.jpg?_=5');
});
