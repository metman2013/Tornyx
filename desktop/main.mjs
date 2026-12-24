// Tornyx desktop app: runs the Tornyx server inside the app and shows the
// dashboard in its own window, with a tray icon, a settings window and
// optional start-with-Windows. Works on Windows, macOS and Linux.

import { app, BrowserWindow, Tray, Menu, nativeImage, shell, ipcMain, safeStorage, dialog, clipboard } from 'electron';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { startUpdates, checkForUpdates } from './updates.mjs';
import { Tunnel } from './tunnel.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = app.isPackaged ? path.join(process.resourcesPath, 'vortex') : path.join(__dirname, '..');
// The app was called "Vortex Weather" before 1.6.4: keep its settings, records
// and reports by moving that folder to the new name the first time.
function adoptOldUserData() {
  const cur = app.getPath('userData');
  const old = path.join(app.getPath('appData'), 'Vortex Weather');
  if (old === cur || !fs.existsSync(path.join(old, 'settings.json')) || fs.existsSync(path.join(cur, 'settings.json'))) return;
  try {
    if (fs.existsSync(cur)) fs.rmSync(cur, { recursive: true, force: true }); // only what Chromium made before this ran
    fs.renameSync(old, cur);
  } catch {
    app.setPath('userData', old); // couldn't move it: keep using it where it is
  }
}
adoptOldUserData();
const USER = app.getPath('userData');
const SETTINGS_FILE = path.join(USER, 'settings.json');
const SECRET = /(_KEY|_SECRET|_TOKEN)$/;
const ICON = path.join(__dirname, 'build', 'icon.png');
const TRAY_ICON = path.join(__dirname, 'build', process.platform === 'darwin' ? 'tray.png' : 'tray@2x.png');

let mainWindow = null, settingsWindow = null, tray = null, port = null, quitting = false;
let serverError = null;
let server = null; // the Tornyx server module, running in this process

// Sharing the dashboard on the internet (Cloudflare Tunnel), see tunnel.mjs.
const tunnel = new Tunnel({
  dir: path.join(USER, 'bin'),
  onChange: (s) => {
    settingsWindow?.webContents.send('tunnel:status', s);
    if (tray) buildMenus(loadSettings());
  },
});
/** The public address: the quick link while it's up, or the one the user gave for their tunnel. */
function publicUrl() {
  const d = loadSettings().desktop;
  if (d.tunnel === 'quick') return tunnel.status.url;
  if (d.tunnel === 'token' && d.publicUrl) return /^https?:\/\//i.test(d.publicUrl) ? d.publicUrl : `https://${d.publicUrl}`;
  return null;
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => showMain());
}

// ------------------------------------------------------------- settings
const DEFAULT_DESKTOP = { startWithSystem: false, startHidden: false, lanUploads: false, kiosk: false, mode: 'local', remoteUrl: '', autoUpdate: true, tunnel: 'off', publicUrl: '' };
let remote = null; // URL of the Tornyx server or website shown instead of running one here

