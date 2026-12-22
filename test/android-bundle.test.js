// The Android app bundles some server modules and runs them in a web page
// (android/app/build.gradle, vortexAssets). A top-level import of a Node
// built-in (node:fs, node:net…) can't load there and breaks the whole app's
// direct station connection, so those must be loaded inside the function that
// needs them (see providers/vantage.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const bundled = [
  ...['config', 'convert', 'demo', 'http', 'normalize', 'tv'].map((n) => `server/lib/${n}.js`),
  ...fs.readdirSync(path.join(root, 'server/providers')).filter((f) => f.endsWith('.js')).map((f) => `server/providers/${f}`),
];

test('server modules bundled in the Android app have no top-level Node built-in imports', () => {
  for (const f of bundled) {
    const src = fs.readFileSync(path.join(root, f), 'utf8');
    const bad = src.match(/^import\s[^;]*?from\s+['"](node:[^'"]+|fs|net|tty|path|os|child_process)['"]/m);
    assert.equal(bad, null, `${f} imports ${bad?.[1]} at the top; load it with await import() where it's used`);
  }
});

test('the Android build copies the build.gradle list of server modules', () => {
  const gradle = fs.readFileSync(path.join(root, 'android/app/build.gradle'), 'utf8');
  for (const f of bundled.filter((x) => x.startsWith('server/lib/'))) assert.ok(gradle.includes(`'lib/${path.basename(f)}'`), `${f} missing from build.gradle`);
  // Their ../../web/js/… imports must be copied too.
  for (const f of bundled) {
    for (const m of fs.readFileSync(path.join(root, f), 'utf8').matchAll(/from\s+'\.\.\/\.\.\/web\/js\/([^']+)'/g)) {
      assert.ok(gradle.includes(`'${m[1]}'`), `${f} imports web/js/${m[1]}, which build.gradle doesn't copy into web/js`);
    }
  }
});
