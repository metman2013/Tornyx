import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { parseTarget, Uploader, sftpError, plainError } from '../server/lib/upload.js';
import { wviewName, reportNames, ReportWriter } from '../server/lib/reports.js';

// A tiny FTP server (passive mode, plain FTP) that keeps uploads in memory.
function fakeFtp({ user = 'wx', password = 'pw' } = {}) {
  const files = new Map();
  const dirs = new Set(['']);
  const server = net.createServer((c) => {
    let cwd = '';
    let who = '';
    let data = null;
    const say = (l) => c.write(l + '\r\n');
    say('220 fake ftp');
    let buf = '';
    c.on('data', async (d) => {
      buf += d;
      let i;
      while ((i = buf.indexOf('\r\n')) >= 0) {
        const line = buf.slice(0, i); buf = buf.slice(i + 2);
        const [cmd, ...rest] = line.split(' '); const arg = rest.join(' ');
        if (cmd === 'USER') { who = arg; say('331 password please'); }
        else if (cmd === 'PASS') say(who === user && arg === password ? '230 in' : '530 Login incorrect.');
        else if (cmd === 'TYPE') say('200 ok');
        else if (cmd === 'CWD') { const next = arg === '/' ? '' : [cwd, arg].filter(Boolean).join('/'); if (dirs.has(next)) { cwd = next; say('250 ok'); } else say('550 no such folder'); }
        else if (cmd === 'MKD') { dirs.add([cwd, arg].filter(Boolean).join('/')); say('257 made'); }
        else if (cmd === 'EPSV') say('500 not here'); // makes the client fall back to PASV
        else if (cmd === 'PASV') {
          data = await new Promise((resolve) => {
            const ds = net.createServer((sock) => { const chunks = []; sock.on('data', (x) => chunks.push(x)); sock.on('end', () => { ds.close(); data.done(Buffer.concat(chunks).toString()); }); });
            ds.listen(0, '127.0.0.1', () => {
              const p = ds.address().port;
              const entry = { done: null };
              say(`227 Entering Passive Mode (127,0,0,1,${p >> 8},${p & 255})`);
              resolve(entry);
            });
          });
        } else if (cmd === 'STOR') {
          const name = [cwd, arg].filter(Boolean).join('/');
          data.done = (text) => { files.set(name, text); say('226 stored'); };
          say('150 send it');
        } else if (cmd === 'QUIT') { say('221 bye'); c.end(); }
        else say('502 not done here');
      }
    });
    c.on('error', () => {});
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ port: server.address().port, files, close: () => server.close() })));
}

test('wview names and NOAA_NAMES', () => {
  assert.equal(wviewName('NOAAMO1226.txt'), 'NOAA-2026-12.txt');
  assert.equal(wviewName('NOAAYR2026.txt'), 'NOAA-2026.txt');
  assert.deepEqual(reportNames('NOAAMO0127.txt'), ['NOAAMO0127.txt']);
  assert.deepEqual(reportNames('NOAAMO0127.txt', 'WVIEW'), ['NOAA-2027-01.txt']);
  assert.deepEqual(reportNames('NOAAYR2026.txt', 'both'), ['NOAAYR2026.txt', 'NOAA-2026.txt']);
});

test('the report writer uses wview names and serves them', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'noaa-'));
  const day = (d, hi, lo) => ({ th: hi, tl: lo, ta: (hi + lo) / 2, n: 288, c: 1 });
  const days = { '2026-11-30': day(1, 50, 30), '2026-12-01': day(1, 45, 28), '2026-12-02': day(2, 47, 31) };
  const w = new ReportWriter({ dataDir: dir, names: 'wview' });
  await w.update({ days, units: 'imperial', tz: 'America/Chicago', name: 'Test' });
  const names = (await fs.readdir(path.join(dir, 'reports'))).sort();
  assert.deepEqual(names, ['NOAA-2026-11.txt', 'NOAA-2026-12.txt', 'NOAA-2026.txt']);
  assert.deepEqual([...w.texts().keys()].sort(), names);
  assert.ok(w.file('NOAA-2026-12.txt'));
  assert.ok(w.file('NOAAMO1226.txt'));
  assert.equal(w.file('../settings.json'), null);
  assert.equal(w.file('NOAA-2026-12.txt.tmp'), null);
});

