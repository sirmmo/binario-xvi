// Renders Binario XVI's store art with Playwright (Chromium) from tools/store/art/scene.html: the
// platforms at night from the game's own atlas, with the title as the only words.
//   python3 -m http.server <port> --bind 127.0.0.1 &      # from the repository's root
//   docker run --rm --network host -v $PWD:/w -w /w mcr.microsoft.com/playwright:v1.49.1-noble \
//     sh -c 'npm i --no-save playwright@1.49.1 >/dev/null && node tools/store/render-art.mjs http://127.0.0.1:<port>/ store'
const { chromium } = await import(process.env.PLAYWRIGHT || 'playwright');
const base = process.argv[2] || 'http://127.0.0.1:8770/';
const out = process.argv[3] || 'store';
const b = await chromium.launch();
for (const [file, w, h, scale, q] of [
  ['cover.png', 1920, 1080, 1, 'tile=6&logo=0.1&size=0.17'],
  ['itch-cover.png', 630, 500, 1, 'tile=3&logo=0.08&size=0.15'],
  ['itch-banner.png', 960, 300, 2, 'tile=2&logo=0.16&size=0.3'],
  ['itch-banner-960.png', 960, 300, 1, 'tile=2&logo=0.16&size=0.3'],
]) {
  const page = await b.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: scale });
  page.on('pageerror', (e) => console.error(file, e.message));
  await page.goto(new URL(`tools/store/art/scene.html?w=${w * scale}&h=${h * scale}&${q.replace(/tile=(\d+)/, (m, t) => `tile=${t * scale}`)}`, base).href);
  await page.waitForFunction(() => window.ready === true, null, { timeout: 20000 });
  await page.evaluate((s) => { document.body.style.zoom = String(1 / s); }, scale);
  await page.waitForTimeout(200);
  await page.screenshot({ path: `${out}/${file}`, clip: { x: 0, y: 0, width: w, height: h } });
  console.log(`${out}/${file}`);
  await page.close();
}
await b.close();
