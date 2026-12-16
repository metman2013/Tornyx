// Month, Year, Records and Trends views, from the station's daily records
// (api/daily.json, see daily.js). Rendered into #view-rec.

import { dayList, records, totals, daysIn, monthName, dateAdd } from './daily.js';
import { TimeChart } from './charts.js';
import { compassDir } from './units.js';
import { noaaMonth, noaaYear, monthFile, yearFile } from './noaa.js';

const fin = (v) => v !== undefined && v !== null && Number.isFinite(v);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const noon = (date) => Date.parse(`${date}T12:00:00Z`);
const dateStr = (date, o = { month: 'short', day: 'numeric', year: 'numeric' }) => new Date(noon(date)).toLocaleDateString([], { ...o, timeZone: 'UTC' });
const COLORS = { high: '#f97316', low: '#38bdf8', avg: '#a3e635', rain: '#60a5fa' };

export function createRecordsView({ getJSON, state, $ }) {
  let data = null, loadedAt = 0, loading = null, chart = null;

  async function load(force = false) {
    if (!force && data && Date.now() - loadedAt < 5 * 60e3) return data;
    loading ??= getJSON('daily.json').then((j) => {
      data = { ...j, list: dayList(j.days || {}) };
      loadedAt = Date.now();
      return data;
    }).finally(() => { loading = null; });
    return loading;
  }

  // ---------------------------------------------------------------- formatting
  const f = () => state.fmt;
  const T = (v) => (fin(v) ? `${f().fTemp(v, 1)}°` : '—');
  const T0 = (v) => (fin(v) ? `${f().fTemp(v, 0)}°` : '—');
  const P = (v) => (fin(v) ? f().fPressure(v) : '—');
  const S = (v) => (fin(v) ? f().fSpeed(v) : '—');
  const R = (v) => (fin(v) ? f().fRain(v) : '—');
  const H = (v) => (fin(v) ? `${Math.round(v)}%` : '—');
  const degDays = (v) => (fin(v) ? Math.round(f().system === 'metric' ? v * 5 / 9 : v).toLocaleString() : '—');
  const units = () => f().u;

  function head({ label, title, prev, next, controls = '', note = '' }) {
    $('rec-label').textContent = label;
    $('rec-title').textContent = title;
    $('rec-note').innerHTML = note;
    const arrows = prev !== undefined || next !== undefined;
    const arrow = (href, label, ch) => (href ? `<a class="pill" href="${href}" aria-label="${label}">${ch}</a>` : `<span class="pill off" aria-hidden="true">${ch}</span>`);
    $('rec-controls').innerHTML = arrows ? arrow(prev, 'Previous', '‹') + controls + arrow(next, 'Next', '›') : controls;
  }

  function tiles(items) {
    return `<section class="card rec-tiles">${items.filter(Boolean).map(([k, v, sub]) => `<div class="rtile"><div class="k">${k}</div><div class="v">${v}</div>${sub ? `<div class="s">${sub}</div>` : ''}</div>`).join('')}</section>`;
  }

  function chartCard(title, id = 'rec-chart') {
    return `<section class="card rec-chart-card"><div class="label">${title}</div><div class="chart-box"><canvas id="${id}"></canvas><div class="chart-tip" id="${id}-tip" hidden></div></div><div class="legend" id="${id}-legend"></div></section>`;
  }

  // Daily highs and lows (lines) with rain (bars) for a list of days, filling gaps.
  function drawDays(list, { avg = false } = {}) {
    const canvas = $('rec-chart');
    if (!canvas) return;
    chart = new TimeChart(canvas, $('rec-chart-tip'), {
      axis: 'days', empty: 'No daily records for this period yet.',
      formatTime: (t) => new Date(t).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }),
    });
    if (!list.length) { chart.set({ times: [], series: [] }); return; }
    const byDate = new Map(list.map((d) => [d.date, d]));
    const times = [], rows = [];
    for (let d = list[0].date; d <= list[list.length - 1].date; d = dateAdd(d, 1)) { times.push(noon(d)); rows.push(byDate.get(d) || {}); }
    const fm = f();
    const col = (k, conv) => rows.map((r) => (fin(r[k]) ? conv(r[k]) : NaN));
    const series = [
      { label: 'High', color: COLORS.high, values: col('th', fm.temp), fmt: (v) => v.toFixed(0), tipFmt: (v) => `${v.toFixed(1)}${fm.u.temp}` },
      { label: 'Low', color: COLORS.low, values: col('tl', fm.temp), fmt: (v) => v.toFixed(0), tipFmt: (v) => `${v.toFixed(1)}${fm.u.temp}` },
    ];
    if (avg) series.push({ label: 'Average', color: COLORS.avg, values: col('ta', fm.temp), width: 1.4, dash: [4, 3], fmt: (v) => v.toFixed(0), tipFmt: (v) => `${v.toFixed(1)}${fm.u.temp}` });
    if (rows.some((r) => fin(r.r))) series.push({ label: 'Rain', color: COLORS.rain, type: 'bar', axis: 'right', zero: true, values: col('r', fm.rain), fmt: (v) => v.toFixed(fm.system === 'metric' ? 0 : 1), tipFmt: (v) => `${v.toFixed(fm.system === 'metric' ? 1 : 2)} ${fm.u.rain}` });
    chart.set({ times, series });
    $('rec-chart-legend').innerHTML = series.map((s) => `<span><i style="background:${s.color}"></i>${s.label}</span>`).join('');
  }

  function progressNote(d) {
    const b = d.backfill || {};
    if (!d.list.length) return '';
    const first = d.list[0].date;
    if (b.done) return `Records since ${dateStr(first)}.`;
    if (b.running) return `Records since ${dateStr(first)} · filling in older days from the station’s archive…`;
    return `Records since ${dateStr(first)}.`;
  }

  // ---------------------------------------------------------------- month
  function month(d, arg) {
    const latest = d.list.at(-1).date.slice(0, 7);
    const ym = /^\d{4}-\d{2}$/.test(arg || '') ? arg : latest;
    const [y, m] = ym.split('-').map(Number);
    const prevYm = m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
    const nextYm = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
    const first = d.list[0].date.slice(0, 7);
    const list = daysIn(d.list, ym);
    head({
      label: 'Month', title: `${monthName(m)} ${y}`,
      prev: prevYm >= first ? `#month/${prevYm}` : null, next: nextYm <= latest ? `#month/${nextYm}` : null,
      controls: `<a class="pill" href="#year/${y}">${y}</a>${list.length ? `<a class="pill" href="#noaa/${ym}" title="NOAA-style climatological summary (plain text, as Cumulus writes)">NOAA</a>` : ''}`,
      note: list.length ? `${list.length} day${list.length === 1 ? '' : 's'} on record${list.some((x) => !x.c) ? ' · <span class="partial-key">partial days</span> are dimmed' : ''}` : 'No records for this month.',
    });
    if (!list.length) return '';
    const t = totals(list), r = records(list), u = units();
    const html = tiles([
      ['Average high', T(t.avgHigh)], ['Average low', T(t.avgLow)],
      ['Warmest', T(r.tempHigh?.value), r.tempHigh && dateStr(r.tempHigh.date, { month: 'short', day: 'numeric' })],
      ['Coldest', T(r.tempLow?.value), r.tempLow && dateStr(r.tempLow.date, { month: 'short', day: 'numeric' })],
      ['Rain', `${R(t.rain)} <small>${u.rain}</small>`, `${t.rainDays} wet day${t.rainDays === 1 ? '' : 's'}`],
      ['Highest gust', `${S(r.gustHigh?.value)} <small>${u.speed}</small>`, r.gustHigh && dateStr(r.gustHigh.date, { month: 'short', day: 'numeric' })],
      ['Heating degree days', degDays(t.hdd), `Cooling ${degDays(t.cdd)}`],
      ['Average pressure', `${P(t.avgPressure)} <small>${u.pressure}</small>`],
    ]) + chartCard('Daily highs, lows and rain') + table(
      ['Day', 'High', 'Low', 'Avg', ['Dew pt', 'opt'], ['Humidity', 'opt'], ['Pressure', 'opt'], ['Wind', 'opt'], 'Gust', 'Rain'],
      list.map((x) => ({
        cls: x.c ? '' : 'partial',
        cells: [dateStr(x.date, { weekday: 'short', day: 'numeric' }), [T(x.th), 'hi'], [T(x.tl), 'lo'], T(x.ta), [T(x.da), 'opt'], [H(x.ha), 'opt'], [P(x.ba), 'opt'],
          [fin(x.wa) ? `${S(x.wa)}${fin(x.wd) ? ` ${compassDir(x.wd)}` : ''}` : '—', 'opt'], S(x.gh), x.r >= 0.005 ? R(x.r) : fin(x.r) ? '0' : '—'],
      })),
      ['Month', [T(t.avgHigh), 'hi'], [T(t.avgLow), 'lo'], T(t.avgTemp), [T(t.avgDew), 'opt'], [H(t.avgHumidity), 'opt'], [P(t.avgPressure), 'opt'], [S(t.avgWind), 'opt'], S(r.gustHigh?.value), R(t.rain)],
    );
    return { html, after: () => drawDays(list, { avg: true }) };
  }

  // ---------------------------------------------------------------- year
  function year(d, arg) {
    const latest = Number(d.list.at(-1).date.slice(0, 4)), first = Number(d.list[0].date.slice(0, 4));
    const y = /^\d{4}$/.test(arg || '') ? Number(arg) : latest;
    const list = daysIn(d.list, String(y));
    head({
      label: 'Year', title: String(y),
      prev: y > first ? `#year/${y - 1}` : null, next: y < latest ? `#year/${y + 1}` : null,
      controls: list.length ? `<a class="pill" href="#noaa/${y}" title="NOAA-style climatological summary (plain text, as Cumulus writes)">NOAA</a>` : '',
      note: list.length ? `${list.length} day${list.length === 1 ? '' : 's'} on record` : 'No records for this year.',
    });
    if (!list.length) return '';
    const t = totals(list), r = records(list), u = units();
    const months = [];
    for (let m = 1; m <= 12; m++) {
      const ym = `${y}-${String(m).padStart(2, '0')}`;
      const ml = daysIn(list, ym);
      if (!ml.length) continue;
      const mt = totals(ml), mr = records(ml);
      months.push({ cls: '', href: `#month/${ym}`, cells: [monthName(m).slice(0, 3), [T(mt.avgHigh), 'hi'], [T(mt.avgLow), 'lo'], [T0(mr.tempHigh?.value), 'hi opt'], [T0(mr.tempLow?.value), 'lo opt'], R(mt.rain), [String(mt.rainDays), 'opt'], S(mr.gustHigh?.value), [`${mt.frostDays}`, 'opt'], [degDays(mt.hdd), 'opt']] });
    }
    const html = tiles([
      ['Average high', T(t.avgHigh)], ['Average low', T(t.avgLow)],
      ['Warmest', T(r.tempHigh?.value), r.tempHigh && dateStr(r.tempHigh.date, { month: 'short', day: 'numeric' })],
      ['Coldest', T(r.tempLow?.value), r.tempLow && dateStr(r.tempLow.date, { month: 'short', day: 'numeric' })],
      ['Rain', `${R(t.rain)} <small>${u.rain}</small>`, `${t.rainDays} wet days`],
      ['Wettest day', `${R(r.rainDay?.value)} <small>${u.rain}</small>`, r.rainDay && dateStr(r.rainDay.date, { month: 'short', day: 'numeric' })],
      ['Highest gust', `${S(r.gustHigh?.value)} <small>${u.speed}</small>`, r.gustHigh && dateStr(r.gustHigh.date, { month: 'short', day: 'numeric' })],
      ['Frost days', String(t.frostDays), `${t.hotDays} days ≥ ${f().system === 'metric' ? '32°' : '90°'}`],
    ]) + chartCard('Daily highs, lows and rain') + table(
      ['Month', 'Avg high', 'Avg low', ['High', 'opt'], ['Low', 'opt'], 'Rain', ['Wet days', 'opt'], 'Gust', ['Frost', 'opt'], ['HDD', 'opt']],
      months,
      ['Year', [T(t.avgHigh), 'hi'], [T(t.avgLow), 'lo'], [T0(r.tempHigh?.value), 'hi opt'], [T0(r.tempLow?.value), 'lo opt'], R(t.rain), [String(t.rainDays), 'opt'], S(r.gustHigh?.value), [String(t.frostDays), 'opt'], [degDays(t.hdd), 'opt']],
    );
    return { html, after: () => drawDays(list) };
  }

  // ---------------------------------------------------------------- records
  function recordsView(d, arg) {
    const years = [...new Set(d.list.map((x) => x.date.slice(0, 4)))].reverse();
    const scope = arg || 'all';
    let list = d.list, label = 'All time';
    if (/^\d{4}$/.test(scope)) { list = daysIn(d.list, scope); label = scope; }
    else if (/^m\d{1,2}$/.test(scope)) { const m = scope.slice(1).padStart(2, '0'); list = d.list.filter((x) => x.date.slice(5, 7) === m); label = `Every ${monthName(Number(m))}`; }
    const opts = [['all', 'All time'], ...years.map((y) => [y, y]), ...Array.from({ length: 12 }, (_, i) => [`m${i + 1}`, `Every ${monthName(i + 1)}`])];
    head({
      label: 'Records', title: label,
      controls: `<select id="rec-scope" class="pill" aria-label="Period">${opts.map(([v, l]) => `<option value="${v}"${v === scope ? ' selected' : ''}>${l}</option>`).join('')}</select>`,
      note: progressNote(d),
    });
    if (!list.length) return '';
    const r = records(list), u = units();
    const when = (x) => (x ? `${dateStr(x.date)}${x.at ? ` · ${new Date(x.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', timeZone: state.tz })}` : ''}` : '');
    const row = (k, v, x) => (x ? `<tr><th>${k}</th><td class="v">${v}</td><td class="d">${when(x)}</td></tr>` : '');
    const group = (title, rows) => { const body = rows.join(''); return body ? `<section class="card rec-group"><div class="label">${title}</div><table class="rec-list">${body}</table></section>` : ''; };
    // Wettest and driest, warmest and coldest months (whole months only).
    const byMonth = new Map();
    for (const x of list) { const k = x.date.slice(0, 7); if (!byMonth.has(k)) byMonth.set(k, []); byMonth.get(k).push(x); }
    const fullMonths = [...byMonth.entries()].filter(([k, l]) => l.length >= new Date(Date.UTC(+k.slice(0, 4), +k.slice(5, 7), 0)).getUTCDate() - 1).map(([k, l]) => ({ k, t: totals(l) }));
    const pick = (fn, better) => fullMonths.filter((m) => fin(fn(m))).reduce((a, b) => (!a || better(fn(b), fn(a)) ? b : a), null);
    const mRow = (k, m, v) => (m ? `<tr><th>${k}</th><td class="v">${v}</td><td class="d">${monthName(+m.k.slice(5, 7))} ${m.k.slice(0, 4)}</td></tr>` : '');
    const wettest = pick((m) => m.t.rain, (a, b) => a > b), driest = pick((m) => m.t.rain, (a, b) => a < b);
    const warmest = pick((m) => (m.t.avgHigh + m.t.avgLow) / 2, (a, b) => a > b), coldest = pick((m) => (m.t.avgHigh + m.t.avgLow) / 2, (a, b) => a < b);
    const meanT = (m) => T((m.t.avgHigh + m.t.avgLow) / 2);
    return group('Temperature', [
      row('Highest', T(r.tempHigh?.value), r.tempHigh), row('Lowest', T(r.tempLow?.value), r.tempLow),
      row('Warmest night (highest low)', T(r.highestLow?.value), r.highestLow), row('Coldest day (lowest high)', T(r.lowestHigh?.value), r.lowestHigh),
      row('Largest daily range', fin(r.tempRange?.value) ? `${f().system === 'metric' ? (r.tempRange.value * 5 / 9).toFixed(1) : r.tempRange.value.toFixed(1)}°` : '—', r.tempRange),
      row('Highest feels like', T(r.feelsHigh?.value), r.feelsHigh), row('Lowest feels like', T(r.feelsLow?.value), r.feelsLow),
      mRow('Warmest month (mean)', warmest, warmest && meanT(warmest)), mRow('Coldest month (mean)', coldest, coldest && meanT(coldest)),
    ]) + group('Rain', [
      row('Wettest day', `${R(r.rainDay?.value)} ${u.rain}`, r.rainDay), row('Highest rate', `${R(r.rainRate?.value)} ${u.rain}/hr`, r.rainRate?.value > 0 && r.rainRate),
      mRow('Wettest month', wettest, wettest && `${R(wettest.t.rain)} ${u.rain}`), mRow('Driest month', driest, driest && `${R(driest.t.rain)} ${u.rain}`),
      row('Longest dry spell', `${r.dryStreak?.value} days`, r.dryStreak && { ...r.dryStreak, date: r.dryStreak.date }).replace('</td></tr>', ' (ending)</td></tr>'),
      row('Longest wet spell', `${r.wetStreak?.value} days`, r.wetStreak).replace('</td></tr>', ' (ending)</td></tr>'),
    ]) + group('Wind', [
      row('Highest gust', `${S(r.gustHigh?.value)} ${u.speed}`, r.gustHigh), row('Highest wind', `${S(r.windHigh?.value)} ${u.speed}`, r.windHigh),
    ]) + group('Humidity and pressure', [
      row('Highest dew point', T(r.dewHigh?.value), r.dewHigh), row('Lowest dew point', T(r.dewLow?.value), r.dewLow),
      row('Lowest humidity', H(r.humidityLow?.value), r.humidityLow),
      row('Highest pressure', `${P(r.pressureHigh?.value)} ${u.pressure}`, r.pressureHigh), row('Lowest pressure', `${P(r.pressureLow?.value)} ${u.pressure}`, r.pressureLow),
    ]) + group('Sun', [
      row('Highest solar radiation', fin(r.solarHigh?.value) ? `${Math.round(r.solarHigh.value)} W/m²` : '—', r.solarHigh), row('Highest UV index', fin(r.uvHigh?.value) ? String(Math.round(r.uvHigh.value)) : '—', r.uvHigh),
    ]);
  }

  // ---------------------------------------------------------------- trends
  const PERIODS = [['30', '30 days'], ['90', '90 days'], ['365', '1 year'], ['all', 'All']];
  function trends(d, arg) {
    const period = PERIODS.some(([k]) => k === arg) ? arg : '90';
    const last = d.list.at(-1).date;
    const list = period === 'all' ? d.list : d.list.filter((x) => x.date > dateAdd(last, -Number(period)));
    head({
      label: 'Trends', title: PERIODS.find(([k]) => k === period)[1],
      controls: `<span class="seg">${PERIODS.map(([k, l]) => `<a class="tab${k === period ? ' active' : ''}" href="#trends/${k}">${l}</a>`).join('')}</span>`,
      note: progressNote(d),
    });
    const t = totals(list), r = records(list), u = units();
    // Same period a year earlier, when there's data for it.
    let compare = '';
    if (period !== 'all' && list.length) {
      const prev = d.list.filter((x) => x.date >= dateAdd(list[0].date, -365) && x.date <= dateAdd(last, -365));
      if (prev.length > list.length * 0.8) {
        const pt = totals(prev);
        const dT = (t.avgHigh + t.avgLow) / 2 - (pt.avgHigh + pt.avgLow) / 2;
        const deg = f().system === 'metric' ? dT * 5 / 9 : dT;
        compare = `<span>${Math.abs(deg).toFixed(1)}° ${deg >= 0 ? 'warmer' : 'cooler'} and ${R(Math.abs(t.rain - pt.rain))} ${u.rain} ${t.rain >= pt.rain ? 'wetter' : 'drier'} than a year earlier</span>`;
      }
    }
    return {
      html: chartCard('Daily highs, lows and rain') + tiles([
        ['Average high', T(t.avgHigh)], ['Average low', T(t.avgLow)],
        ['Rain', `${R(t.rain)} <small>${u.rain}</small>`, `${t.rainDays} wet days`],
        ['Warmest', T(r.tempHigh?.value), r.tempHigh && dateStr(r.tempHigh.date)],
        ['Coldest', T(r.tempLow?.value), r.tempLow && dateStr(r.tempLow.date)],
        ['Highest gust', `${S(r.gustHigh?.value)} <small>${u.speed}</small>`, r.gustHigh && dateStr(r.gustHigh.date)],
      ]) + (compare ? `<section class="card rec-compare">${compare}</section>` : ''),
      after: () => drawDays(list, { avg: period !== 'all' && period !== '365' }),
    };
  }

  // ---------------------------------------------------------------- NOAA report
  // The plain-text monthly or yearly summary Cumulus users know (NOAAMO / NOAAYR files).
  function noaa(d, arg) {
    const latest = d.list.at(-1).date, first = d.list[0].date;
    const isMonth = /^\d{4}-\d{2}$/.test(arg || '');
    const period = isMonth ? arg : /^\d{4}$/.test(arg || '') ? arg : latest.slice(0, 7);
    const monthly = period.length === 7;
    const [y, m] = period.split('-').map(Number);
    const step = (n) => {
      if (!monthly) return String(y + n);
      const t = new Date(Date.UTC(y, m - 1 + n, 1));
      return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, '0')}`;
    };
    const prev = step(-1), next = step(1);
    const firstP = monthly ? first.slice(0, 7) : first.slice(0, 4), lastP = monthly ? latest.slice(0, 7) : latest.slice(0, 4);
    const back = monthly ? `#month/${period}` : `#year/${y}`;
    const file = monthly ? monthFile(y, m) : yearFile(y);
    head({
      label: 'NOAA report', title: monthly ? `${monthName(m)} ${y}` : String(y),
      prev: prev >= firstP ? `#noaa/${prev}` : null, next: next <= lastP ? `#noaa/${next}` : null,
      // The Android app's WebView can't save downloads; it copies the text instead.
      controls: `<a class="pill" href="${back}">${monthly ? 'Month' : 'Year'}</a><button type="button" class="pill" id="noaa-save">${window.VortexAndroid ? 'Copy' : 'Download'}</button>`,
      note: `Climatological summary in the classic NOAA text layout · ${file}`,
    });
    const c = state.config || {};
    const o = { days: d.days || {}, units: f().system, tz: d.timezone || c.timezone || undefined, name: c.stationName, location: c.tagline, latitude: c.latitude, longitude: c.longitude };
    const text = monthly ? noaaMonth({ ...o, year: y, month: m }) : noaaYear({ ...o, year: y });
    const esc = text.replace(/&/g, '&amp;').replace(/</g, '&lt;');
    return {
      html: `<section class="card noaa-card"><pre class="noaa-text">${esc}</pre></section>`,
      after: () => $('noaa-save')?.addEventListener('click', async (e) => {
        if (window.VortexAndroid) {
          const ta = Object.assign(document.createElement('textarea'), { value: text });
          try { await navigator.clipboard.writeText(text); } catch { document.body.append(ta); ta.select(); document.execCommand('copy'); ta.remove(); }
          e.target.textContent = 'Copied';
          return;
        }
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
        a.download = file;
        document.body.append(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 10e3);
      }),
    };
  }

  // ---------------------------------------------------------------- table
  function table(headers, rows, foot) {
    const cell = (c, tag = 'td') => (Array.isArray(c) ? `<${tag} class="${c[1]}">${c[0]}</${tag}>` : `<${tag}>${c}</${tag}>`);
    return `<section class="card rec-table-card"><div class="table-wrap"><table class="rec-table">
      <thead><tr>${headers.map((h) => cell(h, 'th')).join('')}</tr></thead>
      <tbody>${rows.map((r) => `<tr class="${r.cls}"${r.href ? ` data-href="${r.href}"` : ''}>${r.cells.map((c, i) => (i === 0 && r.href ? `<td><a href="${r.href}">${c}</a></td>` : cell(c))).join('')}</tr>`).join('')}</tbody>
      ${foot ? `<tfoot><tr>${foot.map((c) => cell(c)).join('')}</tr></tfoot>` : ''}
    </table></div></section>`;
  }

  // ---------------------------------------------------------------- show
  const VIEWS = { month, year, records: recordsView, trends, noaa };

  async function show(view, arg) {
    const body = $('rec-body');
    let d;
    try {
      d = await load();
    } catch {
      d = null;
    }
    if (state.view !== view) return; // moved on while loading
    if (!d || !d.list.length) {
      head({ label: { month: 'Month', year: 'Year', records: 'Records', trends: 'Trends', noaa: 'NOAA report' }[view], title: 'No daily records yet' });
      body.innerHTML = `<section class="card rec-empty"><p>${d ? 'Vortex saves a summary of every day. The first one appears after the station has reported for a while; with Ambient Weather, past days are filled in from its archive in the background.' : 'Daily records come from your own station: they’re kept by the Vortex server, the desktop app, and the Android app’s “My station” mode.'}</p></section>`;
      return;
    }
    const out = VIEWS[view](d, arg) || '';
    body.innerHTML = typeof out === 'string' ? out : out.html;
    body.querySelectorAll('tr[data-href]').forEach((tr) => tr.addEventListener('click', (e) => { if (e.target.tagName !== 'A') location.hash = tr.dataset.href; }));
    $('rec-scope')?.addEventListener('change', (e) => { location.hash = `#records/${e.target.value}`; });
    if (out.after) out.after();
  }

  return { show, refresh: () => load(true).catch(() => {}) };
}
