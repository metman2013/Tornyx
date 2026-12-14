// Vortex for Android: tells you when a new version is out, and installs it.
// Checks GitHub Releases at most once a day while the dashboard is open. The
// Update button has the app download the APK and hand it to Android's
// installer, which asks you to confirm (and, the first time, to allow
// Vortex to install apps).

import { bridge, settings } from './native.js';

const API = 'https://api.github.com/repos/metman2013/Vortex/releases/latest';
const CHECKED = 'vortex.update.checked';
const LATER = 'vortex.update.later';
const DAY = 24 * 3600e3;

export function newer(a, b) { // is version a newer than b?
  const pa = String(a).split('.').map(Number), pb = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0);
  return false;
}

const STYLE = `
#update-banner { position: fixed; left: 12px; right: 12px; bottom: max(12px, env(safe-area-inset-bottom)); z-index: 1000;
  display: flex; gap: 10px; align-items: center; flex-wrap: wrap; padding: 12px 14px; border-radius: 16px;
  background: #0f1b33f2; border: 1px solid #5eead466; color: #eef3ff; font: 15px/1.35 system-ui, sans-serif;
  box-shadow: 0 10px 30px #0008; }
#update-banner .msg { flex: 1 1 180px; }
#update-banner small { display: block; color: #94a3b8; }
#update-banner button { font: inherit; font-weight: 600; padding: 9px 16px; border-radius: 999px; border: 1px solid #ffffff22;
  background: transparent; color: inherit; }
#update-banner button.go { background: #5eead4; color: #04111d; border: 0; }
#update-banner button:disabled { opacity: .6; }`;

function banner(release) {
  const version = release.tag_name.replace(/^v/, '');
  const apk = (release.assets || []).find((a) => /\.apk$/i.test(a.name));
  document.head.insertAdjacentHTML('beforeend', `<style>${STYLE}</style>`);
  const el = document.createElement('div');
  el.id = 'update-banner';
  el.setAttribute('role', 'status');
  el.innerHTML = '<div class="msg"><strong></strong><small></small></div><button class="later">Later</button><button class="go">Update</button>';
  el.querySelector('strong').textContent = `Vortex ${version} is available`;
  const small = el.querySelector('small');
  small.textContent = `You have ${settings.version}.`;
  const go = el.querySelector('.go');
  el.querySelector('.later').addEventListener('click', () => { localStorage.setItem(LATER, `${version}|${Date.now()}`); el.remove(); });
  go.addEventListener('click', () => {
    if (!apk || !bridge.installUpdate) { location.href = release.html_url; return; } // opens in the browser
    go.disabled = true;
    small.textContent = 'Downloading…';
    bridge.installUpdate(apk.browser_download_url);
  });
  // Progress from the app: downloading | permission | installing | error
  window.__vortexUpdate = (state, message) => {
    if (state === 'downloading') small.textContent = message || 'Downloading…';
    else if (state === 'installing') small.textContent = 'Confirm the update on the next screen.';
    else {
      go.disabled = false;
      small.textContent = state === 'permission'
        ? 'Allow Vortex to install apps on the screen that opened, then come back and tap Update again.'
        : `The update didn’t install: ${message || 'unknown error'}. Tap Update to try again.`;
    }
  };
  document.body.append(el);
}

async function check() {
  if (!bridge || !/^\d+\.\d+\.\d+$/.test(settings.version)) return; // dev builds don't update
  if (Date.now() - Number(localStorage.getItem(CHECKED) || 0) < DAY && !localStorage.getItem('vortex.update.pending')) return;
  try {
    const res = await fetch(API, { headers: { accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(15_000) });
    if (!res.ok) throw new Error(`GitHub ${res.status}`);
    const rel = await res.json();
    localStorage.setItem(CHECKED, String(Date.now()));
    const version = String(rel.tag_name || '').replace(/^v/, '');
    if (!newer(version, settings.version)) { localStorage.removeItem('vortex.update.pending'); return; }
    localStorage.setItem('vortex.update.pending', version); // keep showing it until installed
    const [laterVersion, laterAt] = (localStorage.getItem(LATER) || '').split('|');
    if (laterVersion === version && Date.now() - Number(laterAt) < 3 * DAY) return;
    banner(rel);
  } catch (e) {
    console.info('Update check failed:', e.message);
  }
}

setTimeout(check, 4000);