/** The site root for "my Tornyx server or website" (e.g. https://weather.example.com/), or null. */
function remoteRoot(desktop) {
  if (desktop.mode !== 'remote' || !desktop.remoteUrl) return null;
  try {
    let s = desktop.remoteUrl.trim();
    if (!/^https?:\/\//i.test(s)) s = `http://${s}`;
    const u = new URL(s);
    u.search = ''; u.hash = '';
    u.pathname = u.pathname.replace(/\/(api\/?|index\.html)?$/, '') + '/';
    return u;
  } catch { return null; }
}

function loadSettings() {
  try {
    const raw = JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8'));
    const env = {};
    for (const [k, v] of Object.entries(raw.env || {})) {
      if (v && typeof v === 'object' && v.enc) {
        try { env[k] = safeStorage.decryptString(Buffer.from(v.enc, 'base64')); } catch { env[k] = ''; }
      } else env[k] = v;
    }
    return { exists: true, env, desktop: { ...DEFAULT_DESKTOP, ...raw.desktop } };
  } catch {
    return { exists: false, env: {}, desktop: { ...DEFAULT_DESKTOP } };
  }
}

function saveSettings({ env = {}, desktop = {} }) {
  const stored = {};
  const canEncrypt = safeStorage.isEncryptionAvailable();
  for (const [k, v] of Object.entries(env)) {
    if (v === '' || v === undefined || v === null) continue;
    // API keys are encrypted with the OS keychain (DPAPI on Windows) when available.
    stored[k] = SECRET.test(k) && canEncrypt ? { enc: safeStorage.encryptString(String(v)).toString('base64') } : String(v);
  }
  fs.mkdirSync(USER, { recursive: true });
  fs.writeFileSync(SETTINGS_FILE, JSON.stringify({ env: stored, desktop: { ...DEFAULT_DESKTOP, ...desktop } }, null, 2), { mode: 0o600 });
}

function applyLoginItem(desktop) {
  if (process.platform === 'linux') return; // not supported by Electron on Linux
  // (Not in the Microsoft Store copy: Windows doesn't let a Store app add itself to sign-in.)
  if (!process.windowsStore) app.setLoginItemSettings({ openAtLogin: Boolean(desktop.startWithSystem), args: ['--hidden'] });
}

function lanAddresses() {
  return Object.values(os.networkInterfaces()).flat().filter((i) => i && i.family === 'IPv4' && !i.internal).map((i) => i.address);
}

// ------------------------------------------------------------- server
async function startServer(settings) {
  const { TUNNEL_TOKEN, ...env } = settings.env; // only cloudflared gets the tunnel token
  Object.assign(process.env, env, {
    PORT: env.PORT || '8080',
    PORT_FALLBACK: 'true',
    VORTEX_EMBEDDED: 'true',
    HOST: settings.desktop.lanUploads ? '0.0.0.0' : '127.0.0.1',
    DATA_DIR: path.join(USER, 'data'),
    WEB_ROOT: path.join(ROOT, 'web'),
    VORTEX_VERSION: `desktop-${app.getVersion()}`,
  });
  // Without a station configured and no LAN uploads, show demo data instead of an empty page.
  if (!settings.exists) process.env.DATA_SOURCE = 'demo';
  fs.mkdirSync(path.join(USER, 'data', 'backgrounds'), { recursive: true });
  // The Davis logger reader (server/providers/vantage.js) uses this for COM / serial ports.
  try { globalThis.__vortexSerialPort = (await import('serialport')).SerialPort; } catch (e) { console.warn('serialport unavailable:', e.message); }
  const mod = await import(pathToFileURL(path.join(ROOT, 'server', 'index.js')).href);
  server = mod;
  return mod.ready;
}

// ------------------------------------------------------------- windows
function dashboardUrl(extra = '') {
  return remote ? new URL(extra, remote).href : `http://127.0.0.1:${port}/${extra}`;
}

function guardNavigation(win) {
  // Links to other sites open in the normal browser, not inside the app.
  win.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith(dashboardUrl()) && !url.startsWith('file:')) { e.preventDefault(); shell.openExternal(url); }
  });
}

function createMain(settings) {
  mainWindow = new BrowserWindow({
    width: 1440, height: 920, minWidth: 420, minHeight: 500,
    backgroundColor: '#0a1020', title: 'Tornyx Weather Dashboard', icon: ICON,
    autoHideMenuBar: true, show: false,
    fullscreen: settings.desktop.kiosk,
    webPreferences: { contextIsolation: true, sandbox: true },
  });
  guardNavigation(mainWindow);
  mainWindow.loadURL(dashboardUrl(settings.desktop.kiosk ? '?kiosk' : ''));
  if (remote) {
    // The server or website may be unreachable when the app starts: show why, and retry.
    mainWindow.webContents.on('did-fail-load', (_e, code, desc, url, isMain) => {
      if (!isMain || code === -3) return; // -3: navigation replaced
      const msg = `Can't reach ${remote.host} (${desc}). Retrying in 30 seconds… Check the address in Settings.`;
      mainWindow.webContents.executeJavaScript(`document.body.innerHTML = ${JSON.stringify(`<p style="font:16px system-ui;color:#eef3ff;padding:32px">${msg.replace(/</g, '&lt;')}</p>`)}`).catch(() => {});
      setTimeout(() => mainWindow?.loadURL(url), 30_000);
    });
  }
  mainWindow.once('ready-to-show', () => {
    if (!(settings.desktop.startHidden || process.argv.includes('--hidden'))) mainWindow.show();
  });
  // Closing the window keeps Tornyx running in the tray (so station uploads keep arriving).
  mainWindow.on('close', (e) => {
    if (quitting) return;
    e.preventDefault();
    mainWindow.hide();
    if (!app.trayHintShown && tray && process.platform === 'win32') {
      tray.displayBalloon({ title: 'Tornyx is still running', content: 'Tornyx keeps running in the system tray. Right-click the icon to quit.', iconType: 'info' });
      app.trayHintShown = true;
    }
  });
}

