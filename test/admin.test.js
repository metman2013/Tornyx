import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createAdmin } from '../server/lib/admin.js';
import { sameValue } from '../server/lib/overrides.js';

// fetch() won't send a custom Host header; plain http.get does.
const rawGet = (url, headers) => new Promise((resolve, reject) => {
  http.get(url, { headers }, (res) => { res.resume(); resolve({ status: res.statusCode }); }).on('error', reject);
});

async function withServer(opts, fn) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'vortex-admin-'));
  const admin = createAdmin({ dataDir: dir, log: () => {}, env: { ...opts.env }, version: 'test' });
  const srv = http.createServer(async (req, res) => { if (!(await admin.handle(req, res, new URL(req.url, 'http://x')))) { res.writeHead(404); res.end(); } });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const req = (p, { headers = {}, body, method } = {}) => (headers.host ? rawGet(base + p, headers) : fetch(base + p, {
    method: method || (body ? 'POST' : 'GET'),
    headers: body ? { 'content-type': 'application/json', 'x-vortex-admin': '1', ...headers } : headers,
    body: body && JSON.stringify(body),
  }));
  try { await fn(req); } finally { srv.close(); await fs.rm(dir, { recursive: true }); }
}

test('settings page: home network only', () => withServer({}, async (req) => {
  assert.equal((await req('/admin/api/state')).status, 200);
  assert.equal((await req('/admin/api/state', { headers: { 'cf-connecting-ip': '203.0.113.9' } })).status, 403, 'through the tunnel');
  assert.equal((await req('/admin/api/state', { headers: { 'x-forwarded-for': '203.0.113.9' } })).status, 403, 'public address via a proxy');
  assert.equal((await req('/admin/api/state', { headers: { 'x-forwarded-for': '192.168.1.20' } })).status, 200, 'LAN address via a proxy');
  assert.equal((await req('/admin/api/state', { headers: { host: 'evil.example.com' } })).status, 403, 'DNS rebinding');
  assert.equal((await req('/admin/api/state', { headers: { host: 'nas.local:8082' } })).status, 200);
  assert.equal((await req('/admin/api/state', { headers: { host: 'nas:8082' } })).status, 200);
}));

test('settings page: changes need the page’s own header; no CORS', () => withServer({}, async (req) => {
  const r = await req('/admin/api/restart', { method: 'POST', headers: { 'content-type': 'text/plain' } });
  assert.equal(r.status, 403);
  assert.equal(r.headers.get('access-control-allow-origin'), null);
  const o = await req('/admin/api/restart', { method: 'POST', body: {}, headers: { origin: 'https://evil.example.com' } });
  assert.equal(o.status, 403);
}));

test('settings page: optional password, sessions, lockout', () => withServer({}, async (req) => {
  let st = await (await req('/admin/api/state')).json();
  assert.equal(st.passwordSet, false);
  assert.equal(st.signedIn, true);
  assert.equal((await req('/admin/api/password', { body: { password: 'short' } })).status, 400);
  const set = await req('/admin/api/password', { body: { password: 'correct horse' } });
  assert.equal(set.status, 200);
  const cookie = set.headers.get('set-cookie').split(';')[0];
  assert.match(set.headers.get('set-cookie'), /HttpOnly; SameSite=Strict/);
  assert.equal((await req('/admin/api/settings')).status, 401, 'no cookie');
  assert.equal((await req('/admin/api/settings', { headers: { cookie } })).status, 200);
  const view = await (await req('/admin/api/settings', { headers: { cookie } })).json();
  assert.ok(Object.keys(view.env).every((k) => !/_KEY$/.test(k) || view.env[k] === ''), 'keys are never sent back');
  for (let i = 0; i < 5; i++) assert.equal((await req('/admin/api/login', { body: { password: 'nope' } })).status, 403);
  assert.equal((await req('/admin/api/login', { body: { password: 'correct horse' } })).status, 429, 'locked out after 5 tries');
}));

test('settings page: ADMIN_PASSWORD and ADMIN_ENABLED', async () => {
  await withServer({ env: { ADMIN_PASSWORD: 'from-the-container' } }, async (req) => {
    const st = await (await req('/admin/api/state')).json();
    assert.equal(st.passwordSet, true);
    assert.equal((await req('/admin/api/login', { body: { password: 'from-the-container' } })).status, 200);
  });
  await withServer({ env: { ADMIN_ENABLED: 'false' } }, async (req) => {
    assert.equal((await req('/admin/')).status, 404);
  });
});

test('sameValue: unchanged defaults are not saved', () => {
  assert.ok(sameValue('UNITS', 'imperial', ''));
  assert.ok(sameValue('NWS_ALERTS', 'true', 'TRUE'));
  assert.ok(!sameValue('CAMERA_ENABLED', 'true', ''));
  assert.ok(!sameValue('CAMERA_URL', 'x', ''));
});

test('gear button: offered to the home network only', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'vortex-admin-'));
  const a = createAdmin({ dataDir: dir, log: () => {}, env: {} });
  const req = (headers = {}, ip = '192.168.1.5') => ({ headers: { host: '192.168.1.10:8082', ...headers }, socket: { remoteAddress: ip } });
  assert.equal(a.offerTo(req()), true);
  assert.equal(a.offerTo(req({ 'cf-connecting-ip': '203.0.113.9' }, '172.18.0.3')), false, 'tunnel');
  assert.equal(a.offerTo(req({}, '203.0.113.9')), false, 'public');
  assert.equal(createAdmin({ dataDir: dir, log: () => {}, env: { ADMIN_ENABLED: 'false' } }).offerTo(req()), false);
  await fs.rm(dir, { recursive: true });
});
