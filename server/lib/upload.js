// Sends the NOAA reports to another web site, as wview and Cumulus do:
// NOAA_UPLOAD_URL = ftp://host/folder, ftps://host/folder (FTP with TLS) or
// sftp://host/folder (SSH; uses this computer's OpenSSH `sftp` program), and/or
// copies them into a folder (NOAA_COPY_DIR: on this computer or a NAS share).
// Only reports whose text changed since they were last sent go; what each
// destination has is remembered in DATA_DIR/reports/.sent-*.json across restarts.

import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { FtpClient } from './ftp.js';

const hash = (t) => crypto.createHash('sha1').update(t).digest('hex').slice(0, 16);

/** Reads NOAA_UPLOAD_URL into { protocol, host, port, dir, user }, or throws with a message for people. */
export function parseTarget(url, user = '') {
  let u;
  try { u = new URL(String(url).trim()); } catch { throw new Error('The upload address isn’t a valid address (like ftp://ftp.example.com/weather).'); }
  const protocol = u.protocol.replace(':', '').toLowerCase();
  if (!['ftp', 'ftps', 'sftp'].includes(protocol)) throw new Error('The upload address must start with ftp://, ftps:// or sftp://.');
  if (!u.hostname) throw new Error('The upload address has no server name.');
  const dir = decodeURIComponent(u.pathname || '').replace(/^\//, ''); // ftp://host/a is a/ in the login folder; ftp://host//a is /a
  if (/[\r\n"]/.test(dir) || dir.split('/').includes('..')) throw new Error('The upload folder has characters that can’t be used.');
  return {
    protocol,
    host: u.hostname.replace(/^\[|\]$/g, ''),
    port: Number(u.port) || (protocol === 'sftp' ? 22 : 21),
    dir,
    user: user || decodeURIComponent(u.username || '') || (protocol === 'sftp' ? '' : 'anonymous'),
    password: decodeURIComponent(u.password || ''),
  };
}

/** A network or TLS error in plain words, keeping the technical part in brackets. */
export function plainError(e) {
  const m = e?.message || String(e);
  const c = e?.code || '';
  if (c === 'EACCES' || c === 'EPERM') return `No permission to write there. (${m})`;
  if (c === 'EROFS') return `That folder is read-only for Tornyx. On a Linux VM install, allow it with ReadWritePaths (see the VM guide). (${m})`;
  if (c === 'ENOSPC') return `The disk is full. (${m})`;
  if (c === 'ENOTFOUND' || c === 'EAI_AGAIN') return `The server name couldn’t be found. (${m})`;
  if (c === 'ECONNREFUSED') return `The server refused the connection: check the port, and ftp:// / ftps:// / sftp://. (${m})`;
  if (c === 'ETIMEDOUT' || c === 'EHOSTUNREACH' || c === 'ENETUNREACH') return `The server couldn’t be reached. (${m})`;
  if (c === 'ERR_TLS_CERT_ALTNAME_INVALID') return `The server’s certificate is for a different name: use the server name your host gives for FTP. (${m})`;
  if (/CERT|SELF_SIGNED|UNABLE_TO_VERIFY|certificate/i.test(c + ' ' + m)) return `The server’s certificate isn’t trusted, so FTPS can’t be checked. Use the host’s own FTP server name, or sftp://. (${m})`;
  return m;
}

export class Uploader {
  /**
   * url, user, password, key: NOAA_UPLOAD_URL, _USER, _PASSWORD, _KEY.
   * localDir: where the report files are (DATA_DIR/reports). dataDir: for known_hosts and the askpass helper.
   */
  constructor({ url, folder, user = '', password = '', key = '', localDir, dataDir, log = () => {}, run = runSftp }) {
    if (folder) {
      const dir = path.resolve(String(folder).trim());
      if (dir === path.resolve(localDir)) throw new Error('The copy folder is the reports folder itself; choose another one.');
      this.target = { protocol: 'folder', dir };
    } else this.target = parseTarget(url, user);
    if (password && !folder) this.target.password = password;
    this.key = key;
    this.localDir = localDir;
    this.dataDir = dataDir;
    this.stateFile = path.join(localDir, `.sent-${hash(this.describe()).slice(0, 8)}.json`); // what this destination has
    this.log = log;
    this.runSftp = run;
    this.sent = null; // file -> hash of the text last sent
    this.busy = false;
    this.status = { at: null, ok: null, files: 0, error: '' };
  }

  /** Where the reports go, for people (no password). */
  describe() {
    const t = this.target;
    if (t.protocol === 'folder') return t.dir;
    return `${t.protocol}://${t.user ? `${t.user}@` : ''}${t.host}${t.port === (t.protocol === 'sftp' ? 22 : 21) ? '' : `:${t.port}`}/${t.dir}`;
  }

  async loadState() {
    if (this.sent) return;
    try {
      const j = JSON.parse(await fs.readFile(this.stateFile, 'utf8'));
      this.sent = new Map(j.target === this.describe() ? Object.entries(j.files || {}) : []);
    } catch { this.sent = new Map(); }
  }

  async saveState() {
    const tmp = this.stateFile + '.tmp';
    await fs.writeFile(tmp, JSON.stringify({ target: this.describe(), files: Object.fromEntries(this.sent) }));
    await fs.rename(tmp, this.stateFile);
  }

  /** Sends the reports that changed. texts: Map of file name → text. Returns how many were sent. */
  async upload(texts) {
    if (this.busy) return 0;
    this.busy = true;
    try {
      await this.loadState();
      const todo = [...texts].filter(([f, t]) => this.sent.get(f) !== hash(t));
      if (todo.length) {
        if (this.target.protocol === 'folder') await this.copyToFolder(todo);
        else if (this.target.protocol === 'sftp') await this.sendSftp(todo);
        else await this.sendFtp(todo);
        for (const [f, t] of todo) this.sent.set(f, hash(t));
        await this.saveState();
        this.log(`[reports] ${this.target.protocol === 'folder' ? 'copied' : 'sent'} ${todo.length} NOAA report${todo.length === 1 ? '' : 's'} to ${this.describe()}`);
      }
      if (this.status.ok === false) this.log('[reports] uploads are working again');
      this.status = { at: Date.now(), ok: true, files: todo.length, error: '' };
      return todo.length;
    } catch (e) {
      const error = plainError(e);
      if (error !== this.status.error) this.log(`[reports] upload to ${this.describe()} failed: ${error}`);
      this.status = { at: Date.now(), ok: false, files: 0, error };
      return 0;
    } finally {
      this.busy = false;
    }
  }

  /** Writes the reports into a folder: on this computer, or a NAS share (\\nas\weather, or one mounted at /mnt/nas). */
  async copyToFolder(todo) {
    const dir = this.target.dir;
    try { await fs.mkdir(dir, { recursive: true }); } catch (e) {
      if (['EROFS', 'EACCES', 'EPERM'].includes(e.code)) throw e;
      throw Object.assign(new Error(`The folder ${dir} can’t be made or reached. (${e.message})`), { code: 'FOLDER' });
    }
    for (const [f, text] of todo) {
      const full = path.join(dir, f);
      await fs.writeFile(full + '.tmp', text);
      await fs.rename(full + '.tmp', full);
    }
  }

  async sendFtp(todo) {
    const t = this.target;
    const ftp = await FtpClient.connect({ host: t.host, port: t.port, user: t.user, password: t.password, secure: t.protocol === 'ftps' });
    try {
      await ftp.cd(t.dir, { create: true });
      for (const [f, text] of todo) await ftp.put(f, text);
    } finally { await ftp.close(); }
  }

  async sendSftp(todo) {
    const t = this.target;
    if (!t.user) throw new Error('SFTP needs a user name.');
    if (t.password && !this.key && process.platform === 'win32') throw new Error('On Windows, SFTP needs an SSH key file; or use ftps://.');
    const q = (s) => `"${String(s).replace(/\\/g, '/')}"`;
    const lines = [`lcd ${q(this.localDir)}`];
    if (t.dir.startsWith('/')) lines.push('cd /');
    for (const part of t.dir.split('/').filter(Boolean)) lines.push(`-mkdir ${q(part)}`, `cd ${q(part)}`);
    for (const [f] of todo) lines.push(`put ${q(f)} ${q(f)}`);
    lines.push('bye');
    await this.runSftp({ target: t, key: this.key, dataDir: this.dataDir, batch: lines.join('\n') + '\n' });
  }
}

/** The line of sftp's error output that says what went wrong, in plain words where we know it. */
export function sftpError(stderr) {
  const lines = String(stderr).split('\n').map((l) => l.trim()).filter((l) => l && !/^(Warning: Permanently added|Connected to|sftp>)/.test(l));
  const known = [
    [/Permission denied/i, 'The server refused the user name, password or key.'],
    [/Host key verification failed|REMOTE HOST IDENTIFICATION HAS CHANGED/i, 'The server’s SSH key has changed since the first upload. If that’s expected, delete known_hosts in the data folder.'],
    [/Could not resolve hostname/i, 'The server name couldn’t be found.'],
    [/Connection refused/i, 'The server refused the connection (is SFTP on that port?).'],
    [/timed out/i, 'The server didn’t answer.'],
    [/Load key .*: (bad permissions|invalid format)|UNPROTECTED PRIVATE KEY/i, 'The SSH key file can’t be used: it must be readable only by this user (chmod 600), with no passphrase.'],
    [/no such file|not found/i, null],
  ];
  for (const [re, text] of known) {
    const line = lines.find((l) => re.test(l));
    if (line) return text ? `${text} (${line})` : line;
  }
  return lines.pop() || '';
}

/** Runs `sftp` with a batch of commands. A password is handed over through an SSH_ASKPASS helper, never on the command line. */
export async function runSftp({ target, key, dataDir, batch, program = process.env.SFTP_PROGRAM || 'sftp' }) {
  const args = [
    '-o', `BatchMode=${target.password ? 'no' : 'yes'}`, // before -b, which would turn it on
    '-o', 'StrictHostKeyChecking=accept-new',
    '-o', `UserKnownHostsFile=${path.join(dataDir, 'known_hosts').replace(/\\/g, '/')}`,
    '-o', 'ConnectTimeout=20',
    '-o', 'NumberOfPasswordPrompts=1',
    '-P', String(target.port),
  ];
  if (key) args.push('-i', key);
  args.push('-b', '-', `${target.user}@${target.host}`);
  const env = { ...process.env };
  let helper = null;
  if (target.password) {
    helper = path.join(os.tmpdir(), `tornyx-askpass-${process.pid}-${crypto.randomBytes(4).toString('hex')}.sh`);
    await fs.writeFile(helper, '#!/bin/sh\nprintf \'%s\\n\' "$TORNYX_SFTP_PASSWORD"\n', { mode: 0o700 });
    Object.assign(env, { SSH_ASKPASS: helper, SSH_ASKPASS_REQUIRE: 'force', DISPLAY: env.DISPLAY || ':0', TORNYX_SFTP_PASSWORD: target.password });
  }
  try {
    await new Promise((resolve, reject) => {
      let child;
      try { child = spawn(program, args, { env, stdio: ['pipe', 'ignore', 'pipe'], windowsHide: true }); } catch (e) { reject(e); return; }
      let err = '';
      const timer = setTimeout(() => child.kill(), 120_000);
      child.stderr.setEncoding('utf8');
      child.stderr.on('data', (d) => { err += d; });
      child.on('error', (e) => {
        clearTimeout(timer);
        reject(e.code === 'ENOENT' ? new Error('SFTP needs the OpenSSH client (the sftp program), which wasn’t found on this computer.') : e);
      });
      child.on('close', (code) => {
        clearTimeout(timer);
        if (code === 0) return resolve();
        reject(new Error(sftpError(err) || `sftp stopped with code ${code}`));
      });
      child.stdin.on('error', () => {});
      child.stdin.end(batch);
    });
  } finally {
    if (helper) await fs.rm(helper, { force: true });
  }
}
