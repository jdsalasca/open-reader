// Social share card for the landing page: 1200x630 in the current lofi Papel
// palette, rendered with the app's own fonts. Run: node scripts/make-og.mjs

import { readFileSync } from 'node:fs'
import { chromium } from 'playwright'

const fontCss = readFileSync('public/fonts/fonts.css', 'utf8').replace(
  /url\(\/fonts\/([^)]+)\)/g,
  (_, file) => {
    const bytes = readFileSync(`public/fonts/${file}`)
    return `url(data:font/woff2;base64,${bytes.toString('base64')})`
  },
)

const html = `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><style>
${fontCss}
* { box-sizing: border-box; }
html, body { margin: 0; width: 1200px; height: 630px; overflow: hidden; }
body {
  position: relative;
  font-family: 'IBM Plex Sans', system-ui, sans-serif;
  color: #33261c;
  background-color: #f6e7d0;
  background-image:
    radial-gradient(58% 78% at 4% 4%, rgba(255,158,105,.62), transparent 70%),
    radial-gradient(52% 70% at 100% 8%, rgba(126,178,224,.5), transparent 70%),
    radial-gradient(60% 74% at 88% 100%, rgba(214,146,186,.48), transparent 70%),
    radial-gradient(46% 60% at 12% 100%, rgba(252,205,110,.5), transparent 72%),
    linear-gradient(165deg, #fff6e8, #f6e7d0 55%, #f0dcc0);
}
.grain {
  position: absolute; inset: 0; opacity: .16; mix-blend-mode: multiply;
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='180' height='180'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='3' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)' opacity='0.35'/%3E%3C/svg%3E");
}
.copy { position: absolute; left: 76px; top: 64px; width: 580px; }
.mark { display: flex; align-items: center; gap: 13px; font-family: 'Fraunces', Georgia, serif; font-size: 23px; font-weight: 600; }
.mark i { width: 17px; height: 17px; border-radius: 50%; background: #b84a24; display: block; }
h1 { margin: 54px 0 0; font-family: 'Fraunces', Georgia, serif; font-weight: 600; line-height: .94; }
h1 .a { display: block; font-size: 96px; }
h1 .b { display: block; margin-top: 6px; font-family: 'Literata', Georgia, serif; font-style: italic; font-weight: 400; font-size: 92px; color: #b84a24; }
.lead { margin: 34px 0 0; max-width: 560px; color: #5a4433; font-size: 21px; line-height: 1.5; }
.formats { margin-top: 16px; color: #7e6451; font-size: 16px; letter-spacing: .04em; }
.foot { position: absolute; left: 76px; bottom: 56px; display: flex; align-items: center; gap: 14px; font-size: 18px; color: #5a4433; }
.foot b { display: block; height: 3px; width: 46px; border-radius: 3px; background: #b84a24; }
.art { position: absolute; right: 46px; top: 92px; width: 470px; height: 480px; }
.shadow { position: absolute; left: 70px; bottom: 34px; width: 330px; height: 42px; border-radius: 50%; background: rgba(122,64,34,.22); filter: blur(12px); }
.book {
  position: absolute; width: 146px; height: 212px; border-radius: 7px 17px 17px 7px;
  box-shadow: inset 0 0 0 1px rgba(255,255,255,.18), inset 9px 0 0 -7px rgba(0,0,0,.2),
    inset 14px 0 10px -10px rgba(255,255,255,.16), 0 30px 40px -26px rgba(60,40,25,.6);
  padding: 30px 22px 26px 32px;
}
.book::before { content: ''; position: absolute; left: 30px; right: 18px; top: 28px; height: 42px;
  background: repeating-linear-gradient(180deg, currentColor 0 2px, transparent 2px 9px); opacity: .5; }
.book::after { content: ''; position: absolute; left: 30px; right: 18px; bottom: 24px; height: 2px; background: currentColor; opacity: .45; }
.b1 { left: 20px; top: 88px; background: #b05a45; color: #fff4e8; transform: rotate(-10deg); }
.b2 { left: 168px; top: 36px; width: 164px; height: 236px; background: #5c6b8a; color: #f4efe2; transform: rotate(3deg); z-index: 2; }
.b3 { left: 326px; top: 92px; background: #b98a4e; color: #fff8ea; transform: rotate(12deg); }
</style></head><body>
<div class="grain"></div>
<div class="copy">
  <div class="mark"><i></i> Open Reader</div>
  <h1><span class="a">Abre un libro.</span><span class="b">Hazlo tuyo.</span></h1>
  <p class="lead">Notas, citas y marcadores. Sin cuentas, sin servidor: el archivo nunca sale de tu navegador.</p>
  <div class="formats">EPUB · MOBI · AZW3 · FB2 · CBZ · PDF</div>
</div>
<div class="art">
  <div class="shadow"></div>
  <div class="book b1"></div>
  <div class="book b2"></div>
  <div class="book b3"></div>
</div>
<div class="foot"><b></b> open-reader.eridu.top</div>
</body></html>`

const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 })
await page.setContent(html, { waitUntil: 'load' })
await page.evaluate(() => document.fonts.ready)
await page.screenshot({ path: 'public/og.png' })
await browser.close()
console.log('public/og.png listo')
