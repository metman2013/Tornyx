// Small dependency-free canvas charts: a sparkline and an interactive
// time-series chart with gradient fills, gridlines and a hover tooltip.

function setupCanvas(canvas) {
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  return { ctx, w, h };
}

// Returns the color with an alpha channel, whatever CSS color syntax it uses.
const probe = document.createElement('canvas').getContext('2d');
function alpha(color, a) {
  probe.fillStyle = '#000'; probe.fillStyle = color;
  const c = probe.fillStyle; // normalized to #rrggbb or rgba(...)
  if (c.startsWith('#')) return c + Math.round(a * 255).toString(16).padStart(2, '0');
  return c.replace(/rgba?\(([^)]+?)(,\s*[\d.]+)?\)/, `rgba($1, ${a})`);
}

const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

export function sparkline(canvas, values, { color, fill = true } = {}) {
  const pts = values.filter((v) => isFinite(v));
  const { ctx, w, h } = setupCanvas(canvas);
  if (pts.length < 2) return;
  const min = Math.min(...pts), max = Math.max(...pts), span = max - min || 1;
  const stroke = color || css('--accent');
  const xy = values.map((v, i) => [(i / (values.length - 1)) * w, h - 3 - ((v - min) / span) * (h - 6)]);
  ctx.beginPath();
  let started = false;
  for (const [i, [x, y]] of xy.entries()) {
    if (!isFinite(values[i])) continue;
    if (!started) { ctx.moveTo(x, y); started = true; } else ctx.lineTo(x, y);
  }
  ctx.strokeStyle = stroke; ctx.lineWidth = 2; ctx.lineJoin = 'round'; ctx.stroke();
  if (fill) {
    ctx.lineTo(w, h); ctx.lineTo(0, h); ctx.closePath();
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, alpha(stroke, 0.33)); g.addColorStop(1, alpha(stroke, 0));
    ctx.fillStyle = g; ctx.fill();
  }
}

/**
 * series: [{ label, color, values:[number], type:'line'|'bar', fill:bool, axis:'left'|'right' }]
 * times: [ms]
 */
