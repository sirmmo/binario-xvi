// Plays many runs with the game's bot and prints a summary per class, to balance the numbers:
//   node tools/simulate.mjs <game folder> [--runs 200] [--class a,b] [--seed s] [--perks a,b]
//                           [--set name=value ...] [--json]
import { loadGameDir } from '../src/node.js';
import { createEngine } from '../src/index.js';

const args = process.argv.slice(2);
const dir = args[0];
if (!dir || dir.startsWith('--')) { console.error('usage: node tools/simulate.mjs <game folder> [--runs n] [--class a,b] [--set k=v] [--json]'); process.exit(2); }
const opt = { runs: 100, seed: 'sim', classes: null, perks: [], json: false };
const params = {};
for (let i = 1; i < args.length; i++) {
  const a = args[i];
  if (a === '--runs') opt.runs = Number(args[++i]);
  else if (a === '--class') opt.classes = args[++i].split(',');
  else if (a === '--seed') opt.seed = args[++i];
  else if (a === '--perks') opt.perks = args[++i].split(',');
  else if (a === '--json') opt.json = true;
  else if (a === '--set') { const [k, v] = args[++i].split('='); params[k] = Number.isFinite(Number(v)) ? Number(v) : v; }
}
const engine = createEngine(await loadGameDir(dir, { params }));
const t0 = Date.now();
const res = engine.simulate({ runs: opt.runs, classes: opt.classes || undefined, seed: opt.seed, perks: opt.perks });
if (opt.json) { console.log(JSON.stringify(res, null, 1)); process.exit(0); }
const pct = (x) => `${(x * 100).toFixed(1)}%`;
const top = (o, n = 6) => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => `${k} ${v}`).join(', ') || '-';
for (const [cls, r] of Object.entries(res)) {
  console.log(`\n${cls}: ${r.runs} runs, won ${pct(r.winRate)}`);
  console.log(`  endings: ${Object.entries(r.endings).map(([k, v]) => `${k} ${v}`).join(', ')}`);
  console.log(`  length: ${r.minutes.mean.toFixed(1)} min on average (median ${r.minutes.median.toFixed(1)}), ${r.turns.mean.toFixed(0)} actions`);
  console.log(`  delay: ${r.delay.mean.toFixed(1)} min on average (at most ${r.delay.max}), ${r.slips.toFixed(2)} slips, ${r.changes.toFixed(2)} platform changes, reversed ${pct(r.reversed)}`);
  console.log(`  strikes: ${pct(r.strikes.share)} of runs${r.strikes.survived === null ? '' : `, ${pct(r.strikes.survived)} of them survived`}`);
  console.log(`  items used per run: ${top(r.usesPerRun)}`);
  console.log(`  bought per run: ${top(r.buysPerRun)}`);
  console.log(`  moves per run: ${top(r.actsPerRun)}`);
  console.log(`  made way per run: ${top(r.yieldsPerRun)}`);
  console.log(`  loyalty points per run: ${r.points.toFixed(1)}`);
}
console.log(`\n${((Date.now() - t0) / 1000).toFixed(1)} s`);
