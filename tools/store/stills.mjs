// The store's screenshots, from the game (served at BASE), 1280 × 720 at 1.5× (1920 × 1080): the
// title; the high-speed hall with an announcement and the board; the platform with the train in and
// your coach's stop; an encounter and its moves; three phone screens (390 × 844 at 2×, touch).
//   docker run --rm --network host -v $PWD:/w -w /w mcr.microsoft.com/playwright:v1.49.1-noble \
//     sh -c 'npm i --no-save playwright@1.49.1 >/dev/null && node tools/store/stills.mjs store'
const { chromium } = await import(process.env.PLAYWRIGHT || 'playwright');
const BASE = process.env.BASE || 'http://127.0.0.1:8770/';
const OUT = process.argv[2] || 'store';
const WORK = process.env.WORK || '/tmp/binario-store';
const { mkdirSync } = await import('node:fs');
mkdirSync(WORK, { recursive: true });
const b = await chromium.launch();

async function open(opts) {
  const ctx = await b.newContext(opts);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.error('page:', e.message));
  await page.goto(`${BASE}?voice=off`);
  await page.waitForFunction(() => window.__binario && window.__binario.engine, null, { timeout: 20000 });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(500);
  return { ctx, page };
}
const steps = (page, n, until) => page.evaluate(([n, until]) => { window.__binario.botSteps(n, until ? new Function('st', until) : null); }, [n, until]);
const desk = { viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1.5 };

// 1. The title.
let { ctx, page } = await open(desk);
await page.waitForTimeout(800);
await page.screenshot({ path: `${OUT}/screenshot-1-title.png` });
// 2. The hall with an announcement and the board.
await page.evaluate(() => window.__binario.start('demo-0', 'pendolare'));
await steps(page, 400, "return st.levels[st.p.lvl].id === 'galleria' && !document.querySelector('#subtitle').hidden");
await page.waitForTimeout(400);
await page.screenshot({ path: `${OUT}/screenshot-2-hall.png` });
// 3. The platform: the train in, your coach's stop glowing.
await steps(page, 600, "return st.board.services[st.board.mine].phase === 'arriving'");
await page.waitForTimeout(2900);
await page.screenshot({ path: `${OUT}/screenshot-3-platform.png` });
await ctx.close();

// 4. An encounter: a fundraiser next to you, and the moves.
({ ctx, page } = await open(desk));
await page.evaluate(() => window.__binario.start('demo-0', 'nonna'));
await steps(page, 60, "return st.levels[st.p.lvl].id === 'galleria'");
await steps(page, 3);
const at = await page.evaluate(() => {
  const B = window.__binario; const st = B.state;
  st.actors = st.actors.filter((a) => Math.max(Math.abs(a.x - st.p.x), Math.abs(a.y - st.p.y)) > 2 || a.lvl !== st.p.lvl);
  const free = [[1, 0], [-1, 0], [1, 1], [0, 1]].map(([dx, dy]) => [st.p.x + dx, st.p.y + dy]).filter(([x, y]) => B.engine.walkable(st, x, y));
  const [x, y] = free[0];
  st.actors.push({ uid: 99999, def: 'dialogatore', lvl: st.p.lvl, x, y, hx: x, hy: y, resolve: 6, next: st.time + 60, dir: 3, mode: 'idle', done: 1, until: 0, leader: 0, born: st.time });
  if (free[1]) { const L = st.levels[st.p.lvl]; L.items[free[1][1] * L.w + free[1][0]] = ['ristretto']; }
  B.play({ t: 'act', a: 'chiedi', at: [x, y] });
  return [x, y];
});
await page.waitForTimeout(300);
const pt = await page.evaluate(([x, y]) => window.__binario.cellCenter(x, y), at);
await page.mouse.click(pt.x, pt.y);
await page.waitForTimeout(400);
await page.screenshot({ path: `${OUT}/screenshot-4-encounter.png` });
await ctx.close();

// 5. Three phone screens.
const phone = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
({ ctx, page } = await open(phone));
await page.screenshot({ path: `${WORK}/phone-1.png` });
await page.evaluate(() => window.__binario.start('demo-1', 'pendolare'));
await steps(page, 300, "return !document.querySelector('#subtitle').hidden && st.board.services[0].changes > 0");
await page.waitForTimeout(300);
await page.screenshot({ path: `${WORK}/phone-2.png` });
await steps(page, 600, "return st.board.services[st.board.mine].phase === 'open'");
await page.waitForTimeout(600);
await page.screenshot({ path: `${WORK}/phone-3.png` });
await ctx.close();
const tri = await b.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1.5 });
const { readFileSync } = await import('node:fs');
const img = (n) => `data:image/png;base64,${readFileSync(`${WORK}/phone-${n}.png`).toString('base64')}`;
await tri.setContent(`<html><body style="margin:0;height:720px;display:flex;gap:36px;align-items:center;justify-content:center;background:radial-gradient(ellipse at 50% 20%,#1c2550,#0b0d1a 70%)">
  ${[1, 2, 3].map((n) => `<img src="${img(n)}" style="height:660px;border-radius:22px;border:6px solid #1a1c2c;box-shadow:0 20px 50px rgba(0,0,0,.6)">`).join('')}</body></html>`);
await tri.waitForTimeout(300);
await tri.screenshot({ path: `${OUT}/screenshot-5-phone.png` });
await b.close();
console.log('stills done');
