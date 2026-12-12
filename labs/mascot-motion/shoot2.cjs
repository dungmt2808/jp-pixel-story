const { chromium } = require('playwright');
const { serve } = require('./serve.cjs');
(async () => {
const out = process.argv[2];
const jobs = JSON.parse(process.argv[3]);
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 960, height: 600 } });
p.on('pageerror', e => console.log('PAGEERR', e.message));
p.on('console', m => { if (m.type() === 'error') console.log('CONSOLE', m.text()); });
const srv = await serve();
await p.goto(`http://127.0.0.1:${srv.address().port}/sheet2.html`);
for (const [name, t, which] of jobs) {
  if (typeof which === 'object') await p.evaluate((a) => window.world(...a), which); else await p.evaluate(([t, w]) => window.sheet(t, w), [t, which]);
  await p.locator('#c').screenshot({ path: `${out}/${name}.png` });
}
await b.close();
srv.close();
})();
