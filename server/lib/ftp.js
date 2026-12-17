// A small FTP client for uploading text files: plain FTP, or FTPS (explicit
// TLS, "AUTH TLS", as most web hosts offer). No npm dependencies.
//
//   const ftp = await FtpClient.connect({ host, port, user, password, secure });
//   await ftp.cd('public_html/weather', { create: true });
//   await ftp.put('NOAA-2026-12.txt', text);
//   await ftp.close();

import net from 'node:net';
import tls from 'node:tls';

const TIMEOUT = 20_000;

export class FtpError extends Error {
  constructor(message, code) { super(message); this.code = code; }
}

export class FtpClient {
  constructor(socket, host, secure) {
    this.host = host;
    this.secure = secure;
    this.buf = '';
    this.lines = [];
    this.waiting = null;
    this.failure = null;
    this.attach(socket);
  }

  attach(socket) {
    this.sock = socket;
    socket.setEncoding('utf8');
    socket.setTimeout(TIMEOUT, () => socket.destroy(new FtpError('The FTP server stopped answering.')));
    socket.on('data', (d) => { this.buf += d; this.parse(); });
    socket.on('error', (e) => this.fail(e));
    socket.on('close', () => this.fail(new FtpError('The FTP server closed the connection.')));
  }

  fail(e) {
    if (this.failure) return;
    this.failure = e;
    if (this.waiting) { const w = this.waiting; this.waiting = null; w.reject(e); }
  }

  // Replies: "123 text", or "123-text" … "123 text" over several lines.
  parse() {
    let i;
    while ((i = this.buf.indexOf('\n')) >= 0) {
      const line = this.buf.slice(0, i).replace(/\r$/, '');
      this.buf = this.buf.slice(i + 1);
      this.lines.push(line);
      const first = this.lines[0];
      const code = first.slice(0, 3);
      if (!/^\d{3}$/.test(code)) { this.lines = []; continue; }
      const done = first[3] !== '-' || (this.lines.length > 1 && line.startsWith(code + ' '));
      if (!done) continue;
      const reply = { code: Number(code), text: this.lines.map((l) => l.replace(/^\d{3}[ -]?/, '')).join('\n') };
      this.lines = [];
      if (this.waiting) { const w = this.waiting; this.waiting = null; w.resolve(reply); } else (this.pending ||= []).push(reply);
    }
  }

  /** The next reply from the server. */
  reply() {
    if (this.pending?.length) return Promise.resolve(this.pending.shift());
    if (this.failure) return Promise.reject(this.failure);
    return new Promise((resolve, reject) => { this.waiting = { resolve, reject }; });
  }

  /** Sends a command and returns the reply; throws unless its code is one of ok. */
  async send(cmd, ok = [200]) {
    if (this.failure) throw this.failure;
    this.sock.write(cmd + '\r\n');
    const r = await this.reply();
    if (ok.length && !ok.includes(r.code)) {
      const shown = /^(USER|PASS) /.test(cmd) ? cmd.slice(0, 4) : cmd;
      const why = r.code === 530 ? 'The server refused the user name or password. ' : '';
      throw new FtpError(`${why}(${shown}: ${r.code} ${r.text.split('\n')[0]})`, r.code);
    }
    return r;
  }

  static async connect({ host, port = 21, user = 'anonymous', password = '', secure = false }) {
    const raw = await new Promise((resolve, reject) => {
      const s = net.connect({ host, port });
      const t = setTimeout(() => s.destroy(new FtpError(`Couldn’t reach ${host}:${port}.`)), TIMEOUT);
      s.once('connect', () => { clearTimeout(t); resolve(s); });
      s.once('error', (e) => { clearTimeout(t); reject(e); });
    });
    const ftp = new FtpClient(raw, host, secure);
    await ftp.expect([220]);
    if (secure) {
      await ftp.send('AUTH TLS', [234]);
      raw.removeAllListeners('data'); raw.removeAllListeners('close'); raw.removeAllListeners('error'); raw.setTimeout(0);
      const t = tls.connect({ socket: raw, servername: net.isIP(host) ? undefined : host });
      await new Promise((resolve, reject) => { t.once('secureConnect', resolve); t.once('error', reject); });
      ftp.attach(t);
    }
    const u = await ftp.send(`USER ${user}`, [230, 331, 332]);
    if (u.code === 331) await ftp.send(`PASS ${password}`, [230, 202]);
    if (secure) { await ftp.send('PBSZ 0', [200]); await ftp.send('PROT P', [200]); }
    await ftp.send('TYPE I', [200]);
    return ftp;
  }

  async expect(codes) {
    const r = await this.reply();
    if (!codes.includes(r.code)) throw new FtpError(`${r.code} ${r.text.split('\n')[0]}`, r.code);
    return r;
  }

  /** Changes into a folder (relative to the login folder, or from the top if it starts with /), making the missing parts if create is set. */
  async cd(dir, { create = false } = {}) {
    const parts = String(dir || '').split('/').filter(Boolean);
    if (String(dir).startsWith('/')) await this.send('CWD /', [250]);
    for (const part of parts) {
      try { await this.send(`CWD ${part}`, [250]); } catch (e) {
        if (!create || !(e instanceof FtpError) || !e.code) throw e;
        await this.send(`MKD ${part}`, [257]);
        await this.send(`CWD ${part}`, [250]);
      }
    }
  }

  /** Opens a passive-mode data connection (EPSV, else PASV). Always to the control connection's host. */
  async dataSocket() {
    let port;
    try {
      const r = await this.send('EPSV', [229]);
      port = Number(/\(\|\|\|(\d+)\|\)/.exec(r.text)?.[1]);
    } catch (e) { if (!(e instanceof FtpError) || !e.code) throw e; }
    if (!port) {
      const r = await this.send('PASV', [227]);
      const m = /(\d+),(\d+),(\d+),(\d+),(\d+),(\d+)/.exec(r.text);
      if (!m) throw new FtpError('The FTP server gave no data port.');
      port = Number(m[5]) * 256 + Number(m[6]);
    }
    return new Promise((resolve, reject) => {
      const opts = { host: this.host, port };
      const s = this.secure
        ? tls.connect({ ...opts, servername: net.isIP(this.host) ? undefined : this.host, session: this.sock.getSession() })
        : net.connect(opts);
      const t = setTimeout(() => s.destroy(new FtpError('Couldn’t open the FTP data connection.')), TIMEOUT);
      s.once(this.secure ? 'secureConnect' : 'connect', () => { clearTimeout(t); resolve(s); });
      s.once('error', (e) => { clearTimeout(t); reject(e); });
    });
  }

  /** Uploads data (string or Buffer) as name in the current folder. */
  async put(name, data) {
    const s = await this.dataSocket();
    const closed = new Promise((resolve, reject) => { s.once('close', resolve); s.once('error', reject); });
    await this.send(`STOR ${name}`, [125, 150]);
    s.end(data);
    await closed;
    await this.expect([226, 250]);
  }

  async close() {
    try { await this.send('QUIT', []); } catch { /* already gone */ }
    this.sock.destroy();
  }
}
