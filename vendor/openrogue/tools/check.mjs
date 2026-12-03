// Loads a game folder and says what it declares, or what is wrong with it (each error names its
// file and line), then generates a run to check the levels join up:
//   node tools/check.mjs <game folder> [--seed s] [--set name=value ...]
import { loadGameDir } from '../src/node.js';
import { createEngine } from '../src/index.js';

const args = process.argv.slice(2);
const dir = args.find((a, i) => !a.startsWith('--') && !(args[i - 1] || '').startsWith('--'));
if (!dir) { console.error('usage: node tools/check.mjs <game folder> [--seed s] [--set name=value]'); process.exit(2); }
const params = {};
let seed = 'check';
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--set') { const [k, v] = args[++i].split('='); params[k] = Number.isFinite(Number(v)) ? Number(v) : v; }
  if (args[i] === '--seed') seed = args[++i];
}
try {
  const G = await loadGameDir(dir, { params });
  const n = (k) => `${G[k].length} ${k}`;
  console.log(`${G.name} ${G.version}: ${['stats', 'tiles', 'items', 'fixtures', 'actions', 'actors', 'statuses', 'classes', 'perks', 'levels', 'modules', 'endings'].map(n).join(', ')}, ${G.events.length} events, ${G.gb.unitRules.length + G.gb.mapRules.length} GlassBox rules, ${G.bot.length} bot rules; texts in ${G.languages.join(', ')}`);
  for (const w of G.warnings) console.log(`warning: ${w}`);
  const engine = createEngine(G);
  const st = engine.newRun({ seed });
  for (const L of st.levels) console.log(`  ${L.id}: ${L.w}×${L.h}, ${L.mods.length} modules, ${Object.keys(L.links).length} links, ${Object.keys(L.fix).length} fixtures`);
  console.log(`  ${st.actors.length} actors, fingerprint ${engine.fingerprint(st)}`);
} catch (e) {
  console.error(e.message);
  process.exit(1);
}
