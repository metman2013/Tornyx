// Settings window logic.
const PROVIDERS = window.VORTEX_PROVIDERS;

const $ = (s) => document.querySelector(s);
const form = $('#form');
let state;

function renderSource(value) {
  const p = PROVIDERS[value] || PROVIDERS[''];
  const help = $('#source-help');
  help.textContent = p.help || '';
  if (p.link) {
    const a = document.createElement('a'); a.href = '#'; a.textContent = ' Open ' + new URL(p.link).hostname;
    a.addEventListener('click', (e) => { e.preventDefault(); window.vortex.openExternal(p.link); });
    help.append(a);
  }
  const box = $('#provider-fields');
  box.replaceChildren(...(p.fields || []).map(([name, label, secret]) => {
    const l = document.createElement('label');
    l.textContent = label;
    const i = document.createElement('input');
    i.name = name; i.type = secret ? 'password' : 'text'; i.autocomplete = 'off'; i.spellcheck = false;
    i.value = state.env[name] || '';
    i.required = !/MAC_ADDRESS$/.test(name);
    l.append(i);
    if (name === 'VANTAGE_PORT') {
      // Suggest the serial ports this computer has (the Davis logger is usually "Silicon Labs").
      const list = document.createElement('datalist'); list.id = 'serial-ports';
      i.setAttribute('list', list.id);
      const note = document.createElement('span'); note.className = 'help'; note.textContent = ' Looking for serial ports…';
      window.vortex.serialPorts?.().then((ports) => {
        list.replaceChildren(...ports.map((p) => new Option(p.label, p.path)));
        note.textContent = ports.length ? ` Found: ${ports.map((p) => p.label).join(', ')}` : ' No serial ports found: is the logger’s USB cable plugged in (and its driver installed)?';
        if (!i.value && ports.length === 1) i.value = ports[0].path;
      }).catch(() => { note.textContent = ''; });
      l.append(list, note);
    }
    return l;
  }));
  if (value === 'local') $('#lan').checked = true;
  renderLan();
}

function renderLan() {
  const on = $('#lan').checked;
  const port = form.PORT.value || state.port || 8080;
  const el = $('#lan-help');
  el.replaceChildren();
  if (!on) { el.textContent = 'Off: the dashboard is only reachable from this computer.'; return; }
  el.append('In your station’s app (awnet, WS View Plus…) choose Customized upload and enter:');
  const addrs = state.lan.length ? state.lan : ['<this computer’s IP>'];
  for (const ip of addrs) {
    const div = document.createElement('div');
    const s = document.createElement('span'); s.className = 'upload';
    s.textContent = `Server ${ip}  ·  Port ${port}  ·  Path /data/report/`;
    div.append(s); el.append(div);
  }
  if (state.platform === 'win32') el.append('Windows will ask to allow Tornyx through the firewall: allow it on private networks. ');
  el.append('Other devices on your network can open the dashboard at http://' + addrs[0] + ':' + port);
}

function fill() {
  for (const el of form.elements) {
    if (!el.name) continue;
    const [scope, key] = el.name.startsWith('desktop.') ? ['desktop', el.name.slice(8)] : ['env', el.name];
    const v = state[scope][key];
    if (el.type === 'checkbox') el.checked = v === undefined || v === '' ? el.dataset.default === 'true' : v === true || v === 'true';
    else if (v !== undefined) el.value = v;
  }
}

function collect() {
  if (form.TUNNEL_TOKEN.value) form.TUNNEL_TOKEN.value = tokenFrom(form.TUNNEL_TOKEN.value);
  const env = { ...state.env }, desktop = { ...state.desktop };
  for (const el of form.elements) {
    if (!el.name) continue;
    const scope = el.name.startsWith('desktop.') ? desktop : env;
    const key = el.name.replace(/^desktop\./, '');
    if (el.type === 'checkbox') scope[key] = scope === desktop ? el.checked : String(el.checked);
    else scope[key] = el.value.trim();
  }
  // Drop keys for providers that aren't selected, so they don't linger.
  for (const [id, p] of Object.entries(PROVIDERS)) if (id !== env.DATA_SOURCE) for (const [name] of p.fields || []) delete env[name];
  return { env, desktop };
}

