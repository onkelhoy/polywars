// Game mode headless: `node tools/mode-check.mjs <page path + query> [seconds] [js to eval after]` loads the page, waits for
// window.session, clicks play, runs `seconds` of game, prints the HUD + errors (+ the eval result). PORT (default 4100), SHOT=file.
import { chromium } from "playwright";
const [path = "/packages/games/frontline/views/play/?mode=war", secs = "5", js] = process.argv.slice(2), port = process.env.PORT ?? 4100;
const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const page = await browser.newPage({ viewport: { width: 1000, height: 700 } });
page.on("pageerror", e => console.log("pageerror:", e.message));
page.on("console", m => { if (m.type() === "error" || m.type() === "warning") console.log(m.type() + ":", m.text().slice(0, 200)); });
const t0 = Date.now();
await page.goto(`http://localhost:${port}${path}`);
await page.waitForFunction(() => window.session, null, { timeout: 400000 });
console.log("ready", ((Date.now() - t0) / 1000).toFixed(0), "s");
await page.click("#play");
await page.waitForTimeout(+secs * 1000);
console.log(await page.evaluate(() => ["#info", "#goal", "#prompt", "#ammo"].map(s => `${s}: ${document.querySelector(s)?.value}`).join("\n")));
if (js) console.log("eval:", JSON.stringify(await page.evaluate(js)));
if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
await browser.close();