function showMain() {
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function openSettings() {
  if (settingsWindow) { settingsWindow.focus(); return; }
  settingsWindow = new BrowserWindow({
    width: 760, height: 860, minWidth: 560, title: 'Tornyx Settings', icon: ICON,
    backgroundColor: '#0a1020', autoHideMenuBar: true, parent: mainWindow?.isVisible() ? mainWindow : undefined,
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true },
  });
  guardNavigation(settingsWindow);
  settingsWindow.loadFile(path.join(__dirname, 'settings.html'));
  settingsWindow.on('closed', () => {
    settingsWindow = null;
    if (!mainWindow) app.quit(); // the dashboard never opened; nothing else to show
  });
}

function buildMenus(settings) {
  const pub = publicUrl();
  const items = [
    { label: 'Open dashboard', click: showMain },
    { label: 'Open in web browser', click: () => shell.openExternal(dashboardUrl()) },
    ...(pub ? [{ label: 'Copy public link', click: () => clipboard.writeText(pub) }, { label: 'Open public link', click: () => shell.openExternal(pub) }] : []),
    { type: 'separator' },
    { label: 'Settings…', accelerator: 'CmdOrCtrl+,', click: openSettings },
    { label: 'Full screen', accelerator: 'F11', click: () => { showMain(); mainWindow.setFullScreen(!mainWindow.isFullScreen()); } },
    { label: 'Reload', accelerator: 'CmdOrCtrl+R', click: () => mainWindow?.reload() },
    { label: 'Open data folder', click: () => shell.openPath(USER) },
    { label: 'Open NOAA reports folder', click: openReports },
    { label: `Check for updates… (version ${app.getVersion()})`, click: () => checkForUpdates(true) },
    { type: 'separator' },
    { label: 'Quit Tornyx', accelerator: 'CmdOrCtrl+Q', click: () => { quitting = true; app.quit(); } },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate([{ label: 'Tornyx', submenu: items }]));
  if (tray) { tray.setContextMenu(Menu.buildFromTemplate(items)); return; } // rebuilt when the public link changes
  const img = nativeImage.createFromPath(TRAY_ICON).resize({ width: 16, height: 16 });
  tray = new Tray(img);
  tray.setToolTip('Tornyx');
  tray.setContextMenu(Menu.buildFromTemplate(items));
  tray.on('click', showMain);
  if (settings.desktop.lanUploads && !remote) tray.setToolTip(`Tornyx · station uploads on port ${port}`);
}

// Where the data is: the local server, a Tornyx server, or a website's live
// server (named in its env.js) with its own snapshot as the fallback.
let remoteApis = null;
async function apiBases() {
  if (!remote) return [dashboardUrl('api/')];
  if (remoteApis) return remoteApis;
  const snapshot = new URL('api/', remote).href;
  remoteApis = [snapshot];
  try {
    const js = await (await fetch(new URL('env.js', remote), { signal: AbortSignal.timeout(10_000) })).text();
    const m = /apiBase\s*:\s*("(?:[^"\\]|\\.)*")/.exec(js);
    if (m) remoteApis = [new URL(JSON.parse(m[1]), remote).href.replace(/\/?$/, '/'), snapshot];
  } catch { remoteApis = null; } // try again next time
  return remoteApis || [snapshot];
}

// Show the current temperature in the tray tooltip.
async function updateTray() {
  try {
    let j = null;
    for (const base of await apiBases()) {
      try { j = await (await fetch(`${base}current.json`, { signal: AbortSignal.timeout(15_000) })).json(); break; } catch { /* next */ }
    }
    const t = j?.data?.tempf;
    if (tray && Number.isFinite(t)) {
      const metric = (loadSettings().env.UNITS || 'imperial') === 'metric';
      tray.setToolTip(`Tornyx · ${metric ? Math.round((t - 32) * 5 / 9) + '°C' : Math.round(t) + '°F'}`);
    }
  } catch { /* server not ready yet */ }
}

