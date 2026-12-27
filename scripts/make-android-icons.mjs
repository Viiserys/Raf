// Android başlatıcı simgeleri ve açılış ekranlarını public/icon.svg'den üretir (Capacitor varsayılanlarının yerine).
import { chromium } from '@playwright/test';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const res = join(root, 'android/app/src/main/res');
const svg = readFileSync(join(root, 'public/icon.svg'), 'utf8');
// Arka plansız (yalnızca kitaplar ve raf) sürüm: uyarlanabilir simgenin ön planı için
const fgSvg = svg.replace(/<rect width="512" height="512"[^>]*\/>/, '');
const BG = '#7a4a1f';
const DENS = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
const pngSize = (file) => {
  const b = readFileSync(file);
  return [b.readUInt32BE(16), b.readUInt32BE(20)];
};

const browser = await chromium.launch();
const page = await browser.newPage();
async function render(file, w, h, html) {
  await page.setViewportSize({ width: w, height: h });
  await page.setContent(`<html><body style="margin:0;width:${w}px;height:${h}px;overflow:hidden">${html}</body></html>`);
  await page.screenshot({ path: file, omitBackground: true });
}
const svgAt = (s, size) => s.replace('<svg ', `<svg width="${size}" height="${size}" `);

for (const [d, k] of Object.entries(DENS)) {
  const dir = join(res, `mipmap-${d}`);
  const s = Math.round(48 * k);
  await render(join(dir, 'ic_launcher.png'), s, s, svgAt(svg, s));
  await render(join(dir, 'ic_launcher_round.png'), s, s, `<div style="width:${s}px;height:${s}px;border-radius:50%;overflow:hidden">${svgAt(svg, s)}</div>`);
  const f = Math.round(108 * k);
  const inner = Math.round(f * 0.62);
  await render(
    join(dir, 'ic_launcher_foreground.png'),
    f,
    f,
    `<div style="width:${f}px;height:${f}px;display:flex;align-items:center;justify-content:center">${svgAt(fgSvg, inner)}</div>`,
  );
}
// Açılış ekranları (mevcut boyutlar korunur)
for (const dir of readdirSync(res).filter((x) => x.startsWith('drawable'))) {
  const file = join(res, dir, 'splash.png');
  if (!existsSync(file)) continue;
  const [w, h] = pngSize(file);
  const s = Math.round(Math.min(w, h) * 0.28);
  await render(
    file,
    w,
    h,
    `<div style="width:${w}px;height:${h}px;background:#f6f1e7;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:${Math.round(s * 0.12)}px">
       <div style="width:${s}px;height:${s}px;border-radius:${Math.round(s * 0.22)}px;overflow:hidden;box-shadow:0 ${Math.round(s * 0.05)}px ${Math.round(s * 0.15)}px rgba(60,35,10,.3)">${svgAt(svg, s)}</div>
       <div style="font:600 ${Math.round(s * 0.32)}px Georgia,serif;color:#2b2118">Raf</div></div>`,
  );
}
await browser.close();
console.log('Android simgeleri ve açılış ekranları yazıldı');
