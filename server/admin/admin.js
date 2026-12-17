// Tornyx server settings page (served by the server at /admin/).
const PROVIDERS = window.VORTEX_PROVIDERS;
const $ = (s) => document.querySelector(s);
const form = $('#form');
let state;

async function api(route, data) {
  const res = await fetch(`api/${route}`, data === undefined ? { cache: 'no-store' } : {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-vortex-admin': '1' }, body: JSON.stringify(data),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(j.error || `Error ${res.status}`), { status: res.status });
  return j;
}

function showError(msg) { const e = $('#error'); e.textContent = msg || ''; e.hidden = !msg; if (msg) e.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
function notice(msg) { const e = $('#notice'); e.textContent = msg || ''; e.hidden = !msg; }

// ---------------------------------------------------------------- form
function renderSource(value) {
  const p = PROVIDERS[value] || PROVIDERS[''];
  const help = $('#source-help');
  help.textContent = p.help ? `${p.help} ` : '';
  if (p.link) { const a = document.createElement('a'); a.href = p.link; a.target = '_blank'; a.rel = 'noopener'; a.textContent = `Open ${new URL(p.link).hostname}`; help.append(a); }
  if (value === 'local') help.textContent = 'Your station sends readings straight to this server (see Station uploads below).';
  $('#provider-fields').replaceChildren(...(p.fields || []).map(([name, label, secret]) => {
    const l = document.createElement('label');
    l.append(label);
    if (state.saved.includes(name)) l.append(savedTag());
    const i = document.createElement('input');
    i.name = name; i.type = secret ? 'password' : 'text'; i.autocomplete = 'off'; i.spellcheck = false;
    if (secret) i.placeholder = state.secretsSet.includes(name) ? 'Saved (leave blank to keep it)' : '';
    else i.value = state.env[name] || '';
    i.required = (!/MAC_ADDRESS$/.test(name) && !secret) || (secret && !state.secretsSet.includes(name));
    l.append(i);
    return l;
  }));
}

function savedTag() { const s = document.createElement('span'); s.className = 'saved-here'; s.textContent = 'saved here'; s.title = 'Set on this page; it takes the place of the container’s setting.'; return s; }

function fill() {
  for (const el of form.elements) {
    if (!el.name || el.closest('#provider-fields')) continue;
    const v = state.env[el.name];
    if (el.type === 'checkbox') el.checked = v === undefined || v === '' ? el.dataset.default === 'true' : /^(1|true|yes|on)$/i.test(v);
    else if (el.type === 'password') el.placeholder = state.secretsSet.includes(el.name) ? 'Saved (leave blank to keep it)' : el.placeholder;
    else if (v) el.value = v.toLowerCase && el.tagName === 'SELECT' ? v.toLowerCase() : v;
    if (state.saved.includes(el.name)) (el.closest('label') || el).append(savedTag());
  }
}

function collect() {
  const env = {};
  for (const el of form.elements) {
    if (!el.name || el.disabled) continue;
    env[el.name] = el.type === 'checkbox' ? String(el.checked) : el.value.trim();
  }
  return env;
}

function validate(env) {
  if (!env.DATA_SOURCE) return 'Choose where your weather data comes from.';
  if (env.DATA_SOURCE === 'openmeteo' && (!env.LATITUDE || !env.LONGITUDE)) return 'Enter your latitude and longitude for model data.';
  for (const k of ['LATITUDE', 'LONGITUDE', 'HISTORY_HOURS', 'POLL_SECONDS', 'RADAR_ZOOM']) if (env[k] && !isFinite(Number(env[k]))) return `${k.replace('_', ' ').toLowerCase()} must be a number.`;
  if (env.TIMEZONE) { try { new Intl.DateTimeFormat('en', { timeZone: env.TIMEZONE }); } catch { return 'Unknown time zone. Use a name like America/New_York, or leave it blank.'; } }
  return null;
}

// ---------------------------------------------------------------- restart
async function afterSave(r, what) {
  if (!r.restarting) {
    notice(`${what} Restart Tornyx to apply them (for example: sudo systemctl restart tornyx).`);
    return;
  }
  $('#main').hidden = true;
  $('#restarting').hidden = false;
  await new Promise((ok) => setTimeout(ok, 2500));
  for (let i = 0; i < 60; i++) {
    try { const res = await fetch('/healthz', { cache: 'no-store' }); if (res.ok) { location.reload(); return; } } catch { /* still starting */ }
    await new Promise((ok) => setTimeout(ok, 1500));
  }
  $('#restart-msg').textContent = 'Tornyx hasn’t come back yet. Check the container or service (docker logs tornyx), then reload this page.';
}

// ---------------------------------------------------------------- status
function renderStatus(s) {
  const t = (ms) => new Date(ms).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
  $('#st-source').textContent = s.source || '—';
  if (s.lastReading) {
    const min = Math.round((Date.now() - s.lastReading) / 60e3);
    $('#st-reading').textContent = `${t(s.lastReading)} (${min < 1 ? 'just now' : min < 120 ? `${min} min ago` : `${Math.round(min / 60)} hr ago`})`;
  } else $('#st-reading').textContent = 'None yet';
  const d = s.daily || {};
  $('#st-daily').textContent = d.days
    ? `${d.days} day${d.days === 1 ? '' : 's'}${d.oldest ? `, since ${new Date(`${d.oldest}T12:00:00Z`).toLocaleDateString([], { dateStyle: 'medium', timeZone: 'UTC' })}` : ''}${d.running ? ' · filling in older days…' : d.done ? ' · archive fully read' : ''}`
    : 'None yet';
  const list = s.upload || [];
  $('#st-upload-label').hidden = $('#st-upload').hidden = !list.length;
  $('#st-upload').replaceChildren(...list.map((u) => {
    const line = document.createElement('div');
    line.textContent = uploadLine(u, t);
    if (u.ok === false) line.className = 'bad';
    return line;
  }));
  $('#st-error').hidden = !s.lastError;
  $('#st-error').textContent = s.lastError ? `Last error: ${s.lastError}` : '';
}

/** One destination's last copy or upload, in words. */
function uploadLine(u, t) {
  const where = u.to ? `${u.kind === 'folder' ? 'Folder' : 'Upload to'} ${u.to}` : (u.kind === 'folder' ? 'Folder' : 'Upload');
  if (u.ok === false) return `${where}: not working${u.at ? ` (${t(u.at)})` : ''}: ${u.error}`;
  if (!u.at) return `${where}: starts shortly`;
  return `${where}: last checked ${t(u.at)}, ${u.files ? `${u.kind === 'folder' ? 'copied' : 'sent'} ${u.files} report${u.files === 1 ? '' : 's'}` : 'nothing changed'}`;
}

function renderPassword() {
  const set = state.passwordSet;
  $('#logout').hidden = !set;
  $('#pw-current-row').hidden = !set || state.envPassword;
  $('#pw-remove').hidden = !set || state.envPassword;
  $('#pw-save').textContent = set ? 'Change password' : 'Set password';
  $('#pw-help').textContent = state.envPassword
    ? 'The password is set by ADMIN_PASSWORD in the container’s settings.'
    : set ? 'This page asks for the password on every device.'
      : 'This page only opens from your home network. Add a password if others use your network.';
  $('#password-form').querySelectorAll('input, button[type=submit]').forEach((el) => { el.disabled = state.envPassword; });
}

// ---------------------------------------------------------------- start
async function load() {
  const st = await api('state');
  $('#version').textContent = `Version ${st.version}`;
  if (!st.signedIn) { $('#login').hidden = false; $('#main').hidden = true; return; }
  state = await api('settings');
  $('#login').hidden = true;
  $('#main').hidden = false;
  renderStatus(state.status);
  renderPassword();
  if (state.restart === 'manual') $('#save').textContent = 'Save';
  const sel = $('#source');
  sel.replaceChildren(...Object.entries(PROVIDERS).map(([id, p]) => new Option(p.label, id)));
  sel.value = state.env.DATA_SOURCE || '';
  fill();
  renderSource(sel.value);
  sel.addEventListener('change', () => renderSource(sel.value));
}

$('#login').addEventListener('submit', async (e) => {
  e.preventDefault();
  try { await api('login', { password: e.target.password.value }); showError(''); location.reload(); } catch (err) { showError(err.message); }
});
$('#logout').addEventListener('click', async () => { await api('logout', {}).catch(() => {}); location.reload(); });

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const env = collect();
  const err = validate(env);
  if (err) return showError(err);
  showError('');
  try { await afterSave(await api('settings', { env }), 'Settings saved.'); } catch (x) { if (x.status === 401) location.reload(); else showError(x.message); }
});
$('#reset').addEventListener('click', async () => {
  if (!confirm('Forget the settings saved on this page and use the container’s (its environment variables) again?')) return;
  try { await afterSave(await api('reset', {}), 'Saved settings removed.'); } catch (x) { showError(x.message); }
});
$('#password-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target;
  if (f.password.value.length < 8) return showError('Choose a password of at least 8 characters.');
  try {
    await api('password', { current: f.current.value, password: f.password.value });
    showError(''); notice('Password saved. Other devices need to sign in again.');
    f.reset(); state.passwordSet = true; renderPassword();
  } catch (x) { showError(x.message); }
});
$('#pw-remove').addEventListener('click', async () => {
  const f = $('#password-form');
  if (!f.current.value) return showError('Enter your current password to remove it.');
  try {
    await api('password', { current: f.current.value, password: '' });
    showError(''); notice('Password removed. The page still only opens from your home network.');
    f.reset(); state.passwordSet = false; renderPassword();
  } catch (x) { showError(x.message); }
});

load().catch((e) => showError(`Couldn’t load the settings: ${e.message}`));
