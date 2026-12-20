// Tornyx for Android: the "Check for updates" button in Settings.
import { latestRelease, install, canCheck, fromPlay } from './updates.js';
import { settings, bridge } from './native.js'; // also sends the GitHub request through the app

const btn = document.getElementById('check-update');
const out = document.getElementById('update-status');
let release = null;

if (fromPlay) { // Google Play installs updates; this opens the store page instead
  btn.textContent = 'Open in Google Play';
  out.textContent = `Version ${settings.version}. Google Play keeps Tornyx up to date.`;
  document.getElementById('update-help').textContent = 'Your keys are stored only on this phone, in Tornyx’s private app storage.';
  btn.addEventListener('click', () => bridge?.openStore?.());
}

btn.addEventListener('click', async () => {
  if (fromPlay) return;
  if (release) { // second tap: install
    btn.disabled = true;
    out.textContent = 'Downloading…';
    install(release, (state, message) => {
      if (state === 'downloading') out.textContent = message || 'Downloading…';
      else if (state === 'installing') out.textContent = 'Confirm the update on the next screen.';
      else {
        btn.disabled = false;
        out.textContent = state === 'permission'
          ? 'Allow Tornyx to install apps on the screen that opened, then come back and tap Update again.'
          : `The update didn’t install: ${message || 'unknown error'}. Tap Update to try again.`;
      }
    });
    return;
  }
  if (!canCheck()) { out.textContent = `This is a development build (${settings.version}); it doesn’t update.`; return; }
  btn.disabled = true;
  out.textContent = 'Checking…';
  try {
    const r = await latestRelease();
    if (r.newer) {
      release = r.release;
      btn.textContent = `Update to ${r.version}`;
      btn.classList.remove('secondary');
      out.textContent = `Tornyx ${r.version} is available. You have ${settings.version}.`;
    } else {
      out.textContent = `You have the latest version (${settings.version}).`;
    }
  } catch (e) {
    out.textContent = `Couldn’t check: ${e.message}`;
  } finally {
    btn.disabled = false;
  }
});
