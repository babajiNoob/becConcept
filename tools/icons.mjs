// Render PNG app icons from site/assets/icons/icon.svg (run once after build).
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH || 'playwright');
import { readFileSync } from 'node:fs';
const svg = readFileSync(new URL('../site/assets/icons/icon.svg', import.meta.url), 'utf8');
const b = await chromium.launch();
for (const s of [180, 192, 512]) {
  const p = await b.newPage({ viewport: { width: s, height: s } });
  await p.setContent(`<style>html,body{margin:0}svg{width:${s}px;height:${s}px;display:block}</style>${svg.replace('rx="112"', 'rx="0"')}`);
  await p.screenshot({ path: new URL(`../site/assets/icons/icon-${s}.png`, import.meta.url).pathname });
}
await b.close();
