import { chromium } from 'playwright';
const html = `<!doctype html><html><head><meta charset="utf-8"><style>
:root{--line:#e3e0da;--muted:#6b6660;--ink:#1a1814;--accent:#b4472a;--sunk:#f6f4f0;}
body{font-family:system-ui,sans-serif;background:#fff;color:var(--ink);margin:0;padding:24px;}
.map-head{display:flex;flex-wrap:wrap;align-items:center;gap:16px;padding:14px 16px;border:1px solid var(--line);border-radius:10px;max-width:460px;}
.num{font-weight:700}.key{color:var(--muted);font-size:.8125rem}
.map-live{display:flex;align-items:center;gap:8px;font-size:.875rem;font-weight:600}
.map-money{display:flex;align-items:center;gap:6px;font-size:.875rem}
.map-money a{display:inline-flex;align-items:center;justify-content:center;min-width:30px;height:26px;padding:0 8px;border:1px solid var(--line);border-radius:6px;color:var(--muted);text-decoration:none;font-weight:700}
.map-money a.on{background:var(--accent);border-color:var(--accent);color:#fff}
.cards{margin-top:18px;max-width:460px;border:1px solid var(--line);border-radius:10px;overflow:hidden}
.map-card{display:block;padding:12px 16px;border-bottom:1px solid var(--line);text-decoration:none;color:inherit}
.map-card .price{display:block;font-weight:700;font-size:1rem}
.map-card .addr{display:block;font-size:.875rem;margin-top:2px}
.map-card .key{display:block;font-size:.8125rem}
</style></head><body>
<div class="map-head">
  <b class="num">243 объекта</b>
  <span class="map-money"><span class="key">Цены в</span>
    <a class="on" href="#">$</a><a href="#">с</a></span>
  <label class="map-live"><input type="checkbox" checked><span>Искать при перемещении карты</span></label>
</div>
<div class="cards">
  <a class="map-card"><span class="price num">$84 тыс.</span><span class="addr">Шабдан Баатыра, 12</span><span class="key">2 комн · 62 м²</span></a>
  <a class="map-card"><span class="price num">≈$55 тыс.</span><span class="addr">Киевская, 148</span><span class="key">3 комн · 78 м²</span></a>
  <a class="map-card"><span class="price num">≈$1.2 тыс.</span><span class="addr">Юнусалиева, 113</span><span class="key">1 комн · 41 м²</span></a>
</div></body></html>`;
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome' });
const p = await b.newPage({ viewport: { width: 560, height: 420 } });
await p.setContent(html);
await p.screenshot({ path: '/tmp/map-money.png' });
await b.close();
