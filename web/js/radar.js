// Animated radar using free sources:
//  - RainViewer (global): https://www.rainviewer.com/api.html
//  - NEXRAD composite via Iowa Environmental Mesonet (US only)
// Base map: Esri gray canvas tiles (no API key), labels as a separate layer.

const ESRI = (name) => `https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/${name}/MapServer/tile/{z}/{y}/{x}`;
const BASE = {
  dark: ESRI('World_Dark_Gray_Base'),
  darkLabels: ESRI('World_Dark_Gray_Reference'),
  light: ESRI('World_Light_Gray_Base'),
  lightLabels: ESRI('World_Light_Gray_Reference'),
};
const BASE_OPTS = { maxZoom: 19, maxNativeZoom: 16 };

async function rainviewerFrames() {
  const res = await fetch('https://api.rainviewer.com/public/weather-maps.json', { cache: 'no-store' });
  if (!res.ok) throw new Error(`RainViewer ${res.status}`);
  const j = await res.json();
  const frames = [...(j.radar?.past || []), ...(j.radar?.nowcast || [])];
  return frames.map((f) => ({
    time: f.time * 1000,
    // Free tier: 256px tiles, color scheme 2, smoothing on, snow on, native zoom <= 7.
    url: `${j.host}${f.path}/256/{z}/{x}/{y}/2/1_1.png`,
    maxNativeZoom: 7,
    forecast: (j.radar?.nowcast || []).includes(f),
  }));
}

function nexradFrames() {
  // IEM keeps 5-minute composites for the last 50 minutes.
  const now = Date.now();
  const base = Math.floor(now / 300e3) * 300e3;
  const frames = [];
  for (let m = 50; m >= 5; m -= 5) {
    const mm = String(m).padStart(2, '0');
    frames.push({ time: base - m * 60e3, url: `https://mesonet.agron.iastate.edu/cache/tile.py/1.0.0/nexrad-n0q-900913-m${mm}m/{z}/{x}/{y}.png`, maxNativeZoom: 12 });
  }
  frames.push({ time: base, url: 'https://mesonet.agron.iastate.edu/cache/tile.py/1.0.0/nexrad-n0q-900913/{z}/{x}/{y}.png', maxNativeZoom: 12 });
  return frames;
}

export class Radar {
  constructor({ el, timeEl, barEl, playBtn, playIcon, expandBtn, card, creditEl, timeZone }) {
    Object.assign(this, { el, timeEl, barEl, playBtn, playIcon, expandBtn, card, creditEl, timeZone });
    this.layers = [];
    this.idx = 0;
    this.playing = true;
  }