export class TimeChart {
  // axis: 'hours' (default) or 'days' (times are noon UTC of each date; labels by day or month).
  constructor(canvas, tip, { timeZone, formatTime, axis = 'hours', empty = 'Waiting for history…' } = {}) {
    this.canvas = canvas; this.tip = tip; this.timeZone = timeZone; this.axis = axis; this.empty = empty;
    this.formatTime = formatTime || ((t) => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', timeZone }));
    this.data = null;
    canvas.addEventListener('mousemove', (e) => this.hover(e));
    canvas.addEventListener('mouseleave', () => { this.hoverX = null; this.tip.hidden = true; this.draw(); });
    canvas.addEventListener('touchmove', (e) => { this.hover(e.touches[0]); }, { passive: true });
    new ResizeObserver(() => this.draw()).observe(canvas);
  }

  set(data) { this.data = data; this.draw(); }

  scale(values, padFrac = 0.1, zeroBased = false) {
    const v = values.filter((x) => isFinite(x));
    if (!v.length) return [0, 1];
    let min = Math.min(...v), max = Math.max(...v);
    if (zeroBased) min = Math.min(0, min);
    const pad = (max - min) * padFrac || Math.max(Math.abs(max) * 0.05, 0.5);
    return [zeroBased ? min : min - pad, max + pad];
  }

  draw() {
    const d = this.data;
    const { ctx, w, h } = setupCanvas(this.canvas);
    if (!d || !d.times.length) {
      ctx.fillStyle = css('--muted'); ctx.font = '14px system-ui'; ctx.textAlign = 'center';
      ctx.fillText(this.empty, w / 2, h / 2);
      return;
    }
    const pad = { l: 46, r: d.series.some((s) => s.axis === 'right') ? 46 : 14, t: 10, b: 26 };
    const pw = w - pad.l - pad.r, ph = h - pad.t - pad.b;
    const t0 = d.times[0], t1 = d.times[d.times.length - 1] || t0 + 1;
    const X = (t) => pad.l + ((t - t0) / (t1 - t0 || 1)) * pw;
    const axes = {};
    for (const axis of ['left', 'right']) {
      const ss = d.series.filter((s) => (s.axis || 'left') === axis);
      if (!ss.length) continue;
      const [lo, hi] = this.scale(ss.flatMap((s) => s.values), 0.1, ss.some((s) => s.zero));
      axes[axis] = { lo, hi, Y: (v) => pad.t + ph - ((v - lo) / (hi - lo || 1)) * ph, fmt: ss[0].fmt || ((v) => v.toFixed(0)) };
    }
    this.geom = { X, pad, pw, ph, t0, t1, w, h };

    // grid + y labels
    const muted = css('--muted');
    ctx.font = '11px system-ui'; ctx.fillStyle = muted; ctx.strokeStyle = 'rgba(255,255,255,.07)'; ctx.lineWidth = 1;
    for (let i = 0; i <= 4; i++) {
      const y = pad.t + (ph * i) / 4;
      ctx.beginPath(); ctx.moveTo(pad.l, y); ctx.lineTo(w - pad.r, y); ctx.stroke();
      if (axes.left) {
        const v = axes.left.hi - ((axes.left.hi - axes.left.lo) * i) / 4;
        ctx.textAlign = 'right'; ctx.fillText(axes.left.fmt(v), pad.l - 8, y + 4);
      }
      if (axes.right) {
        const v = axes.right.hi - ((axes.right.hi - axes.right.lo) * i) / 4;
        ctx.textAlign = 'left'; ctx.fillText(axes.right.fmt(v), w - pad.r + 8, y + 4);
      }
    }
    ctx.textAlign = 'center';
    if (this.axis === 'days') this.dayLabels(ctx, X, t0, t1, pw, pad, ph, h);
    // x labels: the smallest hour step that leaves ~52px per label (fits "12 PM")
    else {
    const pxPerHour = pw / Math.max(1, (t1 - t0) / 3600e3);
    const stepH = [1, 2, 3, 4, 6, 8, 12, 24].find((n) => n * pxPerHour >= 52) || 24;
    const first = Math.ceil(t0 / 3600e3) * 3600e3;
    for (let t = first; t <= t1; t += 3600e3) {
      const hr = Number(new Date(t).toLocaleString('en-US', { hour: 'numeric', hour12: false, timeZone: this.timeZone }));
      if (hr % stepH !== 0) continue;
      const x = X(t);
      ctx.beginPath(); ctx.moveTo(x, pad.t); ctx.lineTo(x, pad.t + ph); ctx.stroke();
      ctx.fillText(new Date(t).toLocaleTimeString([], { hour: 'numeric', timeZone: this.timeZone }), x, h - 8);
    }
    }

    // series
    const barW = Math.max(1, (pw / d.times.length) * (this.axis === 'days' ? 0.6 : 1) - 1);
    for (const s of d.series) {
      const { Y } = axes[s.axis || 'left'];
      if (s.type === 'bar') {
        ctx.fillStyle = alpha(s.color, 0.8);
        s.values.forEach((v, i) => {
          if (!isFinite(v) || v <= 0) return;
          const x = X(d.times[i]); const y = Y(v);
          ctx.fillRect(x - barW / 2, y, barW, Y(axes[s.axis || 'left'].lo) - y);
        });
        continue;
      }
      ctx.beginPath();
      let started = false, lastX = 0;
      s.values.forEach((v, i) => {
        if (!isFinite(v)) return;
        const x = X(d.times[i]), y = Y(v);
        if (!started) { ctx.moveTo(x, y); started = true; } else ctx.lineTo(x, y);
        lastX = x;
      });
      if (!started) continue;
      ctx.strokeStyle = s.color; ctx.lineWidth = s.width || 2.2; ctx.lineJoin = 'round';
      ctx.setLineDash(s.dash || []); ctx.stroke(); ctx.setLineDash([]);
      if (s.fill) {
        ctx.lineTo(lastX, pad.t + ph); ctx.lineTo(X(d.times.find((_, i) => isFinite(s.values[i]))), pad.t + ph); ctx.closePath();
        const g = ctx.createLinearGradient(0, pad.t, 0, pad.t + ph);
        g.addColorStop(0, alpha(s.color, 0.3)); g.addColorStop(1, alpha(s.color, 0));
        ctx.fillStyle = g; ctx.fill();
      }
    }

    // hover crosshair
    if (this.hoverX != null) {
      const t = t0 + ((this.hoverX - pad.l) / pw) * (t1 - t0);
      let idx = 0, best = Infinity;
      d.times.forEach((tt, i) => { const dd = Math.abs(tt - t); if (dd < best) { best = dd; idx = i; } });
      const x = X(d.times[idx]);
      ctx.strokeStyle = 'rgba(255,255,255,.35)'; ctx.beginPath(); ctx.moveTo(x, pad.t); ctx.lineTo(x, pad.t + ph); ctx.stroke();
      const lines = [];
      for (const s of d.series) {
        const v = s.values[idx];
        if (!isFinite(v)) continue;
        const { Y } = axes[s.axis || 'left'];
        if (s.type !== 'bar') { ctx.fillStyle = s.color; ctx.beginPath(); ctx.arc(x, Y(v), 4, 0, Math.PI * 2); ctx.fill(); }
        lines.push(`<span style="color:${s.color}">●</span> ${s.label}: <b>${(s.tipFmt || s.fmt || ((n) => n.toFixed(1)))(v)}</b>`);
      }
      this.tip.innerHTML = `<div class="muted">${this.formatTime(d.times[idx])}</div>${lines.join('<br>')}`;
      this.tip.style.left = `${Math.min(Math.max(x, 80), w - 80)}px`;
      this.tip.style.top = `${pad.t + 40}px`;
      this.tip.hidden = false;
    }
  }

  // Date labels: every n days for short spans, every n months for long ones.
  dayLabels(ctx, X, t0, t1, pw, pad, ph, h) {
    const DAY = 86400e3;
    const pxPerDay = pw / Math.max(1, (t1 - t0) / DAY);
    const dayStep = [1, 2, 7, 14].find((n) => n * pxPerDay >= 56);
    const monthStep = [1, 2, 3, 6, 12, 24, 60].find((n) => n * 30.4 * pxPerDay >= 56) || 120;
    for (let t = Math.ceil((t0 - DAY / 2) / DAY) * DAY + DAY / 2; t <= t1; t += DAY) {
      const d = new Date(t);
      let label = null;
      if (dayStep) {
        const n = Math.round((t - t0) / DAY);
        if (dayStep === 7 || dayStep === 14 ? d.getUTCDay() === 1 && (dayStep === 7 || Math.floor(n / 7) % 2 === 0) : n % dayStep === 0) label = d.toLocaleDateString([], { month: 'short', day: 'numeric', timeZone: 'UTC' });
      } else if (d.getUTCDate() === 1 && (d.getUTCFullYear() * 12 + d.getUTCMonth()) % monthStep === 0) {
        label = monthStep >= 12 ? String(d.getUTCFullYear()) : d.getUTCMonth() === 0 ? d.toLocaleDateString([], { month: 'short', year: 'numeric', timeZone: 'UTC' }) : d.toLocaleDateString([], { month: 'short', timeZone: 'UTC' });
      }
      if (!label) continue;
      const x = X(t);
      ctx.beginPath(); ctx.moveTo(x, pad.t); ctx.lineTo(x, pad.t + ph); ctx.stroke();
      ctx.fillText(label, x, h - 8);
    }
  }

  hover(e) {
    const r = this.canvas.getBoundingClientRect();
    this.hoverX = e.clientX - r.left;
    if (this.geom && (this.hoverX < this.geom.pad.l || this.hoverX > this.geom.w - this.geom.pad.r)) {
      this.hoverX = null; this.tip.hidden = true;
    }
    this.draw();
  }
}
