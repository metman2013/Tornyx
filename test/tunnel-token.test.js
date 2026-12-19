import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tokenFrom } from '../desktop/tunnel.mjs';

const T = 'eyJhIjoiYWJjZGVmMDEyMzQ1Njc4OSIsInQiOiIxMjM0NTY3OC05MGFiIiwicyI6Ik1USXpORFUyIn0=';

test('the tunnel token from whatever was pasted', () => {
  assert.equal(tokenFrom(T), T);
  assert.equal(tokenFrom(`  ${T}\n`), T);
  assert.equal(tokenFrom(`cloudflared.exe service install ${T}`), T); // Windows
  assert.equal(tokenFrom(`sudo cloudflared service install ${T}`), T); // Debian / Red Hat / macOS
  assert.equal(tokenFrom(`docker run cloudflare/cloudflared:latest tunnel --no-autoupdate run --token ${T}`), T); // Docker
  assert.equal(tokenFrom(`cloudflared.exe service install "${T}"`), T);
  assert.equal(tokenFrom(''), '');
  assert.equal(tokenFrom('not a token'), 'not a token'); // left for Settings to point out
});
