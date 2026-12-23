// Which web pages may read this server's API from another site (CORS_ORIGIN):
// "*" for any, one address, or several separated by commas, e.g.
// "https://weather.example.com,https://old-weather.example.com" while moving a site
// to a new address. With several, the answer names the asking page's address
// when it's on the list (and says it varies by Origin for caches).

/** Returns origin => the CORS headers for a request from that page. */
export function corsPolicy(value = '*') {
  const list = String(value ?? '').split(',').map((s) => s.trim().replace(/\/+$/, '')).filter(Boolean);
  if (!list.length || list.includes('*')) return () => ({ 'access-control-allow-origin': '*' });
  if (list.length === 1) return () => ({ 'access-control-allow-origin': list[0] });
  const allowed = new Map(list.map((o) => [o.toLowerCase(), o]));
  return (origin) => ({
    'access-control-allow-origin': allowed.get(String(origin || '').replace(/\/+$/, '').toLowerCase()) || list[0],
    vary: 'Origin',
  });
}