  init({ lat, lon, zoom = 7, provider = 'rainviewer', theme = 'dark' }) {
    if (typeof L === 'undefined') { this.el.textContent = 'Map library failed to load.'; return; }
    this.provider = provider;
    const center = isFinite(lat) && isFinite(lon) ? [lat, lon] : [39.8, -98.6];
    this.map = L.map(this.el, {
      zoomControl: false, attributionControl: true, scrollWheelZoom: false, worldCopyJump: true,
      // On touch screens one finger scrolls the page; the map pans only when expanded.
      dragging: !L.Browser.mobile,
      maxZoom: 10, minZoom: 3,
    }).setView(center, isFinite(lat) ? zoom : 4);
    L.control.zoom({ position: 'topright' }).addTo(this.map);
    const light = theme === 'light';
    this.base = L.tileLayer(light ? BASE.light : BASE.dark, BASE_OPTS).addTo(this.map);
    this.map.createPane('labels').style.zIndex = 450;
    this.map.getPane('labels').style.pointerEvents = 'none';
    this.labels = L.tileLayer(light ? BASE.lightLabels : BASE.darkLabels, { ...BASE_OPTS, pane: 'labels' }).addTo(this.map);

    if (isFinite(lat)) {
      L.marker(center, { icon: L.divIcon({ className: '', html: '<div class="station-pin"></div>', iconSize: [14, 14] }), interactive: false, keyboard: false, alt: 'Station location' }).addTo(this.map);
    }
    // Named for screen readers; the radar time label says when the frame is from.
    this.el.setAttribute('role', 'region');
    this.el.setAttribute('aria-label', 'Animated weather radar map around the station');
    if (provider === 'nexrad' && this.creditEl) {
      this.creditEl.textContent = 'NOAA NEXRAD via IEM';
      this.creditEl.href = 'https://mesonet.agron.iastate.edu/';
    }

    this.playBtn.addEventListener('click', () => this.toggle());
    this.expandBtn.addEventListener('click', () => {
      const expanded = this.card.classList.toggle('expanded');
      this.expandBtn.setAttribute('aria-expanded', String(expanded));
      this.expandBtn.setAttribute('aria-label', expanded ? 'Shrink radar' : 'Expand radar');
      document.body.classList.toggle('radar-open', expanded);
      this.map.scrollWheelZoom[expanded ? 'enable' : 'disable']();
      if (L.Browser.mobile) this.map.dragging[expanded ? 'enable' : 'disable']();
      setTimeout(() => this.map.invalidateSize(), 50);
    });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && this.card.classList.contains('expanded')) this.expandBtn.click(); });
    new ResizeObserver(() => this.map.invalidateSize()).observe(this.el);

    this.refresh();
    setInterval(() => this.refresh(), 5 * 60e3);
    this.loop();
  }

  setTheme(theme) {
    if (!this.map) return;
    const light = theme === 'light';
    this.base.setUrl(light ? BASE.light : BASE.dark);
    this.labels.setUrl(light ? BASE.lightLabels : BASE.darkLabels);
  }

  async refresh() {
    let frames;
    try {
      frames = this.provider === 'nexrad' ? nexradFrames() : await rainviewerFrames();
    } catch (e) {
      console.warn('radar:', e.message);
      this.timeEl.textContent = '· unavailable';
      return;
    }
    const old = this.layers;
    this.layers = frames.map((f) => ({
      ...f,
      layer: L.tileLayer(f.url, { opacity: 0, maxNativeZoom: f.maxNativeZoom, maxZoom: 10, zIndex: 300, tileSize: 256, crossOrigin: true }).addTo(this.map),
    }));
    // Remove old layers once the new ones have had a moment to load.
    setTimeout(() => old.forEach((o) => this.map.removeLayer(o.layer)), 3000);
    const firstForecast = this.layers.findIndex((l) => l.forecast);
    this.idx = Math.max(0, (firstForecast > 0 ? firstForecast : this.layers.length) - 1);
    this.show(this.idx);
  }

  show(i) {
    if (!this.layers.length) return;
    this.layers.forEach((l, j) => l.layer.setOpacity(j === i ? 0.75 : 0));
    const f = this.layers[i];
    const t = new Date(f.time).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', timeZone: this.timeZone || undefined });
    this.timeEl.textContent = `· ${t}${f.forecast ? ' (forecast)' : ''}`;
    this.barEl.style.width = `${((i + 1) / this.layers.length) * 100}%`;
  }

  toggle() {
    this.playing = !this.playing;
    this.playIcon.setAttribute('d', this.playing ? 'M7 5h4v14H7zM13 5h4v14h-4z' : 'M8 5v14l11-7z');
    this.playBtn.setAttribute('aria-label', this.playing ? 'Pause radar' : 'Play radar');
  }

  loop() {
    // With "reduce motion" turned on, the radar starts paused on the newest frame; Play starts it.
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) this.playing = false;
    this.playIcon.setAttribute('d', this.playing ? 'M7 5h4v14H7zM13 5h4v14h-4z' : 'M8 5v14l11-7z');
    this.playBtn.setAttribute('aria-label', this.playing ? 'Pause radar' : 'Play radar');
    const tick = () => {
      if (this.playing && this.layers.length) {
        this.idx = (this.idx + 1) % this.layers.length;
        this.show(this.idx);
      }
      const last = this.idx === this.layers.length - 1;
      setTimeout(tick, last ? 2000 : 550);
    };
    setTimeout(tick, 1500);
  }
}
