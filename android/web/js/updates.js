// Tornyx for Android: tells you when a new version is out, and installs it.
// The dashboard checks GitHub Releases every time the app opens or comes back
// to the screen and every 3 hours while it stays
// open; Settings has a "Check for updates" button. Update has the app
// download the APK and hand it to Android's installer, which asks you to
// confirm (and, the first time, to allow Tornyx to install apps).

import { bridge, settings } from './native.js';

const API = 'https://api.github.com/repos/metman2013/Tornyx/releases/latest';
const MIN_GAP = 60e3; // GitHub allows 60 checks an hour per address
const EVERY = 3 * 3600e3;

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

/** The latest release, and whether it's newer than this app. */
export async function latestRelease() {
  const res = await fetch(API, { headers: { accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(res.status === 403 || res.status === 429 ? 'GitHub is busy; try again in a few minutes' : `GitHub ${res.status}`);
  const rel = await res.json();
  const version = String(rel.tag_name || '').replace(/^v/, '');
  return { release: rel, version, newer: newer(version, settings.version), apk: (rel.assets || []).find((a) => /\.apk$/i.test(a.name)) };
}

/** Downloads and installs a release; onState(state, message) gets downloading | permission | installing | error. */
export function install(rel, onState) {
  const apk = (rel.assets || []).find((a) => /\.apk$/i.test(a.name));
  if (!apk || !bridge?.installUpdate) { location.href = rel.html_url; return; } // opens in the browser
  window.__vortexUpdate = onState;
  bridge.installUpdate(apk.browser_download_url);
}

export const fromPlay = settings.store === 'play'; // the Google Play build: the store updates it
export const canCheck = () => Boolean(bridge) && !fromPlay && /^\d+\.\d+\.\d+$/.test(settings.version); // dev builds don't update

function banner(release) {
  const version = release.tag_name.replace(/^v/, '');
  document.head.insertAdjacentHTML('beforeend', `<style>${STYLE}</style>`);
  const el = document.createElement('div');
  el.id = 'update-banner';
  el.setAttribute('role', 'status');
  el.innerHTML = '<div class="msg"><strong></strong><small></small></div><button class="later">Later</button><button class="go">Update</button>';
  el.querySelector('strong').textContent = `Tornyx ${version} is available`;
  const small = el.querySelector('small');
  small.textContent = `You have ${settings.version}.`;
  const go = el.querySelector('.go');
  el.querySelector('.later').addEventListener('click', () => { dismissed = version; el.remove(); }); // until the app is opened again
  go.addEventListener('click', () => {
    go.disabled = true;
    small.textContent = 'Downloading…';
    install(release, (state, message) => {
      if (state === 'downloading') small.textContent = message || 'Downloading…';
      else if (state === 'installing') small.textContent = 'Confirm the update on the next screen.';
      else {
        go.disabled = false;
        small.textContent = state === 'permission'
          ? 'Allow Tornyx to install apps on the screen that opened, then come back and tap Update again.'
          : `The update didn’t install: ${message || 'unknown error'}. Tap Update to try again.`;
      }
    });
  });
  document.body.append(el);
}

let lastCheck = 0;
let dismissed = null;
async function check() {
  if (!canCheck() || Date.now() - lastCheck < MIN_GAP) return;
  lastCheck = Date.now();
  try {
    const { release, version, newer: isNewer } = await latestRelease();
    if (!isNewer || dismissed === version || document.getElementById('update-banner')) return;
    banner(release);
  } catch (e) {
    console.info('Update check failed:', e.message);
  }
}

/** Dashboard: check now, whenever the app comes back to the screen, and every few hours. */
export function startAutoCheck() {
  setTimeout(check, 3000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });
  setInterval(() => { if (document.visibilityState === 'visible') check(); }, EVERY);
}
