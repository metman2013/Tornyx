import test from 'node:test';
import assert from 'node:assert/strict';
import { assetName, checksumFrom, quickUrlFrom } from '../desktop/tunnel.mjs';

test('cloudflared download for each computer', () => {
  assert.equal(assetName('win32', 'x64'), 'cloudflared-windows-amd64.exe');
  assert.equal(assetName('win32', 'ia32'), 'cloudflared-windows-386.exe');
  assert.equal(assetName('darwin', 'arm64'), 'cloudflared-darwin-arm64.tgz');
  assert.equal(assetName('linux', 'x64'), 'cloudflared-linux-amd64');
});

test('checksum from release notes', () => {
  const h = 'ab'.repeat(32);
  const body = `### SHA256 Checksums:\n\`\`\`\ncloudflared-linux-amd64: ${'cd'.repeat(32)}\ncloudflared-windows-amd64.exe: ${h}\n\`\`\``;
  assert.equal(checksumFrom(body, 'cloudflared-windows-amd64.exe'), h);
  assert.equal(checksumFrom(body, 'cloudflared-windows-386.exe'), null);
  assert.equal(checksumFrom('', 'x'), null);
});

test('quick tunnel link from the log', () => {
  assert.equal(quickUrlFrom('INF |  https://brave-otter-sky-lake.trycloudflare.com                    |'), 'https://brave-otter-sky-lake.trycloudflare.com');
  assert.equal(quickUrlFrom('ERR failed to request quick Tunnel: Post "https://api.trycloudflare.com/tunnel"'), null);
  assert.equal(quickUrlFrom('INF Registered tunnel connection connIndex=0'), null);
});
