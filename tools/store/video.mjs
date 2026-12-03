// The store's preview video (1280 × 720, Playwright's recording): the title, a journey on the
// seed demo-1 played by the game's own bot at a watchable pace (the street, the underpass, the
// hall, an announcement, the escalators, a platform change, the train coming in, the doors), and
// the end. About 25 seconds.
//   docker run --rm --network host -v $PWD:/w -w /w mcr.microsoft.com/playwright:v1.49.1-noble \
//     sh -c 'npm i --no-save playwright@1.49.1 >/dev/null && node tools/store/video.mjs store/preview.webm'
const { chromium } = await import(process.env.PLAYWRIGHT || 'playwright');
const { mkdirSync, copyFileSync, readdirSync, rmSync } = await import('node:fs');
const BASE = process.env.BASE || 'http://127.0.0.1:8770/';
const OUT = process.argv[2] || 'store/preview.webm';
const WORK = process.env.WORK || '/tmp/binario-video';
rmSync(WORK, { recursive: true, force: true });
mkdirSync(WORK, { recursive: true });
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 1280, height: 720 }, recordVideo: { dir: WORK, size: { width: 1280, height: 720 } } });
const page = await ctx.newPage();
await page.goto(`${BASE}?voice=off`);
await page.waitForFunction(() => window.__binario && window.__binario.engine, null, { timeout: 20000 });
await page.evaluate(() => document.fonts.ready);
await page.waitForTimeout(2600);                              // the title, its board scrolling
await page.click('#btn-play'); await page.waitForTimeout(900);  // the characters
await page.evaluate(() => window.__binario.start('demo-1', 'pendolare'));
let pauseAnn = 0;
for (let i = 0; i < 400; i++) {
  const s = await page.evaluate(() => { const B = window.__binario; B.botSteps(1); const st = B.state; return { end: !!st.end, phase: st.board.services[0].phase, ann: st.out.some((o) => o.t === 'announce') }; });
  if (s.end) break;
  if (s.ann && pauseAnn < 3) { pauseAnn++; await page.waitForTimeout(1300); }
  if (s.phase === 'arriving') { await page.waitForTimeout(220); continue; }
  await page.waitForTimeout(s.phase === 'open' ? 180 : 55);
}
await page.waitForTimeout(3200);                              // the end screen
await ctx.close();
await b.close();
const f = readdirSync(WORK).find((x) => x.endsWith('.webm'));
copyFileSync(`${WORK}/${f}`, OUT);
console.log(OUT);
