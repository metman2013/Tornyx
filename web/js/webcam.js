// Webcam card: a still picture (webcam.jpg) reloaded every minute or so. Can
// be shown together with the YouTube camera card. The picture comes either
// straight from the internet (cam.url) or through the server (cam.src,
// api/webcam.jpg: a camera on the home network or a file on the server).

/** The address with a cache-busting parameter, keeping any query it has (e.g. "?current"). */
export function bust(url, t = Date.now()) {
  const [base, hash = ''] = String(url).split('#');
  return `${base}${base.includes('?') ? '&' : '?'}_=${t}${hash ? `#${hash}` : ''}`;
}

const clock = (t) => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

/**
 * Shows the webcam card if the config has a webcam set up.
 * resolve(src) turns the server's "webcam.jpg" into a full address.
 * Returns a controller ({ refresh(), stop() }) or null.
 */
export function setupWebcam(cam, { card, frame, titleEl, noteEl, resolve, visible = () => true }) {
  const base = cam?.url || (cam?.src && resolve ? resolve(cam.src) : null);
  if (!base) return null;
  const every = Math.max(10, Number(cam.refresh) || 60) * 1000;
  if (cam.title) titleEl.textContent = cam.title;

  const link = document.createElement('a');
  link.target = '_blank';
  link.rel = 'noopener';
  link.title = 'Open the full-size picture';
  const img = document.createElement('img');
  img.alt = cam.title || 'Webcam';
  img.decoding = 'async';
  link.append(img);
  const msg = document.createElement('p');
  msg.className = 'webcam-msg muted';
  msg.textContent = 'Loading the webcam picture…';
  frame.replaceChildren(msg);
  card.hidden = false;

  let shown = 0, failures = 0, timer = null, loading = false;
  function load() {
    if (loading) return;
    loading = true;
    const url = bust(base);
    const next = new Image();
    next.onload = () => {
      loading = false;
      failures = 0;
      shown = Date.now();
      img.src = url;
      link.href = url;
      if (next.naturalWidth && next.naturalHeight) frame.style.aspectRatio = `${next.naturalWidth} / ${next.naturalHeight}`;
      if (!link.isConnected) frame.replaceChildren(link);
      noteEl.textContent = `· updated ${clock(shown)}`;
      noteEl.classList.remove('stale');
    };
    next.onerror = () => {
      loading = false;
      failures++;
      if (!shown) msg.textContent = 'The webcam picture isn’t available right now.';
      else if (failures >= 2) { noteEl.textContent = `· not updating since ${clock(shown)}`; noteEl.classList.add('stale'); }
    };
    next.src = url;
  }
  const tick = () => { if (document.visibilityState === 'visible' && visible()) load(); };
  load();
  timer = setInterval(tick, every);
  // Back on the page after a while: show the latest picture straight away.
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && Date.now() - shown > every) tick(); });
  return { refresh: tick, stop: () => clearInterval(timer) };
}
