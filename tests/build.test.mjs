// The builds: every file the service worker keeps exists; the assembled build (the same for the
// site, Wavedash and itch.io) holds what the page names, fewer than 900 files, under 500 MB; the
// pack itself is never in the repository, only the atlas.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, mkdtempSync, readdirSync, statSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const ROOT = new URL('../', import.meta.url).pathname;

test('every file the service worker keeps is in the repository', () => {
  const sw = readFileSync(join(ROOT, 'sw.js'), 'utf8');
  const lists = {};
  for (const name of ['ENGINE', 'GAME', 'ACHIEVEMENTS']) {
    const m = new RegExp(`const ${name} = \\[([\\s\\S]*?)\\]\\.map\\(\\((\\w)\\) => \`([^\`]*)\`\\)`).exec(sw);
    const items = [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]);
    lists[name] = items.map((it) => m[3].replace(/\$\{\w\}/, it));
  }
  const core = [...sw.match(/const CORE = \[([\s\S]*?)\];/)[1].matchAll(/'([^']+)'/g)].map((x) => x[1]);
  for (const f of [...core, ...lists.ENGINE, ...lists.GAME, ...lists.ACHIEVEMENTS]) {
    if (f === './') continue;
    assert.ok(existsSync(join(ROOT, f)), `sw.js keeps ${f}, which is missing`);
  }
  assert.match(sw, /const BUILD = '__BUILD__'/);
  assert.match(sw, /key\.startsWith\(PREFIX\) && key !== CACHE/);
});

test('the assembled build is small and whole', () => {
  const out = mkdtempSync(join(tmpdir(), 'binario-build-'));
  try {
    execFileSync('sh', [join(ROOT, 'tools/assemble.sh'), out]);
    const files = [];
    const walk = (d) => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) walk(p); else files.push(p); } };
    walk(out);
    assert.ok(files.length < 900, `${files.length} files`);
    const bytes = files.reduce((s, f) => s + statSync(f).size, 0);
    assert.ok(bytes < 500 * 1024 * 1024, `${bytes} bytes`);
    assert.ok(!existsSync(join(out, 'sw.js')), 'no service worker in the platforms\' builds');
    const html = readFileSync(join(out, 'index.html'), 'utf8');
    for (const [, ref] of html.matchAll(/(?:src|href)="([^"#:]+)"/g)) assert.ok(existsSync(join(out, ref)), `index.html names ${ref}`);
    for (const f of ['art/atlas.png', 'game/game.toml', 'vendor/openrogue/src/browser.js', 'vendor/openachievements/openachievements.wasm', 'achievements.json']) assert.ok(existsSync(join(out, f)), f);
  } finally { rmSync(out, { recursive: true, force: true }); }
});

test('nothing of the bought pack but the atlas is in the repository', () => {
  const bad = [];
  const walk = (d) => {
    for (const f of readdirSync(d)) {
      if (['.git', 'node_modules', '_site', '_wavedash'].includes(f)) continue;
      const p = join(d, f);
      if (statSync(p).isDirectory()) walk(p);
      else if (/omega|tileA\d|tileB_|character\d+\.png|icons_1_16/i.test(f)) bad.push(p);
    }
  };
  walk(ROOT);
  assert.deepEqual(bad, []);
  const atlas = statSync(join(ROOT, 'art/atlas.png')).size;
  assert.ok(atlas < 200 * 1024, `the atlas is ${atlas} bytes: only the used parts`);
});