// ------------------------------------------------------------- IPC (settings window)
ipcMain.handle('settings:get', () => {
  const s = loadSettings();
  return { ...s, port, remoteUrl: remote?.href || '', lan: lanAddresses(), tunnel: tunnel.status, platform: process.platform, store: Boolean(process.windowsStore), version: app.getVersion(), canEncrypt: safeStorage.isEncryptionAvailable(), serverError };
});
ipcMain.handle('settings:save', async (_e, data) => {
  saveSettings(data);
  applyLoginItem(data.desktop || {});
  const { response } = await dialog.showMessageBox(settingsWindow, {
    type: 'info', buttons: ['Restart now', 'Later'], defaultId: 0,
    message: 'Settings saved', detail: 'Tornyx needs to restart to use the new settings.',
  });
  if (response === 0) { quitting = true; app.relaunch({ args: process.argv.slice(1).filter((a) => a !== '--hidden') }); app.exit(0); }
  return true;
});
ipcMain.handle('open-external', (_e, url) => { if (/^https?:\/\//.test(url)) shell.openExternal(url); });
ipcMain.handle('check-updates', () => checkForUpdates(true));
ipcMain.handle('copy-text', (_e, text) => clipboard.writeText(String(text)));

// Serial ports for the Davis logger setting.
ipcMain.handle('serial:list', async () => {
  if (process.platform === 'linux') {
    const byId = '/dev/serial/by-id';
    const named = fs.existsSync(byId) ? fs.readdirSync(byId).map((n) => ({ path: path.join(byId, n), label: n })) : [];
    const raw = fs.readdirSync('/dev').filter((n) => /^tty(USB|ACM)\d+$/.test(n)).map((n) => ({ path: `/dev/${n}`, label: `/dev/${n}` }));
    return [...named, ...raw];
  }
  try {
    const { SerialPort } = await import('serialport');
    return (await SerialPort.list()).map((p) => ({ path: p.path, label: [p.path, p.manufacturer, p.friendlyName].filter(Boolean).join(' · ') }));
  } catch { return []; }
});

// Importing Cumulus history (web/js/cumulus.js does the work).
const cumulusLib = () => import(pathToFileURL(path.join(ROOT, 'web', 'js', 'cumulus.js')).href);
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
function findCumulus(folder) {
  const dirs = [folder, path.join(folder, 'data'), path.dirname(folder)];
  const files = (dir) => { try { return fs.readdirSync(dir).map((n) => path.join(dir, n)); } catch { return []; } };
  const all = dirs.flatMap(files);
  const pick = (re) => all.find((f) => re.test(path.basename(f)));
  return {
    folder,
    ini: pick(/^cumulus\.ini$/i),
    dayfile: pick(/^dayfile\.txt$/i),
    logs: [...new Set(all.filter((f) => /^[^\d]{3}\d{2}log\.txt$/i.test(path.basename(f))))]
      .sort((a, b) => { const k = (f) => { const n = path.basename(f).toLowerCase(); return Number(n.slice(3, 5)) * 100 + MONTHS.indexOf(n.slice(0, 3)) + 1; }; return k(a) - k(b); }),
  };
}
let cumulusFound = null;
ipcMain.handle('cumulus:pick', async () => {
  const r = await dialog.showOpenDialog(settingsWindow, { title: 'Choose your Cumulus folder', properties: ['openDirectory'], message: 'The folder with Cumulus.ini and the data folder in it' });
  if (r.canceled || !r.filePaths[0]) return null;
  const f = findCumulus(r.filePaths[0]);
  const { unitsFromIni, guessUnits } = await cumulusLib();
  const read = (p) => (p ? fs.readFileSync(p, 'latin1') : '');
  const units = { ...guessUnits(f.logs.length ? read(f.logs[f.logs.length - 1]) : ''), ...(f.ini ? unitsFromIni(read(f.ini)) : {}) };
  cumulusFound = f;
  return { folder: f.folder, logs: f.logs.length, first: f.logs[0] && path.basename(f.logs[0]), last: f.logs.length && path.basename(f.logs[f.logs.length - 1]), dayfile: Boolean(f.dayfile), ini: Boolean(f.ini), units };
});
ipcMain.handle('cumulus:import', async (e, units) => {
  if (!cumulusFound || !server?.importDays) throw new Error('Choose the Cumulus folder first.');
  const { addMonthlyLog, applyDayfile, finish, summaryOf, localClock } = await cumulusLib();
  const tz = (await server.stationTz?.()) || undefined;
  const clock = localClock(tz);
  const days = {};
  const { logs, dayfile } = cumulusFound;
  for (let i = 0; i < logs.length; i++) {
    e.sender.send('cumulus:progress', `Reading ${path.basename(logs[i])} (${i + 1} of ${logs.length})…`);
    addMonthlyLog(days, await fs.promises.readFile(logs[i], 'latin1'), units, tz, clock);
    await new Promise((r) => setImmediate(r)); // keep the app responsive
  }
  let df = { used: false, added: 0 };
  if (dayfile) df = applyDayfile(days, await fs.promises.readFile(dayfile, 'latin1'), units, tz, clock);
  finish(days);
  const imported = await server.importDays(days);
  return { ...summaryOf(days), imported, dayfile: Boolean(dayfile), usedDayfile: df.used };
});
// NOAA-style monthly/yearly reports the server writes (NOAAMO1226.txt, NOAAYR2026.txt), as Cumulus does.
async function openReports() {
  const dir = path.join(USER, 'data', 'reports');
  await fs.promises.mkdir(dir, { recursive: true }).catch(() => {});
  shell.openPath(dir);
}
ipcMain.handle('open-reports-folder', openReports);
// The picture the camera software saves every minute (the webcam card).
ipcMain.handle('webcam:pick', async () => {
  const r = await dialog.showOpenDialog(settingsWindow, {
    title: 'Choose the webcam picture', properties: ['openFile'],
    message: 'The picture your camera software saves (and replaces) every minute',
    filters: [{ name: 'Pictures', extensions: ['jpg', 'jpeg', 'png', 'webp', 'gif'] }],
  });
  return r.canceled ? null : r.filePaths[0];
});
ipcMain.handle('noaa:pick-key', async () => {
  const r = await dialog.showOpenDialog(settingsWindow, {
    title: 'Choose your SSH private key', properties: ['openFile', 'showHiddenFiles'],
    defaultPath: path.join(os.homedir(), '.ssh'),
    message: 'The private key (not the .pub file) your web host accepts for SFTP',
  });
  return r.canceled ? null : r.filePaths[0];
});
ipcMain.handle('noaa:pick-folder', async () => {
  const r = await dialog.showOpenDialog(settingsWindow, { title: 'Choose a folder for the NOAA reports', properties: ['openDirectory', 'createDirectory'] });
  return r.canceled ? null : r.filePaths[0];
});
ipcMain.handle('noaa:upload-status', () => server?.reportUploadStatus?.() ?? null);
ipcMain.handle('open-data-folder', () => shell.openPath(path.join(USER, 'data', 'backgrounds')));

// ------------------------------------------------------------- lifecycle
app.whenReady().then(async () => {
  if (process.platform === 'win32') app.setAppUserModelId('io.github.metman2013.vortex');
  const settings = loadSettings();
  remote = remoteRoot(settings.desktop);
  try {
    if (!remote) port = await startServer(settings);
  } catch (e) {
    serverError = e.message;
    dialog.showErrorBox('Tornyx could not start', `${e.message}\n\nCheck the port and station settings.`);
    openSettings();
    return;
  }
  buildMenus(settings);
  createMain(settings);
  if (!remote && port && settings.desktop.tunnel !== 'off') {
    tunnel.start({ mode: settings.desktop.tunnel, token: settings.env.TUNNEL_TOKEN, port });
  }
  if (!settings.exists) openSettings(); // first run: show demo data and the setup screen
  updateTray();
  setInterval(updateTray, 60_000);
  startUpdates({ enabled: settings.desktop.autoUpdate !== false, getWindow: () => (mainWindow?.isVisible() ? mainWindow : null) });
});

app.on('before-quit', () => { quitting = true; tunnel.stop(); });
app.on('window-all-closed', (e) => { /* keep running in the tray */ });
app.on('activate', showMain);
