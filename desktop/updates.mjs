// Updates for the desktop app, from GitHub Releases.
//   Windows installer, Linux AppImage: electron-updater downloads the new
//     version in the background and installs it on restart.
//   Portable .exe, macOS (unsigned, so it can't replace itself): a notice
//     with a link to the release page.

import { app, dialog, shell, Notification } from 'electron';
import { createRequire } from 'node:module';

const RELEASES = 'https://github.com/metman2013/Vortex/releases/latest';
const API = 'https://api.github.com/repos/metman2013/Vortex/releases/latest';
const EVERY_MS = 6 * 3600e3;

const canSelfUpdate = () => app.isPackaged && (
  (process.platform === 'win32' && !process.env.PORTABLE_EXECUTABLE_DIR) ||
  (process.platform === 'linux' && Boolean(process.env.APPIMAGE)));

function newer(a, b) { // is version a newer than b?
  const pa = String(a).replace(/^v/, '').split(/[.-]/).map(Number), pb = String(b).replace(/^v/, '').split(/[.-]/).map(Number);
  for (let i = 0; i < 3; i++) { if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0); }
  return false;
}

let updater = null;
let notified = null;
let onStatus = () => {};
export let status = '';
function setStatus(s) { status = s; onStatus(s); }

/** Start checking (now and every 6 hours). getWindow gives the window to attach dialogs to. */
export function startUpdates({ enabled, getWindow, statusChanged }) {
  onStatus = statusChanged || onStatus;
  if (!app.isPackaged || !enabled) return;
  if (canSelfUpdate()) {
    updater = createRequire(import.meta.url)('electron-updater').autoUpdater;
    updater.autoDownload = true;
    updater.autoInstallOnAppQuit = true;
    updater.on('checking-for-update', () => setStatus('Checking for updates…'));
    updater.on('update-not-available', () => setStatus(''));
    updater.on('download-progress', (p) => setStatus(`Downloading update… ${Math.round(p.percent)}%`));
    updater.on('error', (e) => { setStatus(''); console.warn('Update check failed:', e.message); });
    updater.on('update-downloaded', async (info) => {
      setStatus(`Version ${info.version} is ready: restart to install`);
      if (notified === info.version) return;
      notified = info.version;
      const { response } = await dialog.showMessageBox(getWindow?.() || undefined, {
        type: 'info', buttons: ['Restart now', 'Later'], defaultId: 0, cancelId: 1,
        message: `Vortex ${info.version} is ready to install`,
        detail: 'Restart Vortex now to finish updating, or it installs the next time Vortex quits.',
      });
      if (response === 0) setImmediate(() => updater.quitAndInstall());
    });
  }
  checkForUpdates();
  setInterval(checkForUpdates, EVERY_MS);
}

/** Check now. With interactive, also says when Vortex is up to date or the check failed. */
export async function checkForUpdates(interactive = false) {
  if (!app.isPackaged) {
    if (interactive) dialog.showMessageBox({ message: 'Updates are only checked in the installed app.' });
    return;
  }
  try {
    if (updater) {
      const r = await updater.checkForUpdates();
      if (interactive) {
        const v = r?.updateInfo?.version;
        dialog.showMessageBox(v && newer(v, app.getVersion())
          ? { message: `Downloading Vortex ${v}…`, detail: 'Vortex will offer to restart when it’s ready.' }
          : { message: `Vortex ${app.getVersion()} is the latest version.` });
      }
      return;
    }
    const res = await fetch(API, { headers: { accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(15_000) });
    if (!res.ok) throw new Error(`GitHub ${res.status}`);
    const rel = await res.json();
    const latest = String(rel.tag_name || '').replace(/^v/, '');
    if (!newer(latest, app.getVersion())) {
      setStatus('');
      if (interactive) dialog.showMessageBox({ message: `Vortex ${app.getVersion()} is the latest version.` });
      return;
    }
    setStatus(`Version ${latest} is available`);
    if (notified === latest && !interactive) return;
    notified = latest;
    const how = process.platform === 'darwin'
      ? 'Download the .dmg, open it and drag Vortex Weather to Applications, replacing the old one.'
      : 'Download the new portable .exe and use it in place of this one. Your settings are kept.';
    if (!interactive && Notification.isSupported()) {
      const n = new Notification({ title: `Vortex ${latest} is available`, body: 'Click to open the download page.' });
      n.on('click', () => shell.openExternal(rel.html_url || RELEASES));
      n.show();
      return;
    }
    const { response } = await dialog.showMessageBox({
      type: 'info', buttons: ['Open download page', 'Later'], defaultId: 0, cancelId: 1,
      message: `Vortex ${latest} is available`, detail: `You have ${app.getVersion()}. ${how}`,
    });
    if (response === 0) shell.openExternal(rel.html_url || RELEASES);
  } catch (e) {
    setStatus('');
    if (interactive) dialog.showMessageBox({ type: 'warning', message: 'Couldn’t check for updates', detail: e.message });
  }
}

/** Menu item to open the release page or install a downloaded update. */
export function installOrOpen() {
  if (updater && /ready/.test(status)) updater.quitAndInstall();
  else shell.openExternal(RELEASES);
}
