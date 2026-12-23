import test from 'node:test';
import assert from 'node:assert/strict';
import { corsPolicy } from '../server/lib/cors.js';

const site = 'https://weather.example.com', old = 'https://old-weather.example.com';

test('CORS: any site, one site, several sites', () => {
  assert.deepEqual(corsPolicy('*')('https://x.example'), { 'access-control-allow-origin': '*' });
  assert.deepEqual(corsPolicy('')(site), { 'access-control-allow-origin': '*' });
  assert.deepEqual(corsPolicy(`${site}/`)(old), { 'access-control-allow-origin': site });
  const both = corsPolicy(` ${site}, ${old}/ `);
  assert.deepEqual(both(old), { 'access-control-allow-origin': old, vary: 'Origin' });
  assert.deepEqual(both('HTTPS://WEATHER.EXAMPLE.COM'), { 'access-control-allow-origin': site, vary: 'Origin' });
  // A page that isn't listed gets an address that isn't its own, so the browser blocks it.
  assert.deepEqual(both('https://evil.example'), { 'access-control-allow-origin': site, vary: 'Origin' });
  assert.deepEqual(both(undefined), { 'access-control-allow-origin': site, vary: 'Origin' });
  assert.deepEqual(corsPolicy(`*,${site}`)(old), { 'access-control-allow-origin': '*' });
});