function renderMode() {
  const remote = $('#mode').value === 'remote';
  document.querySelectorAll('.local-only').forEach((el) => {
    el.hidden = remote;
    // Disabled while hidden, so their required fields don't block saving.
    el.querySelectorAll('input, select').forEach((i) => { i.disabled = remote; });
    if (el.matches('input, select')) el.disabled = remote;
  });
  $('#remote-fields').hidden = !remote;
  $('#remote-fields').disabled = !remote;
  $('#remote-url').required = remote;
}

function validate({ env, desktop }) {
  if (desktop.mode === 'remote') {
    try {
      const u = new URL(/^https?:\/\//i.test(desktop.remoteUrl) ? desktop.remoteUrl : `http://${desktop.remoteUrl}`);
      if (!u.hostname) throw new Error();
    } catch { return 'That address doesn’t look right. Example: https://weather.example.com or http://192.168.1.20:8080'; }
    return null;
  }
  if (!env.DATA_SOURCE) return 'Choose where your weather data comes from.';
  if (env.DATA_SOURCE === 'openmeteo' && (!env.LATITUDE || !env.LONGITUDE)) return 'Enter your latitude and longitude for model data.';
  for (const k of ['LATITUDE', 'LONGITUDE']) if (env[k] && !isFinite(Number(env[k]))) return `${k.toLowerCase()} must be a number.`;
  if (desktop.tunnel === 'token' && desktop.publicUrl) {
    try { new URL(/^https?:\/\//i.test(desktop.publicUrl) ? desktop.publicUrl : `https://${desktop.publicUrl}`); } catch { return 'The tunnel’s web address doesn’t look right. Example: https://weather.example.com'; }
  }
  if (env.PORT && !(Number(env.PORT) > 0 && Number(env.PORT) < 65536)) return 'Port must be between 1 and 65535.';
  if (env.TIMEZONE) { try { new Intl.DateTimeFormat('en', { timeZone: env.TIMEZONE }); } catch { return 'Unknown time zone. Use a name like America/New_York, or leave it blank.'; } }
  return null;
}

function renderTunnel() {
  const mode = $('#tunnel').value;
  const tok = $('#tunnel-token');
  tok.hidden = mode !== 'token';
  tok.querySelectorAll('input').forEach((i) => { i.disabled = mode !== 'token' || $('#mode').value === 'remote'; });
  form.TUNNEL_TOKEN.required = mode === 'token';
  $('#tunnel-service').textContent = `localhost:${form.PORT.value || state.port || 8080}`;
  renderTunnelStatus(state.tunnel);
}

function renderTunnelStatus(s) {
  const box = $('#tunnel-status');
  const saved = state.desktop.tunnel || 'off';
  box.replaceChildren();
  if ($('#tunnel').value !== saved) { box.hidden = $('#tunnel').value === 'off' && saved === 'off'; box.className = 'note'; box.textContent = 'Save & restart to apply.'; return; }
  if (!s || s.state === 'off') { box.hidden = true; return; }
  box.hidden = false;
  box.className = `note${s.state === 'error' ? ' error' : ''}`;
  box.append(s.state === 'error' ? 'Not online: ' : '', s.message || '');
  const url = s.url || (saved === 'token' && state.desktop.publicUrl ? (/^https?:/i.test(state.desktop.publicUrl) ? state.desktop.publicUrl : `https://${state.desktop.publicUrl}`) : '');
  if (url && s.state === 'connected') {
    const row = document.createElement('div'); row.className = 'row';
    const code = document.createElement('span'); code.className = 'upload'; code.textContent = url;
    const copy = document.createElement('button'); copy.type = 'button'; copy.className = 'secondary small'; copy.textContent = 'Copy';
    copy.addEventListener('click', () => { window.vortex.copyText(url); copy.textContent = 'Copied'; });
    const open = document.createElement('button'); open.type = 'button'; open.className = 'secondary small'; open.textContent = 'Open';
    open.addEventListener('click', () => window.vortex.openExternal(url));
    row.append(code, copy, open); box.append(row);
  }
  if (saved === 'token' && state.env.PORT && state.port && String(state.port) !== String(state.env.PORT)) {
    box.append(` Port ${state.env.PORT} was busy, so the dashboard is on port ${state.port}: change the tunnel’s service URL to localhost:${state.port} or free that port.`);
  }
}

// ------------------------------------------------------------ Cumulus import
const UNIT_NAMES = {
  temp: ['Temperature', { C: '°C', F: '°F' }], wind: ['Wind', { ms: 'm/s', mph: 'mph', kmh: 'km/h', kn: 'knots' }],
  pressure: ['Pressure', { hPa: 'hPa / mb', inHg: 'inHg', kPa: 'kPa' }], rain: ['Rain', { mm: 'mm', in: 'inches' }],
};
const cuProgress = (msg) => { const p = $('#cu-progress'); p.textContent = msg || ''; p.hidden = !msg; };
async function pickCumulus() {
  const f = await window.vortex.pickCumulus();
  if (!f) return;
  if (!f.logs && !f.dayfile) { $('#cu-found').hidden = true; return cuProgress(`No Cumulus files in ${f.folder}: choose the folder that has Cumulus.ini and the data folder.`); }
  $('#cu-summary').textContent = `${f.folder}: ${f.logs} monthly log${f.logs === 1 ? '' : 's'}${f.logs ? ` (${f.first} to ${f.last})` : ''}${f.dayfile ? ', dayfile.txt' : ''}${f.ini ? ', Cumulus.ini' : ''}.`;
  $('#cu-units').replaceChildren(...Object.entries(UNIT_NAMES).map(([k, [label, opts]]) => {
    const l = document.createElement('label'); l.textContent = label;
    const s = document.createElement('select'); s.dataset.unit = k;
    s.append(new Option('Choose…', ''));
    for (const [v, t] of Object.entries(opts)) s.append(new Option(t, v));
    s.value = f.units[k] || '';
    l.append(s); return l;
  }));
  $('#cu-found').hidden = false;
  cuProgress('');
}
async function importCumulus() {
  const units = Object.fromEntries([...document.querySelectorAll('#cu-units select')].map((s) => [s.dataset.unit, s.value]));
  if (Object.values(units).some((v) => !v)) return cuProgress('Choose all four units first.');
  $('#cu-import').disabled = true;
  try {
    const r = await window.vortex.importCumulus(units);
    cuProgress(`Done: ${r.days} days from ${r.first} to ${r.last}; ${r.imported} added or filled in.`
      + (r.dayfile && !r.usedDayfile ? ' dayfile.txt didn’t match the logs’ layout, so only the logs were used.' : '')
      + ' Open the dashboard’s Records view to see them.');
  } catch (e) { cuProgress(`Import failed: ${String(e.message).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')}`); }
  finally { $('#cu-import').disabled = false; }
}

function showError(msg) { const e = $('#error'); e.textContent = msg || ''; e.hidden = !msg; if (msg) e.scrollIntoView({ behavior: 'smooth' }); }

async function save(data) {
  const err = validate(data);
  if (err) return showError(err);
  showError('');
  await window.vortex.saveSettings(data);
}

(async () => {
  state = await window.vortex.getSettings();
  $('#version').textContent = `Version ${state.version}${state.port ? ` · dashboard on port ${state.port}` : state.remoteUrl ? ` · showing ${state.remoteUrl}` : ''}`;
  $('#first-run').hidden = state.exists;
  if (state.serverError) showError(`The server could not start: ${state.serverError}`);
  if (state.platform === 'linux' || state.store) $('#login-row').hidden = true;
  if (state.store) $('#update-row').hidden = true; // the Microsoft Store updates this copy
  $('#encrypt-help').textContent = state.canEncrypt
    ? 'API keys are stored encrypted with your operating system’s key store.'
    : 'Your operating system has no key store available, so API keys are stored in plain text in the app’s settings file.';

  const sel = $('#source');
  for (const [id, p] of Object.entries(PROVIDERS)) sel.append(new Option(p.label, id));
  fill();
  sel.value = state.env.DATA_SOURCE || (state.exists ? 'local' : '');
  renderSource(sel.value);

  $('#mode').value = state.desktop.mode === 'remote' ? 'remote' : 'local';
  renderMode();

  sel.addEventListener('change', () => { renderSource(sel.value); renderMode(); });
  $('#mode').addEventListener('change', () => { renderMode(); renderTunnel(); });
  $('#tunnel').value = state.desktop.tunnel || 'off';
  renderTunnel();
  $('#tunnel').addEventListener('change', renderTunnel);
  // People paste the whole command from Cloudflare's page; keep only the token.
  for (const ev of ['change', 'paste', 'blur']) form.TUNNEL_TOKEN.addEventListener(ev, () => setTimeout(cleanToken));
  form.TUNNEL_TOKEN.addEventListener('input', () => { $('#token-note').hidden = true; $('#token-note').textContent = ''; });
  form.PORT.addEventListener('input', renderTunnel);
  window.vortex.onTunnelStatus((s) => { state.tunnel = s; renderTunnelStatus(s); });
  $('#cu-pick').addEventListener('click', pickCumulus);
  $('#open-reports').addEventListener('click', () => window.vortex.openReports());
  $('#webcam-pick').addEventListener('click', async () => {
    const file = await window.vortex.pickWebcam();
    if (file) { $('#webcam-url').value = file; $('[name="WEBCAM_ENABLED"]').checked = true; }
  });
  $('#noaa-key-pick').addEventListener('click', async () => {
    const file = await window.vortex.pickSshKey();
    if (file) $('#noaa-key').value = file;
  });
  $('#noaa-folder-pick').addEventListener('click', async () => {
    const dir = await window.vortex.pickFolder();
    if (dir) $('#noaa-folder').value = dir;
  });
  showUploadStatus();
  $('#cu-import').addEventListener('click', importCumulus);
  window.vortex.onCumulusProgress?.(cuProgress);
  // Importing needs Tornyx's own server running here, with the saved settings.
  if (!state.port) { $('#cu-pick').disabled = true; cuProgress('Save your settings first; importing works once Tornyx is running with them.'); }
  document.querySelectorAll('a[data-link]').forEach((a) => a.addEventListener('click', (e) => { e.preventDefault(); window.vortex.openExternal(a.dataset.link); }));
  $('#lan').addEventListener('change', renderLan);
  form.PORT.addEventListener('input', renderLan);
  $('#open-bg').addEventListener('click', (e) => { e.preventDefault(); window.vortex.openBackgrounds(); });
  form.addEventListener('submit', (e) => { e.preventDefault(); save(collect()); });
  $('#demo').addEventListener('click', () => { const d = collect(); d.env.DATA_SOURCE = 'demo'; d.desktop.mode = 'local'; save(d); });
})();

document.getElementById('check-update')?.addEventListener('click', () => window.vortex.checkForUpdates());

// How the last NOAA report copies and uploads went (from the running server).
async function showUploadStatus() {
  const list = (await window.vortex.uploadStatus?.().catch(() => null)) || [];
  const el = $('#noaa-upload-status');
  el.hidden = !list.length;
  const t = (ms) => new Date(ms).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
  el.replaceChildren(...list.map((u) => {
    const line = document.createElement('div');
    const where = u.to ? `${u.kind === 'folder' ? 'Copying to' : 'Uploading to'} ${u.to}` : (u.kind === 'folder' ? 'Copying to a folder' : 'Uploading');
    line.textContent = u.ok === false ? `${where} didn’t work${u.at ? ` (${t(u.at)})` : ''}: ${u.error}`
      : u.at ? `${where}. Last checked ${t(u.at)}: ${u.files ? `${u.files} report${u.files === 1 ? '' : 's'} ${u.kind === 'folder' ? 'copied' : 'sent'}` : 'nothing had changed'}.`
        : `${where}: starts shortly.`;
    if (u.ok === false) line.className = 'bad';
    return line;
  }));
}

// The tunnel token from what was pasted: the token, or Cloudflare's whole command
// (`cloudflared.exe service install eyJ…` on Windows, `… run --token eyJ…` elsewhere).
// Same as tokenFrom() in tunnel.mjs.
function tokenFrom(text) {
  const s = String(text || '').trim();
  const found = s.match(/eyJ[A-Za-z0-9+/_-]{20,}={0,2}/g);
  return found ? found.sort((a, b) => b.length - a.length)[0] : s;
}

function cleanToken() {
  const el = form.TUNNEL_TOKEN;
  const pasted = el.value.trim();
  const t = tokenFrom(pasted);
  el.value = t;
  const note = $('#token-note');
  if (t && !t.startsWith('eyJ')) note.textContent = 'That doesn’t look like a tunnel token (they start with eyJ). Paste the whole command from Cloudflare’s page.';
  else if (t !== pasted) note.textContent = 'Got it: took the token out of the command you pasted.';
  else if (!t) note.textContent = '';
  note.hidden = !note.textContent;
}
