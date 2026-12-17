// Tornyx for Android: settings screen. Same choices as the desktop app,
// minus what a phone can't do (station uploads on the network, port, tray).
const PROVIDERS = Object.fromEntries(Object.entries(window.VORTEX_PROVIDERS).filter(([id]) => id !== 'local' && id !== 'vantage'));
const bridge = window.VortexAndroid;
const $ = (s) => document.querySelector(s);
const form = $('#form');
let state;

function renderSource(value) {
  const p = PROVIDERS[value] || PROVIDERS[''];
  const help = $('#source-help');
  help.textContent = p.help || '';
  if (p.link) {
    const a = document.createElement('a'); a.href = p.link; a.textContent = ' Open ' + new URL(p.link).hostname;
    help.append(a); // opens in the browser
  }
  $('#provider-fields').replaceChildren(...(p.fields || []).map(([name, label, secret]) => {
    const l = document.createElement('label');
    l.textContent = label;
    const i = document.createElement('input');
    i.name = name; i.type = secret ? 'password' : 'text'; i.autocomplete = 'off'; i.spellcheck = false;
    i.autocapitalize = 'off';
    i.value = state.env[name] || '';
    i.required = !/MAC_ADDRESS$/.test(name);
    l.append(i);
    return l;
  }));
}

const scopeOf = (name) => (name.startsWith('android.') ? ['android', name.slice(8)] : ['env', name]);

function fill() {
  for (const el of form.elements) {
    if (!el.name) continue;
    const [scope, key] = scopeOf(el.name);
    const v = state[scope][key];
    if (el.type === 'checkbox') el.checked = v === undefined || v === '' ? el.dataset.default === 'true' : v === true || v === 'true';
    else if (v !== undefined && v !== '') el.value = v;
  }
}

function collect() {
  const out = { env: { ...state.env }, android: { ...state.android } };
  for (const el of form.elements) {
    if (!el.name) continue;
    const [scope, key] = scopeOf(el.name);
    if (el.type === 'checkbox') out[scope][key] = scope === 'android' ? el.checked : String(el.checked);
    else out[scope][key] = el.value.trim();
  }
  out.android.connect ||= 'device';
  for (const [id, p] of Object.entries(window.VORTEX_PROVIDERS)) if (id !== out.env.DATA_SOURCE) for (const [name] of p.fields || []) delete out.env[name];
  return out;
}

function renderConnect() {
  const mode = $('#connect').value;
  // Hidden fieldsets are disabled too, so their required fields don't block saving.
  for (const [id, on] of [['#connect-device', mode === 'device'], ['#connect-server', mode === 'server']]) {
    $(id).hidden = !on;
    $(id).disabled = !on;
  }
  $('#display').hidden = mode === 'server'; // the server's own settings apply
  $('#camera').hidden = mode === 'server';
  $('#webcam').hidden = mode === 'server';
  $('#server-url').required = mode === 'server';
}

function renderPlace() {
  const name = $('#here-name').value, lat = $('#here-lat').value, lon = $('#here-lon').value;
  $('#place-chosen').textContent = lat && lon ? `Place: ${name || `${lat}, ${lon}`}${$('#here-gps').checked ? ' (used when your location isn’t available)' : ''}` : '';
}

function choosePlace(name, lat, lon) {
  $('#here-name').value = name;
  $('#here-lat').value = Number(lat).toFixed(4);
  $('#here-lon').value = Number(lon).toFixed(4);
  $('#place-results').hidden = true;
  renderPlace();
}

// Place search: Open-Meteo's geocoder (free, no key), or typed coordinates.
async function findPlace() {
  const q = $('#place-q').value.trim();
  const box = $('#place-results');
  if (!q) return;
  const coords = /^\s*(-?\d+(?:\.\d+)?)\s*[, ]\s*(-?\d+(?:\.\d+)?)\s*$/.exec(q);
  if (coords) return choosePlace('', coords[1], coords[2]);
  box.hidden = false;
  box.textContent = 'Searching…';
  try {
    const res = await fetch(`https://geocoding-api.open-meteo.com/v1/search?count=6&language=en&format=json&name=${encodeURIComponent(q)}`);
    const j = await res.json();
    const list = j.results || [];
    if (!list.length) { box.textContent = 'No places found. Try a nearby town, or type latitude, longitude.'; return; }
    box.replaceChildren(...list.map((r) => {
      const label = [r.name, r.admin1, r.country_code === 'US' ? '' : r.country].filter(Boolean).join(', ');
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'secondary'; b.textContent = label;
      b.addEventListener('click', () => choosePlace([r.name, r.admin1].filter(Boolean).join(', '), r.latitude, r.longitude));
      return b;
    }));
  } catch {
    box.textContent = 'Couldn’t search right now. You can type latitude, longitude instead.';
  }
}

function validate({ env, android }) {
  if (android.connect === 'server') {
    if (!android.serverUrl) return 'Enter the address of your Tornyx server or website.';
    try { const u = new URL(/^https?:\/\//i.test(android.serverUrl) ? android.serverUrl : `http://${android.serverUrl}`); if (!u.hostname) throw 0; } catch { return 'That server address doesn’t look right. Example: http://192.168.1.20:8080'; }
    return null;
  }
  if (android.connect === 'none') return null;
  if (!env.DATA_SOURCE) return 'Choose where your weather data comes from.';
  if (env.DATA_SOURCE === 'openmeteo' && (!env.LATITUDE || !env.LONGITUDE)) return 'Enter your latitude and longitude for model data.';
  for (const k of ['LATITUDE', 'LONGITUDE']) if (env[k] && !isFinite(Number(env[k]))) return `${k.toLowerCase()} must be a number.`;
  if (env.TIMEZONE) { try { new Intl.DateTimeFormat('en', { timeZone: env.TIMEZONE }); } catch { return 'Unknown time zone. Use a name like America/New_York, or leave it blank.'; } }
  return null;
}

function showError(msg) { const e = $('#error'); e.textContent = msg || ''; e.hidden = !msg; if (msg) e.scrollIntoView({ behavior: 'smooth' }); }

function save(data) {
  const err = validate(data);
  if (err) return showError(err);
  showError('');
  bridge.saveSettings(JSON.stringify(data)); // the app then reopens the dashboard
}

state = bridge ? JSON.parse(bridge.getSettings()) : { exists: false, env: {}, android: {}, version: 'dev' };
state.android ||= {};
$('#version').textContent = `Version ${state.version}`;
$('#first-run').hidden = state.exists;
$('#cancel').hidden = !state.exists;

const sel = $('#source');
for (const [id, p] of Object.entries(PROVIDERS)) sel.append(new Option(p.label, id));
fill();
sel.value = PROVIDERS[state.env.DATA_SOURCE] ? state.env.DATA_SOURCE : '';
renderSource(sel.value);

$('#connect').value = ['device', 'server', 'none'].includes(state.android.connect) ? state.android.connect : 'device';
renderConnect();
renderPlace();

sel.addEventListener('change', () => renderSource(sel.value));
$('#connect').addEventListener('change', renderConnect);
$('#here-gps').addEventListener('change', renderPlace);
$('#place-find').addEventListener('click', findPlace);
$('#place-q').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); findPlace(); } });
form.addEventListener('submit', (e) => { e.preventDefault(); save(collect()); });
$('#demo').addEventListener('click', () => { const d = collect(); d.env.DATA_SOURCE = 'demo'; d.android.connect = 'device'; save(d); });
$('#cancel').addEventListener('click', () => bridge.closeSettings());
