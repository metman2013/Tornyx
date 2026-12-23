// Camera card: a YouTube live stream (or any YouTube video).
// Accepts a channel link (https://www.youtube.com/channel/UC…: always shows
// the channel's current live stream), a video or live link (watch?v=…,
// youtu.be/…, youtube.com/live/…), or a bare video or channel ID.
//
// Privacy: nothing loads from YouTube until a visitor presses play (no
// Google requests or cookies just for opening the page), and then it plays
// from youtube-nocookie.com, YouTube's privacy-enhanced mode. Kiosk mode
// (?kiosk, your own wall screen) starts the stream straight away.

const VIDEO = /^[\w-]{11}$/;
const CHANNEL = /^UC[\w-]{22}$/;

/** The embed URL for a YouTube link, or null if it isn't one we can embed. */
export function youtubeEmbed(input, { autoplay = false } = {}) {
  const s = String(input || '').trim();
  if (!s) return null;
  let video = null, channel = null;
  if (VIDEO.test(s)) video = s;
  else if (CHANNEL.test(s)) channel = s;
  else {
    let u;
    try { u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`); } catch { return null; }
    const host = u.hostname.replace(/^(www|m)\./, '');
    const parts = u.pathname.split('/').filter(Boolean);
    if (host === 'youtu.be') video = parts[0];
    else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
      if (u.searchParams.get('v')) video = u.searchParams.get('v');
      else if (['live', 'embed', 'shorts', 'v'].includes(parts[0]) && parts[1] && parts[1] !== 'live_stream') video = parts[1];
      else if (parts[0] === 'channel') channel = parts[1];
      else if (parts[0] === 'embed' && parts[1] === 'live_stream') channel = u.searchParams.get('channel');
    }
  }
  const q = new URLSearchParams({ rel: '0', playsinline: '1', modestbranding: '1' });
  if (autoplay) { q.set('autoplay', '1'); q.set('mute', '1'); }
  if (video && VIDEO.test(video)) return `https://www.youtube-nocookie.com/embed/${video}?${q}`;
  if (channel && CHANNEL.test(channel)) { q.set('channel', channel); return `https://www.youtube-nocookie.com/embed/live_stream?${q}`; }
  return null;
}

/** Shows the camera card if the server's config has a camera set up. */
export function setupCamera(cam, { card, frame, titleEl, autoplay }) {
  if (!cam?.url) return false;
  const src = youtubeEmbed(cam.url, { autoplay: true });
  if (!src) {
    console.warn('Camera: not a YouTube video or channel link (a @handle link can’t be embedded; use the channel’s /channel/UC… link):', cam.url);
    return false;
  }
  const play = () => {
    const f = document.createElement('iframe');
    f.src = src;
    f.title = cam.title || 'Live camera';
    f.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
    f.allowFullscreen = true;
    f.referrerPolicy = 'strict-origin-when-cross-origin'; // YouTube refuses embeds without a referrer
    frame.replaceChildren(f);
  };
  if (autoplay) {
    play();
  } else {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'camera-play';
    b.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg><span>Play live camera</span><small>Plays from YouTube</small>';
    b.addEventListener('click', play);
    frame.replaceChildren(b);
  }
  if (cam.title) titleEl.textContent = cam.title;
  card.hidden = false;
  return true;
}
