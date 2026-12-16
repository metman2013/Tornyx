// Settings page: import Cumulus history. The files are read and summarized
// here in the browser (web/js/cumulus.js); only the day summaries are sent.
import { UNIT_CHOICES, unitsFromIni, guessUnits, addMonthlyLog, applyDayfile, finish, summaryOf, isMonthlyLog, localClock } from '/js/cumulus.js';

const $ = (s) => document.querySelector(s);
let found = null;

async function api(route, data) {
  const res = await fetch(`api/${route}`, data === undefined ? { cache: 'no-store' } : {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-vortex-admin': '1' }, body: JSON.stringify(data),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(j.error || `Error ${res.status}`);
  return j;
}

const progress = (msg) => { const p = $('#cu-progress'); p.textContent = msg || ''; p.hidden = !msg; };
const fileName = (f) => f.name.toLowerCase();
// Monthly logs in date order: Jan24log.txt -> 2024-01.
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const logOrder = (f) => { const n = fileName(f); const m = MONTHS.indexOf(n.slice(0, 3)); return Number(n.slice(3, 5)) * 100 + (m < 0 ? 0 : m + 1); };

async function choose(files) {
  files = [...files];
  const logs = files.filter((f) => isMonthlyLog(f.name)).sort((a, b) => logOrder(a) - logOrder(b));
  const dayfile = files.find((f) => fileName(f) === 'dayfile.txt');
  const ini = files.find((f) => fileName(f) === 'cumulus.ini');
  if (!logs.length && !dayfile) { found = null; $('#cu-found').hidden = true; progress('No Cumulus files there: look for the monthly logs (Jan24log.txt, …) and dayfile.txt in Cumulus’s data folder.'); return; }
  const units = { ...guessUnits(logs.length ? await logs[logs.length - 1].text() : ''), ...(ini ? unitsFromIni(await ini.text()) : {}) };
  found = { logs, dayfile, ini };
  $('#cu-summary').textContent = `Found ${logs.length} monthly log${logs.length === 1 ? '' : 's'}${logs.length ? ` (${logs[0].name} to ${logs[logs.length - 1].name})` : ''}${dayfile ? ' and dayfile.txt' : ''}${ini ? ', with Cumulus.ini' : ''}.`;
  const box = $('#cu-units');
  box.replaceChildren(...Object.entries({ temp: 'Temperature', wind: 'Wind', pressure: 'Pressure', rain: 'Rain' }).map(([k, label]) => {
    const l = document.createElement('label'); l.textContent = label;
    const s = document.createElement('select'); s.name = `cu-${k}`;
    s.append(new Option('Choose…', ''));
    for (const [v, t] of Object.entries(UNIT_CHOICES[k])) s.append(new Option(t, v));
    s.value = units[k] || '';
    l.append(s); return l;
  }));
  $('#cu-found').hidden = false;
  progress('');
}

async function run() {
  const units = Object.fromEntries(['temp', 'wind', 'pressure', 'rain'].map((k) => [k, $(`[name="cu-${k}"]`).value]));
  if (Object.values(units).some((v) => !v)) return progress('Choose all four units first.');
  const btn = $('#cu-import');
  btn.disabled = true;
  try {
    const { timezone } = await api('settings');
    const tz = timezone || undefined;
    const clock = localClock(tz);
    const days = {};
    let i = 0;
    for (const f of found.logs) {
      progress(`Reading ${f.name} (${++i} of ${found.logs.length})…`);
      addMonthlyLog(days, await f.text(), units, tz, clock);
    }
    let df = { used: false, added: 0 };
    if (found.dayfile) { progress('Reading dayfile.txt…'); df = applyDayfile(days, await found.dayfile.text(), units, tz, clock); }
    finish(days);
    const keys = Object.keys(days).sort();
    let imported = 0;
    for (let k = 0; k < keys.length; k += 400) {
      progress(`Sending ${Math.min(k + 400, keys.length)} of ${keys.length} days…`);
      imported += (await api('import-days', { days: Object.fromEntries(keys.slice(k, k + 400).map((x) => [x, days[x]])) })).imported;
    }
    const s = summaryOf(days);
    progress(`Done: ${s.days} days from ${s.first} to ${s.last}; ${imported} added or filled in (days Vortex recorded fully itself were kept).`
      + (found.dayfile && !df.used ? ' dayfile.txt didn’t match the logs’ layout, so only the logs were used.' : ''));
  } catch (e) {
    progress(`Import failed: ${e.message}`);
  } finally { btn.disabled = false; }
}

$('#cu-folder').addEventListener('change', (e) => choose(e.target.files));
$('#cu-files').addEventListener('change', (e) => choose(e.target.files));
$('#cu-import').addEventListener('click', run);
