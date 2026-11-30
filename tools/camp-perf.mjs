// Camp load time + draw calls / fps headless: `node tools/camp-perf.mjs [query] [x z yaw]` (stands the player there, looks along yaw)
import { chromium } from "playwright";
const [q = "", x, z, yaw, out] = process.argv.slice(2);
const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
page.on("pageerror", e => console.log("pageerror:", e.message));
await page.addInitScript(() => {
    window.__calls = 0; window.__frames = 0; const raf = window.requestAnimationFrame.bind(window); const tick = () => { window.__frames++; raf(tick); }; raf(tick);
    const wrap = P => { for (const f of ["drawElements", "drawArrays", "drawElementsInstanced", "drawArraysInstanced"]) { const o = P.prototype[f]; if (o) P.prototype[f] = function (...a) { window.__calls++; return o.apply(this, a); }; } };
    wrap(WebGL2RenderingContext);
});
const t0 = Date.now();
await page.goto(`http://localhost:4100/packages/games/camp/views/camp/${q}`);
await page.waitForFunction(() => window.cars && window.props && window.weather, null, { timeout: 180000 });
const load = (Date.now() - t0) / 1000;
await page.waitForTimeout(8000);
await page.click("#play").catch(() => {});
await page.waitForTimeout(3000);
if (x !== undefined) await page.evaluate(([x, z, yaw]) => { const p = window.player; p.mover.place(+x, +z, 12); if (p.look) p.look.yaw = +yaw; if ("yaw" in p) p.yaw = +yaw; }, [x, z, yaw]);
await page.waitForTimeout(2000);
console.log(await page.evaluate(() => [window.__calls, window.__frames]));
const c0 = await page.evaluate(() => window.__calls), f0 = await page.evaluate(() => window.__frames);
await page.waitForTimeout(3000);
const r = await page.evaluate(([c0, f0]) => ({ calls: (window.__calls - c0) / (window.__frames - f0), fps: (window.__frames - f0) / 3 }), [c0, f0]);
console.log(`load ${load.toFixed(1)} s, draw calls/frame ${r.calls.toFixed(0)}, fps ${r.fps.toFixed(1)}`);
if (out) await page.screenshot({ path: out });
await browser.close();