test('upload addresses', () => {
  assert.deepEqual(parseTarget('ftp://ftp.example.com/public_html/weather', 'me'),
    { protocol: 'ftp', host: 'ftp.example.com', port: 21, dir: 'public_html/weather', user: 'me', password: '' });
  const s = parseTarget('sftp://me@example.com:2222//var/www/noaa');
  assert.equal(s.port, 2222); assert.equal(s.user, 'me'); assert.equal(s.dir, '/var/www/noaa');
  assert.equal(parseTarget('ftps://h').dir, '');
  assert.equal(parseTarget('ftp://h/x').user, 'anonymous');
  assert.throws(() => parseTarget('http://example.com/x'), /ftp:\/\/, ftps:\/\/ or sftp:\/\//);
  assert.throws(() => parseTarget('not an address'), /valid address/);
  assert.equal(parseTarget('ftp://h/a/../b').dir, 'b'); // the URL parser resolves ..
  assert.throws(() => parseTarget('ftp://h/a%2F..%2F..%2Fb'), /can’t be used/);
  const u = new Uploader({ url: 'ftps://user:secret@ftp.example.com:990/w', localDir: os.tmpdir(), dataDir: os.tmpdir() });
  assert.equal(u.describe(), 'ftps://user@ftp.example.com:990/w');
  assert.equal(u.target.password, 'secret');
});

test('FTP uploads make folders and only send what changed', async () => {
  const ftp = await fakeFtp();
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'up-'));
  const make = () => new Uploader({ url: `ftp://127.0.0.1:${ftp.port}/public_html/noaa`, user: 'wx', password: 'pw', localDir: dir, dataDir: dir });
  try {
    const texts = new Map([['NOAA-2026-12.txt', 'dec\n'], ['NOAA-2026.txt', 'year\n']]);
    let u = make();
    assert.equal(await u.upload(texts), 2);
    assert.equal(u.status.ok, true);
    assert.equal(ftp.files.get('public_html/noaa/NOAA-2026-12.txt'), 'dec\n');
    assert.equal(await u.upload(texts), 0);
    texts.set('NOAA-2026-12.txt', 'dec, later\n');
    assert.equal(await u.upload(texts), 1);
    assert.equal(ftp.files.get('public_html/noaa/NOAA-2026-12.txt'), 'dec, later\n');
    u = make(); // after a restart it remembers what it sent
    assert.equal(await u.upload(texts), 0);
    const bad = new Uploader({ url: `ftp://127.0.0.1:${ftp.port}/x`, user: 'wx', password: 'wrong', localDir: dir + '-b', dataDir: dir });
    await fs.mkdir(dir + '-b');
    assert.equal(await bad.upload(texts), 0);
    assert.equal(bad.status.ok, false);
    assert.match(bad.status.error, /refused the user name or password/);
    assert.doesNotMatch(bad.status.error, /wrong/);
  } finally { ftp.close(); }
});

test('SFTP uploads: the commands sent to sftp', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'sftp-'));
  let call;
  const u = new Uploader({ url: 'sftp://example.com/public_html/noaa', user: 'me', key: '/keys/id', localDir: dir, dataDir: dir, run: async (o) => { call = o; } });
  assert.equal(await u.upload(new Map([['NOAA-2026.txt', 'y']])), 1);
  assert.equal(call.key, '/keys/id');
  assert.equal(call.target.user, 'me');
  assert.deepEqual(call.batch.trim().split('\n'), [
    `lcd "${dir.replace(/\\/g, '/')}"`, '-mkdir "public_html"', 'cd "public_html"', '-mkdir "noaa"', 'cd "noaa"', 'put "NOAA-2026.txt" "NOAA-2026.txt"', 'bye',
  ]);
  const failing = new Uploader({ url: 'sftp://example.com/x', user: 'me', localDir: dir + '-f', dataDir: dir, run: async () => { throw new Error('nope'); } });
  await fs.mkdir(dir + '-f');
  assert.equal(await failing.upload(new Map([['a.txt', 'a']])), 0);
  assert.equal(failing.status.error, 'nope');
});

test('error messages in plain words', () => {
  assert.match(sftpError('Warning: Permanently added x\nme@h: Permission denied (publickey,password).\nConnection closed\n'), /^The server refused the user name, password or key\./);
  assert.match(sftpError('ssh: Could not resolve hostname nope: Name or service not known\nConnection closed'), /couldn’t be found/);
  assert.equal(sftpError('Connection closed\n'), 'Connection closed');
  assert.match(plainError(Object.assign(new Error('connect ECONNREFUSED 1.2.3.4:21'), { code: 'ECONNREFUSED' })), /refused the connection/);
  assert.match(plainError(Object.assign(new Error('self-signed certificate'), { code: 'DEPTH_ZERO_SELF_SIGNED_CERT' })), /isn’t trusted/);
  assert.equal(plainError(new Error('other')), 'other');
});

test('copying to a folder (this computer or a NAS share)', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'copy-'));
  const local = path.join(dir, 'reports');
  await fs.mkdir(local);
  const dest = path.join(dir, 'nas', 'weather');
  const u = new Uploader({ folder: dest, localDir: local, dataDir: dir });
  assert.equal(u.describe(), dest);
  const texts = new Map([['NOAAMO1226.txt', 'dec\n'], ['NOAAYR2026.txt', 'year\n']]);
  assert.equal(await u.upload(texts), 2);
  assert.equal(await fs.readFile(path.join(dest, 'NOAAMO1226.txt'), 'utf8'), 'dec\n');
  assert.equal(await u.upload(texts), 0);
  // A web site and a folder keep separate records of what they have.
  const other = new Uploader({ folder: path.join(dir, 'second'), localDir: local, dataDir: dir });
  assert.equal(await other.upload(texts), 2);
  assert.notEqual(u.stateFile, other.stateFile);
  assert.throws(() => new Uploader({ folder: local, localDir: local, dataDir: dir }), /reports folder itself/);
  // A folder that can't be made: a file is in the way.
  await fs.writeFile(path.join(dir, 'blocked'), 'x');
  const bad = new Uploader({ folder: path.join(dir, 'blocked', 'sub'), localDir: local, dataDir: dir });
  assert.equal(await bad.upload(texts), 0);
  assert.match(bad.status.error, /can’t be made or reached/);
});
