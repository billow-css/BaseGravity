'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { execFileSync } = require('node:child_process');

const root = path.resolve(__dirname, '../..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const manifest = require('../../runtime/manifest.json');

test('offline entry uses only public scripts and styles supported by the portable builder', () => {
  const dependencies = new Set();
  for (const [tag] of html.matchAll(/<(?:script|link)\b[^>]*>/gi)) {
    if (tag === '<script>') continue; // Inline boot flag.
    const match = tag.match(/^<script src="([^"]+\.js)">$|^<link rel="stylesheet" href="([^"]+\.css)">$/);
    assert.ok(match, tag);
    const file = match[1] || match[2];
    assert.match(file, /^(?:src|engine|runtime)\/(?:[\w-]+\/)*[\w.-]+$/);
    assert.ok(!dependencies.has(file), 'Duplicate reference: ' + file);
    dependencies.add(file);
    const stat = fs.statSync(path.join(root, file));
    assert.ok(stat.isFile() && stat.size > 0, file);
  }
  assert.ok([...dependencies].some(file => file.endsWith('.css')));
  assert.ok(dependencies.has('runtime/nerve/nerve-data.js'));
});

test('runtime manifest maps every checked asset to the matching public bytes', () => {
  const { files, sha256 } = manifest;
  assert.deepEqual(Object.keys(files).sort(), Object.keys(sha256).sort());
  for (const name of ['physics.wasm', 'solver.wasm', 'world-data.js', 'motion-data.js']) {
    assert.ok(Object.hasOwn(files, name), name);
  }
  for (const [name, file] of Object.entries(files)) {
    assert.match(file, /^(?:engine|runtime)\/(?:[\w-]+\/)*[\w.-]+\.(?:js|wasm)$/);
    assert.equal(path.posix.basename(file), name);
    if (name.endsWith('.js')) assert.ok(html.includes('<script src="' + file + '">'), file);
    const bytes = fs.readFileSync(path.join(root, file));
    assert.equal(createHash('sha256').update(bytes).digest('hex'), sha256[name], file);
  }
});

test('Soma and Nerve native sources assemble without private inputs or prior builds', () => {
  // Restrict actual file reads, including paths constructed at runtime. No compiler needed.
  const inputs = ['package.json', 'engine', 'runtime', 'tools/build', 'packages/physics-sdk'];
  execFileSync(process.execPath, [
    '--permission', ...inputs.map(file => '--allow-fs-read=' + path.join(root, file)),
    '-e', `
      const soma = require('./engine/soma/build.cjs');
      const nerve = require('./engine/nerve/native/extract.cjs');
      for (const source of [soma.source, nerve.host, nerve.engine, nerve.motion]) {
        require('node:assert/strict').ok(source().trim(), source.name);
      }
    `,
  ], { cwd: root });
});

test('Nerve bundler and browser modules do not import private workspace paths', () => {
  // Generated dist imports are resolved only when bundling, not by this source check.
  const files = ['tools/build/build-nerve.cjs'];
  for (const dir of ['engine/nerve', 'engine/animation/tracking']) {
    for (const file of fs.readdirSync(path.join(root, dir), { recursive: true })) {
      if (/\.[cm]?js$/.test(file)) files.push(path.join(dir, file));
    }
  }
  for (const file of files) {
    const source = fs.readFileSync(path.join(root, file), 'utf8');
    assert.doesNotMatch(source, /['"`](?:\.\.?\/)*local(?:\/|['"`])/, file);
  }
});
